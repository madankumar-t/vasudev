# CEPM — Automated Deployment

One command provisions everything on AWS and publishes the app:

```powershell
./deploy.ps1      # Windows (PowerShell)
```
```bash
./deploy.sh       # Linux / macOS (bash) — identical actions and prompts
```

> The two scripts are equivalent. Everywhere below shows `./deploy.ps1`; substitute
> `./deploy.sh <action>` on Linux/macOS (e.g. `./deploy.sh redeploy-frontend`).

This builds **Option A** end to end with Terraform, as **two independently-deployable stacks**:

- **`infra/backend`** — Express + SQLite on EC2, behind nginx, run by systemd; secrets in SSM; nightly backups to S3. **Deploy this first.**
- **`infra/frontend`** — React/Vite build in S3 + CloudFront. CloudFront is the single entry point and routes `/api/*` + `/uploads/*` to the backend, everything else to S3 — so there are **no frontend code changes and no CORS**.

```
 Browser ─HTTPS─► CloudFront ─┬─ default ───────► S3 (React build)        } frontend stack
                              └─ /api/*,/uploads/* ► EC2 (nginx → Node → SQLite)  } backend stack
                                                       │ nightly
                                                       ▼  S3 backups bucket
```

**Why the two stacks aren't fully decoupled:** CloudFront (frontend stack) has the backend as a second origin, so it needs the backend's **public DNS** and the **shared origin secret**. The frontend stack reads these from the backend stack's Terraform state (`terraform_remote_state`). Consequences:

- The **backend must be applied before the frontend** (the deploy scripts enforce this order).
- After both exist, each stack applies/updates **independently** — frontend changes never touch the instance, and backend changes never touch CloudFront (the Elastic IP keeps the origin DNS stable).
- On teardown, the **frontend is destroyed before the backend**.

---

## What you need installed (on your machine)

| Tool | Why | Install |
|---|---|---|
| **Terraform** ≥ 1.5 | provisions the infra | https://developer.hashicorp.com/terraform/install |
| **AWS CLI v2** | credentials, S3 sync, SSM, CloudFront | https://aws.amazon.com/cli/ |
| **Node.js 20+** | builds the React frontend | https://nodejs.org/ |

Then configure AWS credentials once: `aws configure` (or set `AWS_PROFILE`). The identity needs permissions to create S3, CloudFront, EC2, IAM, and SSM resources.

`deploy.ps1` checks all of this before doing anything.

---

## Deploy

```powershell
./deploy.ps1
```

You'll be asked for a few basics (each has a sensible default — press Enter to accept):

| Prompt | Default | Notes |
|---|---|---|
| AWS region | `us-east-1` | |
| Project name (prefix) | `cepm` | used in resource names |
| Environment | `prod` | |
| EC2 instance type | `t3.small` | plenty for one project |
| Enable SSH? | `N` | leave off — use SSM Session Manager instead |

The script then:

1. writes [infra/common.tfvars](infra/common.tfvars) (region/project/env, shared by both stacks) and [infra/backend/terraform.tfvars](infra/backend/terraform.tfvars) (instance settings) from your answers,
2. applies the **backend** stack (`terraform init` + `apply`), then the **frontend** stack,
3. builds the frontend and syncs it to S3, then invalidates the CloudFront cache,
4. waits for the backend health check, and
5. prints the **application URL**.

First run takes ~5–8 minutes (CloudFront distribution + instance provisioning).

> **Non-interactive / CI:** `./deploy.ps1 -NonInteractive` reuses existing tfvars and auto-approves Terraform.

### First login

The database is seeded on first boot with:

```
admin / admin123    accountant / accountant123    readonly / readonly123
```

**Change these immediately after logging in.** (The seed runs once; redeploys don't reset data.)

---

## Day-2 operations

| Task | Command |
|---|---|
| Show app URL + resource names | `./deploy.ps1 -Action info` |
| Apply backend stack only | `./deploy.ps1 -Action deploy-backend` |
| Apply frontend stack only (+ publish UI) | `./deploy.ps1 -Action deploy-frontend` |
| Republish frontend after UI changes | `./deploy.ps1 -Action redeploy-frontend` |
| Push backend code changes to the box | `./deploy.ps1 -Action redeploy-backend` |
| Open a shell on the instance | `aws ssm start-session --target <instance_id>` |
| Tear everything down | `./deploy.ps1 -Action destroy` |

- **deploy-backend** / **deploy-frontend** apply a single stack — this is the "deploy independently" path. The frontend requires the backend to already exist.
- **redeploy-frontend** rebuilds `client/` and syncs to S3 + invalidates the cache (no Terraform).
- **redeploy-backend** re-zips `server/`, uploads the new artifact, and (via SSM, no SSH) pulls it onto the instance, reinstalls deps, and restarts the service — **without touching the SQLite DB or uploads**.
- **destroy** asks you to type the project name to confirm, because it deletes the database, uploads, and **all S3 backups**.

---

## How the pieces fit (file map)

```
deploy.ps1                       # the orchestrator you run (Windows)
deploy.sh                        # the orchestrator you run (Linux/macOS)
infra/
  common.tfvars(.example)        # region/project/env — shared by both stacks (-var-file)
  backend/                       # === BACKEND STACK (apply first) ===
    versions.tf                  #   providers + default tags
    variables.tf                 #   inputs (instance type, ssh, retention, …)
    main.tf                      #   AMI lookup, server-source packaging, locals
    secrets.tf                   #   random JWT + origin secrets → SSM SecureString
    iam.tf                       #   instance role: SSM core + S3 + param read
    s3.tf                        #   backups bucket + server artifact
    ec2.tf                       #   security group, instance, Elastic IP
    user_data.sh.tftpl           #   first-boot: install, deploy, systemd, nginx, backups
    outputs.tf                   #   instance id/DNS, origin secret, backup bucket, artifact
    terraform.tfvars(.example)   #   backend-only inputs
  frontend/                      # === FRONTEND STACK (apply second) ===
    versions.tf                  #   providers + default tags
    variables.tf                 #   inputs (price class, backend state path)
    main.tf                      #   reads backend stack via terraform_remote_state
    s3.tf                        #   frontend bucket + OAC bucket policy
    cloudfront.tf                #   OAC, distribution, two origins, behaviors, SPA errors
    outputs.tf                   #   app URL, distribution id, frontend bucket
DEPLOYMENT_AUTOMATION.md          # this file
deployment.readme.md              # the manual / conceptual walkthrough of the same design
```

### Security model (built in, not optional)

- The frontend S3 bucket is **private**; only CloudFront can read it (Origin Access Control).
- Port 80 on the instance is restricted to **CloudFront's managed IP prefix list**, and nginx **rejects any request without the secret `X-Origin-Secret` header** CloudFront adds. Two independent layers — neither alone is the only gate.
- The real `JWT_SECRET` and the origin secret are generated by Terraform and stored as **SSM SecureString**; the instance reads them at boot via its IAM role. They are never placed in user-data or committed to the repo.
- No SSH port is open by default; administration is via **SSM Session Manager**.
- The EBS root volume is **encrypted**; the instance uses **IMDSv2 only**.

---

## Important caveats

- **State lives locally per stack** (`infra/backend/terraform.tfstate`, `infra/frontend/terraform.tfstate`), gitignored. The frontend stack reads the backend's state file directly, so keep both. For a team, move each stack to an **S3 backend with DynamoDB locking** (add a `backend "s3"` block to each `versions.tf`) and switch the frontend's `terraform_remote_state` from `backend = "local"` to `backend = "s3"`. Keep the local state files safe meanwhile — they're the source of truth for what exists.
- **The instance is the single source of live data** (SQLite + uploads on its disk). Reliability comes from the nightly S3 backups, not redundancy. If the instance is lost, restore from the latest backup (below). This is the trade-off of Option A; if you outgrow it, the next step is managed Postgres + uploads in S3 (Option B in `deployment.readme.md`).
- `terraform destroy` (and replacing the instance) **deletes local data**. Always have a recent backup first.

### Restore from backup

```bash
# on the instance (via: aws ssm start-session --target <instance_id>)
sudo systemctl stop cepm
aws s3 cp s3://<backup_bucket>/backups/db/<latest>.db.gz /tmp/ && gunzip -f /tmp/<latest>.db.gz
sudo -u ec2-user cp /tmp/<latest>.db /opt/cepm/server/database/app.db
aws s3 cp s3://<backup_bucket>/backups/uploads/<latest>.tar.gz /tmp/
sudo -u ec2-user tar -xzf /tmp/<latest>.tar.gz -C /opt/cepm/server
sudo systemctl start cepm
```

---

## Custom domain + TLS (optional)

The default URL is `https://<id>.cloudfront.net`. To use your own domain:

1. Request an **ACM certificate in `us-east-1`** for your domain (CloudFront requires this region).
2. Add the domain as an **alternate domain name (CNAME)** on the distribution and attach the cert (extend `infra/frontend/cloudfront.tf`'s `viewer_certificate` + add `aliases`).
3. Point a DNS record (Route 53 alias or CNAME) at the CloudFront domain.
