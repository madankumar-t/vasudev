#!/usr/bin/env bash
# One-command deployment for the Construction Expense & Progress Manager (CEPM).
# Two independently-deployable Terraform stacks:
#   infra/backend  -> EC2 + nginx + SQLite + backups (deploy FIRST)
#   infra/frontend -> S3 + CloudFront (reads the backend's DNS + secret)
#
# Usage:
#   ./deploy.sh                     # apply backend, then frontend, then publish UI
#   ./deploy.sh deploy-backend      # apply the backend stack only
#   ./deploy.sh deploy-frontend     # apply the frontend stack only + publish UI
#   ./deploy.sh redeploy-frontend   # rebuild + publish the frontend, invalidate cache
#   ./deploy.sh redeploy-backend    # push latest server code to the instance (via SSM)
#   ./deploy.sh info                # print outputs from both stacks
#   ./deploy.sh destroy             # tear down frontend then backend (asks to confirm)
#
#   --non-interactive   reuse existing tfvars and auto-approve Terraform
set -euo pipefail

ACTION="deploy"
NONINTERACTIVE=0
for arg in "$@"; do
  case "$arg" in
    deploy|deploy-backend|deploy-frontend|redeploy-frontend|redeploy-backend|info|destroy) ACTION="$arg" ;;
    --non-interactive) NONINTERACTIVE=1 ;;
    *) echo "Unknown argument: $arg" >&2; exit 1 ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INFRA_DIR="$SCRIPT_DIR/infra"
BACKEND_DIR="$INFRA_DIR/backend"
FRONTEND_DIR="$INFRA_DIR/frontend"
CLIENT_DIR="$SCRIPT_DIR/client"
COMMON_TFVARS="$INFRA_DIR/common.tfvars"
BACKEND_TFVARS="$BACKEND_DIR/terraform.tfvars"

if [ -t 1 ]; then C='\033[36m'; G='\033[32m'; Y='\033[33m'; R='\033[31m'; N='\033[0m'; else C=''; G=''; Y=''; R=''; N=''; fi
info() { printf "${C}==> %s${N}\n" "$*"; }
ok()   { printf "${G}[ok] %s${N}\n" "$*"; }
warn() { printf "${Y}[!] %s${N}\n" "$*"; }
fail() { printf "${R}[x] %s${N}\n" "$*" >&2; exit 1; }

require_tool() { command -v "$1" >/dev/null 2>&1 || fail "'$1' is not installed or not on PATH. $2"; }

check_prereqs() {
  info "Checking prerequisites"
  require_tool terraform "Install from https://developer.hashicorp.com/terraform/install"
  require_tool aws       "Install the AWS CLI v2: https://aws.amazon.com/cli/"
  require_tool node      "Install Node.js 20+: https://nodejs.org/"
  require_tool npm       "Comes with Node.js."
  aws sts get-caller-identity >/dev/null 2>&1 || fail "AWS credentials not configured. Run 'aws configure' (or set AWS_PROFILE)."
  ok "All tools present and AWS credentials valid."
}

# terraform in a stack dir: tf <dir> <args...>
tf() { local d="$1"; shift; terraform -chdir="$d" "$@"; }
tf_out() { terraform -chdir="$1" output -raw "$2" 2>/dev/null || true; }

tf_apply() {
  local d="$1"
  if [ "$NONINTERACTIVE" = "1" ]; then tf "$d" apply -auto-approve -var-file="$COMMON_TFVARS"
  else tf "$d" apply -var-file="$COMMON_TFVARS"; fi
}

get_tfvar() {
  local file="$1" name="$2"
  [ -f "$file" ] || { echo ""; return; }
  sed -n "s/^[[:space:]]*$name[[:space:]]*=[[:space:]]*\"\{0,1\}\([^\"]*\)\"\{0,1\}[[:space:]]*$/\1/p" "$file" | head -n1
}

prompt_default() {
  local label="$1" default="$2" ans
  if [ "$NONINTERACTIVE" = "1" ]; then echo "$default"; return; fi
  read -r -p "$label [$default]: " ans
  echo "${ans:-$default}"
}

collect_inputs() {
  if [ "$NONINTERACTIVE" = "1" ]; then
    [ -f "$COMMON_TFVARS" ] || fail "--non-interactive set but $COMMON_TFVARS does not exist."
    info "Using existing tfvars"; return
  fi
  info "Basic configuration (press Enter to accept the default)"
  local region project environment instance_type enable_ssh="false" ssh_cidr="" ssh_ans my_ip cidr_default
  region=$(prompt_default "AWS region" "us-east-1")
  project=$(prompt_default "Project name (prefix)" "cepm")
  environment=$(prompt_default "Environment" "prod")
  instance_type=$(prompt_default "EC2 instance type" "t3.small")
  ssh_ans=$(prompt_default "Enable SSH access? (y/N)" "N")
  if [[ "$ssh_ans" =~ ^[Yy]([Ee][Ss])?$ ]]; then
    enable_ssh="true"
    my_ip=$(curl -fsS https://checkip.amazonaws.com 2>/dev/null | tr -d '[:space:]' || true)
    cidr_default=""; [ -n "$my_ip" ] && cidr_default="$my_ip/32"
    ssh_cidr=$(prompt_default "SSH allowed CIDR" "$cidr_default")
  fi

  cat > "$COMMON_TFVARS" <<EOF
aws_region   = "$region"
project_name = "$project"
environment  = "$environment"
EOF
  cat > "$BACKEND_TFVARS" <<EOF
instance_type = "$instance_type"
enable_ssh    = $enable_ssh
ssh_cidr      = "$ssh_cidr"
EOF
  ok "Wrote $COMMON_TFVARS and $BACKEND_TFVARS"
}

deploy_backend() {
  info "Backend: terraform init"; tf "$BACKEND_DIR" init -input=false
  info "Backend: terraform apply"; tf_apply "$BACKEND_DIR"
}

deploy_frontend() {
  info "Frontend: terraform init"; tf "$FRONTEND_DIR" init -input=false
  info "Frontend: terraform apply"; tf_apply "$FRONTEND_DIR"
}

build_and_publish_frontend() {
  local bucket dist_id dist
  bucket=$(tf_out "$FRONTEND_DIR" frontend_bucket)
  dist_id=$(tf_out "$FRONTEND_DIR" cloudfront_distribution_id)
  [ -n "$bucket" ] || fail "Frontend stack outputs not found. Deploy the frontend stack first."

  info "Building the React frontend"
  ( cd "$CLIENT_DIR"
    if [ -f package-lock.json ]; then npm ci; else npm install; fi
    npm run build )
  dist="$CLIENT_DIR/dist"
  [ -d "$dist" ] || fail "Build output not found at $dist"

  info "Publishing to s3://$bucket"
  aws s3 sync "$dist" "s3://$bucket" --delete
  info "Invalidating CloudFront cache"
  aws cloudfront create-invalidation --distribution-id "$dist_id" --paths '/*' >/dev/null
  ok "Frontend published."
}

wait_for_health() {
  local app_url="$1" deadline
  [ -n "$app_url" ] || return 0
  info "Waiting for the backend at $app_url/api/health (provisioning takes a few minutes)"
  deadline=$(( $(date +%s) + 600 ))
  while [ "$(date +%s)" -lt "$deadline" ]; do
    if curl -fsS --max-time 10 "$app_url/api/health" >/dev/null 2>&1; then ok "Backend is healthy."; return 0; fi
    sleep 15
  done
  warn "Backend health check timed out. The instance may still be provisioning."
  warn "Get the instance id with './deploy.sh info', then: aws ssm start-session --target <id> ; sudo tail -f /var/log/cepm-userdata.log"
}

redeploy_backend() {
  [ -n "$(tf_out "$BACKEND_DIR" instance_id)" ] || fail "Backend stack outputs not found. Deploy the backend stack first."
  info "Re-packaging server code and uploading the artifact (backend apply)"
  tf_apply "$BACKEND_DIR"

  local instance artifact region tmp cmd_id
  instance=$(tf_out "$BACKEND_DIR" instance_id)
  artifact=$(tf_out "$BACKEND_DIR" artifact_s3_uri)
  region=$(get_tfvar "$COMMON_TFVARS" aws_region); [ -n "$region" ] || region="us-east-1"

  tmp=$(mktemp)
  cat > "$tmp" <<EOF
{"commands":[
  "set -euxo pipefail",
  "aws s3 cp '$artifact' /tmp/server.zip --region $region",
  "unzip -o /tmp/server.zip -d /opt/cepm/server",
  "chown -R ec2-user:ec2-user /opt/cepm/server",
  "sudo -u ec2-user bash -lc 'cd /opt/cepm/server && npm install --omit=dev'",
  "systemctl restart cepm"
]}
EOF
  info "Pushing code to instance $instance via SSM"
  cmd_id=$(aws ssm send-command --instance-ids "$instance" --document-name "AWS-RunShellScript" \
    --parameters "file://$tmp" --region "$region" --query 'Command.CommandId' --output text)
  rm -f "$tmp"
  ok "Backend redeploy dispatched (SSM command $cmd_id)."
  info "Track it with: aws ssm list-command-invocations --command-id $cmd_id --details --region $region"
}

show_info() {
  local app_url instance
  app_url=$(tf_out "$FRONTEND_DIR" app_url)
  echo
  if [ -n "$app_url" ]; then
    printf "  Application URL : ${G}%s${N}\n" "$app_url"
    printf "  CloudFront dist : %s\n" "$(tf_out "$FRONTEND_DIR" cloudfront_distribution_id)"
    printf "  Frontend bucket : %s\n" "$(tf_out "$FRONTEND_DIR" frontend_bucket)"
  else warn "Frontend stack not deployed yet."; fi
  instance=$(tf_out "$BACKEND_DIR" instance_id)
  if [ -n "$instance" ]; then
    printf "  Instance id     : %s\n" "$instance"
    printf "  Instance IP     : %s\n" "$(tf_out "$BACKEND_DIR" instance_public_ip)"
    printf "  Backup bucket   : %s\n" "$(tf_out "$BACKEND_DIR" backup_bucket)"
  else warn "Backend stack not deployed yet."; fi
  echo
}

case "$ACTION" in
  deploy)
    check_prereqs; collect_inputs
    deploy_backend; deploy_frontend
    build_and_publish_frontend
    wait_for_health "$(tf_out "$FRONTEND_DIR" app_url)"
    show_info
    ok "Deployment complete. Open $(tf_out "$FRONTEND_DIR" app_url)"
    warn "Default logins are admin/admin123, accountant/accountant123, readonly/readonly123 — change them after first login."
    ;;
  deploy-backend)
    check_prereqs; collect_inputs; deploy_backend; show_info ;;
  deploy-frontend)
    check_prereqs
    [ -f "$COMMON_TFVARS" ] || fail "$COMMON_TFVARS not found — deploy the backend first."
    deploy_frontend; build_and_publish_frontend
    wait_for_health "$(tf_out "$FRONTEND_DIR" app_url)"; show_info ;;
  redeploy-frontend) check_prereqs; build_and_publish_frontend ;;
  redeploy-backend)  check_prereqs; redeploy_backend ;;
  info)              show_info ;;
  destroy)
    check_prereqs
    project=$(get_tfvar "$COMMON_TFVARS" project_name); [ -n "$project" ] || project="cepm"
    warn "This will DESTROY all infrastructure, including the database, uploads, and ALL backups in S3."
    if [ "$NONINTERACTIVE" != "1" ]; then
      read -r -p "Type the project name ('$project') to confirm: " confirm
      [ "$confirm" = "$project" ] || fail "Confirmation did not match. Aborted."
    fi
    info "Destroying frontend stack"
    if [ "$NONINTERACTIVE" = "1" ]; then tf "$FRONTEND_DIR" destroy -auto-approve -var-file="$COMMON_TFVARS"; else tf "$FRONTEND_DIR" destroy -var-file="$COMMON_TFVARS"; fi
    info "Destroying backend stack"
    if [ "$NONINTERACTIVE" = "1" ]; then tf "$BACKEND_DIR" destroy -auto-approve -var-file="$COMMON_TFVARS"; else tf "$BACKEND_DIR" destroy -var-file="$COMMON_TFVARS"; fi
    ok "Everything destroyed."
    ;;
esac
