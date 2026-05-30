#requires -Version 5.1
<#
.SYNOPSIS
  One-command deployment for the Construction Expense & Progress Manager (CEPM)
  to AWS. Two independently-deployable Terraform stacks:
    infra/backend  -> EC2 + nginx + SQLite + backups (deploy FIRST)
    infra/frontend -> S3 + CloudFront (reads the backend's DNS + secret)

.PARAMETER Action
  deploy            (default) apply backend, then frontend, then publish the UI
  redeploy-frontend rebuild + publish the frontend, invalidate CloudFront
  redeploy-backend  push the latest server code to the running instance (via SSM)
  deploy-backend    apply the backend stack only
  deploy-frontend   apply the frontend stack only (backend must exist) + publish UI
  info              print outputs from both stacks
  destroy           tear down frontend then backend (prompts for confirmation)

.PARAMETER NonInteractive
  Don't prompt; reuse existing tfvars and auto-approve Terraform.

.EXAMPLE
  ./deploy.ps1
.EXAMPLE
  ./deploy.ps1 -Action redeploy-frontend
#>
[CmdletBinding()]
param(
  [ValidateSet('deploy', 'redeploy-frontend', 'redeploy-backend', 'deploy-backend', 'deploy-frontend', 'info', 'destroy')]
  [string]$Action = 'deploy',
  [switch]$NonInteractive
)

$ErrorActionPreference = 'Stop'
$RepoRoot    = $PSScriptRoot
$InfraDir    = Join-Path $RepoRoot 'infra'
$BackendDir  = Join-Path $InfraDir 'backend'
$FrontendDir = Join-Path $InfraDir 'frontend'
$ClientDir   = Join-Path $RepoRoot 'client'
$CommonTfvars   = Join-Path $InfraDir 'common.tfvars'
$BackendTfvars  = Join-Path $BackendDir 'terraform.tfvars'

function Info ($m) { Write-Host "==> $m" -ForegroundColor Cyan }
function Ok   ($m) { Write-Host "[ok] $m" -ForegroundColor Green }
function Warn ($m) { Write-Host "[!] $m"  -ForegroundColor Yellow }
function Fail ($m) { Write-Host "[x] $m"  -ForegroundColor Red; exit 1 }

function Require-Tool($name, $hint) {
  if (-not (Get-Command $name -ErrorAction SilentlyContinue)) { Fail "'$name' is not installed or not on PATH. $hint" }
}

function Check-Prereqs {
  Info 'Checking prerequisites'
  Require-Tool terraform 'Install from https://developer.hashicorp.com/terraform/install'
  Require-Tool aws       'Install the AWS CLI v2: https://aws.amazon.com/cli/'
  Require-Tool node      'Install Node.js 20+: https://nodejs.org/'
  Require-Tool npm       'Comes with Node.js.'
  try { aws sts get-caller-identity --output text | Out-Null }
  catch { Fail "AWS credentials are not configured. Run 'aws configure' (or set AWS_PROFILE)." }
  Ok 'All tools present and AWS credentials valid.'
}

# Terraform in a given stack dir.
function Tf { param($Dir, [Parameter(ValueFromRemainingArguments)]$Rest) & terraform "-chdir=$Dir" @Rest }

function Tf-Out($Dir, $Name) {
  $v = & terraform "-chdir=$Dir" output -raw $Name 2>$null
  if ($LASTEXITCODE -ne 0 -or $null -eq $v) { return $null }
  return $v.Trim()
}

function Tf-Apply($Dir) {
  if ($NonInteractive) { Tf $Dir apply -auto-approve "-var-file=$CommonTfvars" }
  else { Tf $Dir apply "-var-file=$CommonTfvars" }
  if ($LASTEXITCODE -ne 0) { Fail "terraform apply failed in $Dir." }
}

function Get-TfVar($file, $name) {
  if (-not (Test-Path $file)) { return $null }
  $line = Select-String -Path $file -Pattern "^\s*$name\s*=" -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $line) { return $null }
  if ($line.Line -match '=\s*"?([^"]*)"?\s*$') { return $Matches[1].Trim() }
  return $null
}

function Collect-Inputs {
  if ($NonInteractive) {
    if (-not (Test-Path $CommonTfvars)) { Fail "NonInteractive set but $CommonTfvars does not exist." }
    Info "Using existing tfvars"; return
  }

  Info 'Basic configuration (press Enter to accept the default)'
  $region       = Read-DefaultedPrompt 'AWS region'            'us-east-1'
  $project      = Read-DefaultedPrompt 'Project name (prefix)' 'cepm'
  $environment  = Read-DefaultedPrompt 'Environment'           'prod'
  $instanceType = Read-DefaultedPrompt 'EC2 instance type'     't3.small'

  $enableSsh = $false; $sshCidr = ''
  if ((Read-DefaultedPrompt 'Enable SSH access? (y/N)' 'N') -match '^(y|yes)$') {
    $enableSsh = $true
    $myIp = ''
    try { $myIp = (Invoke-RestMethod 'https://checkip.amazonaws.com').Trim() } catch {}
    $sshCidr = Read-DefaultedPrompt 'SSH allowed CIDR' $(if ($myIp) { "$myIp/32" } else { '' })
  }

  Set-Content -Path $CommonTfvars -Encoding utf8 -Value @"
aws_region   = "$region"
project_name = "$project"
environment  = "$environment"
"@
  Set-Content -Path $BackendTfvars -Encoding utf8 -Value @"
instance_type = "$instanceType"
enable_ssh    = $($enableSsh.ToString().ToLower())
ssh_cidr      = "$sshCidr"
"@
  Ok "Wrote $CommonTfvars and $BackendTfvars"
}

function Read-DefaultedPrompt($label, $default) {
  if ($NonInteractive) { return $default }
  $ans = Read-Host "$label [$default]"
  if ([string]::IsNullOrWhiteSpace($ans)) { return $default }
  return $ans.Trim()
}

function Deploy-Backend {
  Info 'Backend: terraform init'
  Tf $BackendDir init -input=false
  if ($LASTEXITCODE -ne 0) { Fail 'backend init failed.' }
  Info 'Backend: terraform apply'
  Tf-Apply $BackendDir
}

function Deploy-Frontend {
  Info 'Frontend: terraform init'
  Tf $FrontendDir init -input=false
  if ($LASTEXITCODE -ne 0) { Fail 'frontend init failed.' }
  Info 'Frontend: terraform apply'
  Tf-Apply $FrontendDir
}

function Build-And-Publish-Frontend {
  $bucket = Tf-Out $FrontendDir 'frontend_bucket'
  $distId = Tf-Out $FrontendDir 'cloudfront_distribution_id'
  if (-not $bucket) { Fail 'Frontend stack outputs not found. Deploy the frontend stack first.' }

  Info 'Building the React frontend'
  Push-Location $ClientDir
  try {
    if (Test-Path (Join-Path $ClientDir 'package-lock.json')) { npm ci } else { npm install }
    if ($LASTEXITCODE -ne 0) { Fail 'npm install failed.' }
    npm run build
    if ($LASTEXITCODE -ne 0) { Fail 'Frontend build failed.' }
  } finally { Pop-Location }

  $dist = Join-Path $ClientDir 'dist'
  if (-not (Test-Path $dist)) { Fail "Build output not found at $dist" }

  Info "Publishing to s3://$bucket"
  aws s3 sync $dist "s3://$bucket" --delete
  if ($LASTEXITCODE -ne 0) { Fail 'S3 sync failed.' }

  Info 'Invalidating CloudFront cache'
  aws cloudfront create-invalidation --distribution-id $distId --paths '/*' | Out-Null
  Ok 'Frontend published.'
}

function Wait-For-Health($appUrl) {
  Info "Waiting for the backend at $appUrl/api/health (provisioning takes a few minutes)"
  $deadline = (Get-Date).AddMinutes(10)
  while ((Get-Date) -lt $deadline) {
    try {
      $r = Invoke-WebRequest -Uri "$appUrl/api/health" -TimeoutSec 10 -UseBasicParsing
      if ($r.StatusCode -eq 200) { Ok 'Backend is healthy.'; return }
    } catch { Start-Sleep -Seconds 15 }
  }
  Warn 'Backend health check timed out. The instance may still be provisioning.'
  Warn "Check with: aws ssm start-session --target $(Tf-Out $BackendDir 'instance_id') ; then sudo tail -f /var/log/cepm-userdata.log"
}

function Redeploy-Backend {
  if (-not (Tf-Out $BackendDir 'instance_id')) { Fail 'Backend stack outputs not found. Deploy the backend stack first.' }

  Info 'Re-packaging server code and uploading the artifact (backend apply)'
  Tf-Apply $BackendDir

  $instance = Tf-Out $BackendDir 'instance_id'
  $artifact = Tf-Out $BackendDir 'artifact_s3_uri'
  $region   = Get-TfVar $CommonTfvars 'aws_region'; if (-not $region) { $region = 'us-east-1' }

  $cmds = @(
    'set -euxo pipefail',
    "aws s3 cp '$artifact' /tmp/server.zip --region $region",
    'unzip -o /tmp/server.zip -d /opt/cepm/server',
    'chown -R ec2-user:ec2-user /opt/cepm/server',
    "sudo -u ec2-user bash -lc 'cd /opt/cepm/server && npm install --omit=dev'",
    'systemctl restart cepm'
  )
  $params = @{ commands = $cmds } | ConvertTo-Json -Compress

  Info "Pushing code to instance $instance via SSM"
  $cmdId = aws ssm send-command --instance-ids $instance --document-name 'AWS-RunShellScript' `
    --parameters $params --region $region --query 'Command.CommandId' --output text
  if ($LASTEXITCODE -ne 0) { Fail 'SSM send-command failed.' }
  Ok "Backend redeploy dispatched (SSM command $cmdId)."
  Info "Track it with: aws ssm list-command-invocations --command-id $cmdId --details --region $region"
}

function Show-Info {
  $appUrl = Tf-Out $FrontendDir 'app_url'
  Write-Host ''
  if ($appUrl) {
    Write-Host '  Application URL : ' -NoNewline; Write-Host $appUrl -ForegroundColor Green
    Write-Host "  CloudFront dist : $(Tf-Out $FrontendDir 'cloudfront_distribution_id')"
    Write-Host "  Frontend bucket : $(Tf-Out $FrontendDir 'frontend_bucket')"
  } else { Warn 'Frontend stack not deployed yet.' }
  $instance = Tf-Out $BackendDir 'instance_id'
  if ($instance) {
    Write-Host "  Instance id     : $instance"
    Write-Host "  Instance IP     : $(Tf-Out $BackendDir 'instance_public_ip')"
    Write-Host "  Backup bucket   : $(Tf-Out $BackendDir 'backup_bucket')"
  } else { Warn 'Backend stack not deployed yet.' }
  Write-Host ''
}

# --------------------------------------------------------------------------
switch ($Action) {

  'deploy' {
    Check-Prereqs
    Collect-Inputs
    Deploy-Backend
    Deploy-Frontend
    Build-And-Publish-Frontend
    Wait-For-Health (Tf-Out $FrontendDir 'app_url')
    Show-Info
    Ok "Deployment complete. Open $(Tf-Out $FrontendDir 'app_url')"
    Warn 'Default logins are admin/admin123, accountant/accountant123, readonly/readonly123 - change them after first login.'
  }

  'deploy-backend'  { Check-Prereqs; Collect-Inputs; Deploy-Backend; Show-Info }

  'deploy-frontend' {
    Check-Prereqs
    if (-not (Test-Path $CommonTfvars)) { Fail "$CommonTfvars not found - deploy the backend first." }
    Deploy-Frontend
    Build-And-Publish-Frontend
    Wait-For-Health (Tf-Out $FrontendDir 'app_url')
    Show-Info
  }

  'redeploy-frontend' { Check-Prereqs; Build-And-Publish-Frontend }

  'redeploy-backend'  { Check-Prereqs; Redeploy-Backend }

  'info' { Show-Info }

  'destroy' {
    Check-Prereqs
    $project = Get-TfVar $CommonTfvars 'project_name'; if (-not $project) { $project = 'cepm' }
    Warn 'This will DESTROY all infrastructure, including the database, uploads, and ALL backups in S3.'
    if (-not $NonInteractive) {
      if ((Read-Host "Type the project name ('$project') to confirm") -ne $project) { Fail 'Confirmation did not match. Aborted.' }
    }
    # Frontend first (it reads the backend's state).
    Info 'Destroying frontend stack'
    if ($NonInteractive) { Tf $FrontendDir destroy -auto-approve "-var-file=$CommonTfvars" } else { Tf $FrontendDir destroy "-var-file=$CommonTfvars" }
    Info 'Destroying backend stack'
    if ($NonInteractive) { Tf $BackendDir destroy -auto-approve "-var-file=$CommonTfvars" } else { Tf $BackendDir destroy "-var-file=$CommonTfvars" }
    Ok 'Everything destroyed.'
  }
}
