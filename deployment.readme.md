# Deployment Guide — Construction Expense & Progress Manager (CEPM)

This guide deploys CEPM to AWS using **Option A**:

- **Frontend** (`client/`, React + Vite SPA) → **S3 + CloudFront**
- **Backend** (`server/`, Express + SQLite) → **single small VM** (Amazon Lightsail or EC2), kept exactly as written (SQLite stays on the instance's disk)
- **CloudFront** is the single public entry point and routes traffic to two origins

## Why this layout

The frontend calls the API with **relative paths** (`/api/...`, `/uploads/...`). By putting CloudFront in front of *both* the S3 bucket and the backend, the browser only ever talks to one domain. The result:

- **No frontend code changes** — relative paths just work in production.
- **No CORS** — `/api` and `/uploads` are same-origin with the app.
- **HTTPS everywhere** — CloudFront terminates TLS for users.

```
                        ┌──────────────────────────────┐
   Browser  ──HTTPS──►  │          CloudFront           │
                        │  (single domain, TLS, CDN)    │
                        └───────────────┬───────────────┘
                          default │     │ /api/*  /uploads/*
                                  ▼     ▼
                    ┌───────────────┐   ┌──────────────────────────┐
                    │  S3 bucket    │   │  Lightsail / EC2 instance │
                    │ (React build) │   │  Nginx → Node (Express)   │
                    └───────────────┘   │  SQLite file + /uploads   │
                                        └──────────────────────────┘
                                                   │ nightly
                                                   ▼
                                          ┌──────────────────┐
                                          │ S3 backup bucket │
                                          └──────────────────┘
```

---

## Prerequisites

- An AWS account and the **AWS CLI** installed and configured (`aws configure`).
- **Node.js 20+** locally (to build the frontend).
- An SSH key pair for the instance.
- A registered domain is optional. This guide uses the default `*.cloudfront.net` domain; a custom domain is covered in the "Custom domain (optional)" section.

Pick a region once and use it everywhere below. This guide uses **`us-east-1`**.

Set a few shell variables to make the commands copy-pasteable (these examples are **bash**; for PowerShell use `$VAR="..."` and `$VAR`):

```bash
export AWS_REGION=us-east-1
export APP_BUCKET=cepm-frontend-<your-unique-suffix>     # static site bucket
export BACKUP_BUCKET=cepm-backups-<your-unique-suffix>   # nightly DB/uploads backups
```

---

## Part 1 — Deploy the backend (Lightsail / EC2)

### 1.1 Create the instance

**Lightsail (simplest):**
1. Lightsail console → **Create instance** → Linux/Unix → **Amazon Linux 2023**.
2. Pick the **$5–10/month** plan (1 GB+ RAM is plenty for this app).
3. Create & attach a **static IP** to the instance (so the address never changes).
4. In the instance's **Networking** tab, restrict the firewall so the origin is **not** open to the whole internet:
   - **SSH (22)** → your IP only.
   - **HTTP (80)** → restrict to **CloudFront's origin-facing IP ranges**. On EC2, reference the AWS-managed prefix list `com.amazonaws.global.cloudfront.origin-facing` in the security group. On Lightsail (which can't reference prefix lists), leave 80 open here but rely on the **secret header** in step 1.7 as the gate — and prefer EC2 if locking by IP matters to you.

**EC2 equivalent (recommended for the IP lockdown):** launch a `t3.micro` (or `t4g.small`) with Amazon Linux 2023, attach an Elastic IP, and a security group allowing inbound 22 (your IP) and 80 (CloudFront prefix list only).

> Record the instance's public IP — call it `BACKEND_IP`.

### 1.2 Install the runtime

SSH in, then:

```bash
sudo dnf update -y
# Node.js 20 LTS
curl -fsSL https://rpm.nodesource.com/setup_20.x | sudo bash -
sudo dnf install -y nodejs git gcc-c++ make sqlite nginx
# better-sqlite3 is a native module; gcc-c++/make let npm compile it.
sudo npm install -g pm2
```

### 1.3 Get the code onto the instance

Either `git clone` your repo, or copy from your machine:

```bash
# from your local machine (exclude node_modules / build artifacts):
rsync -av --exclude node_modules --exclude client/dist \
  ./ ec2-user@$BACKEND_IP:/home/ec2-user/cepm/
```

On the instance, install **server** dependencies only (the frontend is built separately and served from S3):

```bash
cd ~/cepm/server
npm install --omit=dev
```

### 1.4 Configure environment

Create `~/cepm/server/.env`:

```bash
cat > ~/cepm/server/.env <<'EOF'
SERVER_PORT=5000
JWT_SECRET=<paste-a-long-random-string>
DATABASE_PATH=/home/ec2-user/cepm/server/database/app.db
UPLOAD_DIR=/home/ec2-user/cepm/server/uploads
MAX_UPLOAD_MB=10
EOF
```

Generate a strong secret with: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.

> **Important:** `JWT_SECRET` must be a real random value. The code falls back to `local-dev-secret` ([server/src/config.js](server/src/config.js)) which is insecure for production.

### 1.5 Seed the initial data (first deploy only)

```bash
cd ~/cepm/server
npm run seed
```

This creates the schema and the seed admin user. **Change the seeded admin password after first login.** (Re-running `seed` on later deploys can reset/duplicate data — only run it once.)

### 1.6 Run the server under PM2 (auto-restart + start on boot)

```bash
cd ~/cepm/server
pm2 start src/index.js --name cepm-api
pm2 save
pm2 startup            # run the command it prints (sets up the systemd service)
```

Verify locally on the box: `curl http://localhost:5000/api/health` → `{"ok":true}`.

### 1.7 Put Nginx in front (port 80 → Node 5000)

CloudFront will send `/api/*` and `/uploads/*` to this instance over port 80. Nginx reverse-proxies to Node, and **rejects any request that doesn't carry the secret header CloudFront adds** — so even if someone learns the IP, they can't reach the app directly.

First pick a secret and keep it; you'll paste the same value into CloudFront in Part 2.3:

```bash
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"   # ORIGIN_SECRET
```

Create `/etc/nginx/conf.d/cepm.conf` (replace `<ORIGIN_SECRET>` with the value above):

```nginx
server {
    listen 80;
    server_name _;

    client_max_body_size 15m;   # must exceed MAX_UPLOAD_MB (10) + overhead

    # Only CloudFront knows this header. Direct hits to the IP get 403.
    # (The /api/health location below is exempt so you can smoke-test on the box.)
    if ($http_x_origin_secret != "<ORIGIN_SECRET>") { return 403; }

    location / {
        proxy_pass         http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
        proxy_set_header   X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto $scheme;
    }
}
```

```bash
sudo nginx -t && sudo systemctl enable --now nginx && sudo systemctl reload nginx
```

Smoke-test **on the box** (bypasses Nginx, so no header needed):
`curl http://localhost:5000/api/health` → `{"ok":true}`.

A request to the public IP **without** the header should now be refused (this is the lockdown working):
`curl -i http://$BACKEND_IP/api/health` → `403 Forbidden`. End-to-end testing happens through CloudFront in Part 3.

---

## Part 2 — Deploy the frontend (S3 + CloudFront)

### 2.1 Build the React app

Locally, from the repo root:

```bash
npm --prefix client install
npm --prefix client run build
# output: client/dist/
```

No build-time env is needed — the app uses relative `/api` and `/uploads` paths, which CloudFront resolves (Part 3).

### 2.2 Create the S3 bucket and upload

Keep the bucket **private**; CloudFront reaches it via Origin Access Control (OAC), not public access.

```bash
aws s3 mb s3://$APP_BUCKET --region $AWS_REGION
aws s3 sync client/dist/ s3://$APP_BUCKET/ --delete
```

### 2.3 Create the CloudFront distribution (two origins)

Do this in the **CloudFront console** (it's clearer than the CLI for multi-origin setups):

1. **Create distribution.**

2. **Origin 1 — the S3 site (default):**
   - Origin domain: select your `$APP_BUCKET` S3 bucket.
   - Origin access: **Origin access control settings (recommended)** → create an OAC. CloudFront will show a bucket policy to copy — apply it to the bucket so only CloudFront can read it.

3. **Origin 2 — the backend:**
   - Click **Add origin**.
   - Origin domain: `BACKEND_IP` (or the backend's DNS name).
   - Protocol: **HTTP only**, port **80**.
   - **Custom header** → add `X-Origin-Secret` = the `ORIGIN_SECRET` you generated in Part 1.7. CloudFront attaches this to every origin request; Nginx rejects anything without it. This is required, not optional — it's what makes the HTTP origin safe.

4. **Default behavior** (path `*`) → **S3 origin**:
   - Viewer protocol policy: **Redirect HTTP to HTTPS**.
   - Cache policy: **CachingOptimized**.

5. **Add behavior** → path pattern **`/api/*`** → **backend origin**:
   - Viewer protocol policy: Redirect HTTP to HTTPS.
   - Allowed methods: **GET, HEAD, OPTIONS, PUT, POST, PATCH, DELETE** (the API needs writes).
   - Cache policy: **CachingDisabled**.
   - Origin request policy: **AllViewer** (forwards headers like `Authorization` so JWT auth works).

6. **Add behavior** → path pattern **`/uploads/*`** → **backend origin**:
   - Allowed methods: GET, HEAD.
   - Cache policy: **CachingOptimized** (uploaded files have randomized names, so caching is safe).

7. **SPA routing — custom error responses** (so React Router deep links work):
   - 403 → response page `/index.html`, HTTP response code **200**.
   - 404 → response page `/index.html`, HTTP response code **200**.

8. **Default root object:** `index.html`.

9. Create. Wait for **Deployed** status, then note the domain, e.g. `https://d1234abcd.cloudfront.net`.

---

## Part 3 — Verify the wiring

Open the CloudFront domain in a browser:

- The React app loads (served from S3).
- Log in → network calls to `/api/...` succeed (routed to the backend; JWT in the `Authorization` header is forwarded).
- Upload a photo/PDF, then confirm it displays via `/uploads/...` (routed to the backend, then cached by CloudFront).
- Refresh on a deep route (e.g. `/expenses`) → still loads (custom error responses handle SPA routing).

If `/api` calls return errors, the usual cause is the `/api/*` behavior missing **AllViewer** origin request policy (the `Authorization` header isn't reaching the backend) or write methods not enabled.

---

## Part 4 — Backups (nightly SQLite + uploads → S3)

SQLite runs in **WAL mode** ([server/src/db.js:13](server/src/db.js#L13)), so always back up with the SQLite backup API (a plain `cp` of the `.db` file can miss the WAL).

```bash
aws s3 mb s3://$BACKUP_BUCKET --region $AWS_REGION   # run once, from your laptop
```

On the instance, create `~/cepm/backup.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail
BACKUP_BUCKET="cepm-backups-<your-unique-suffix>"
APP_DIR="/home/ec2-user/cepm/server"
STAMP=$(date +%Y%m%d-%H%M%S)
TMP=$(mktemp -d)

# Consistent SQLite snapshot (safe with WAL):
sqlite3 "$APP_DIR/database/app.db" ".backup '$TMP/app-$STAMP.db'"
gzip "$TMP/app-$STAMP.db"
aws s3 cp "$TMP/app-$STAMP.db.gz" "s3://$BACKUP_BUCKET/db/"

# Uploaded files:
tar -czf "$TMP/uploads-$STAMP.tar.gz" -C "$APP_DIR" uploads
aws s3 cp "$TMP/uploads-$STAMP.tar.gz" "s3://$BACKUP_BUCKET/uploads/"

rm -rf "$TMP"
```

```bash
chmod +x ~/cepm/backup.sh
# nightly at 02:30
( crontab -l 2>/dev/null; echo "30 2 * * * /home/ec2-user/cepm/backup.sh >> /home/ec2-user/cepm/backup.log 2>&1" ) | crontab -
```

The instance needs permission to write to `$BACKUP_BUCKET` — attach an **IAM role** (EC2) granting `s3:PutObject` on that bucket, or configure credentials with `aws configure` on Lightsail. Consider an **S3 lifecycle rule** to expire backups older than ~30–90 days.

**Restore:** pull the latest `app-*.db.gz`, gunzip it over `database/app.db` (with the server stopped: `pm2 stop cepm-api`), restore the uploads tarball, then `pm2 start cepm-api`.

---

## Part 5 — Redeploying after code changes

**Backend:**
```bash
rsync -av --exclude node_modules --exclude client/dist ./ ec2-user@$BACKEND_IP:/home/ec2-user/cepm/
ssh ec2-user@$BACKEND_IP 'cd ~/cepm/server && npm install --omit=dev && pm2 reload cepm-api'
```

**Frontend:**
```bash
npm --prefix client run build
aws s3 sync client/dist/ s3://$APP_BUCKET/ --delete
# invalidate CDN cache so users get the new build immediately:
aws cloudfront create-invalidation --distribution-id <DIST_ID> --paths "/*"
```

> Don't seed again. `npm run seed` is first-deploy only.

---

## Hardening

The origin lockdown is already part of the main flow: the security group limits port 80 to CloudFront's IP ranges (Part 1.1) **and** Nginx rejects any request missing the secret header CloudFront adds (Parts 1.7 + 2.3). These are two independent layers — keep both. Remaining items:

- **Strong `JWT_SECRET`** (Part 1.4) — never ship the dev fallback.
- **Rotate `ORIGIN_SECRET`** if it leaks: update the value in the Nginx config and the CloudFront origin's custom header (both must match).
- **Keep the OS patched:** `sudo dnf update -y` periodically; PM2 already restarts the app on crash/reboot.
- **Custom domain + TLS:** request an ACM cert (in `us-east-1` for CloudFront), add it as an Alternate Domain Name on the distribution, and point a Route 53 (or your DNS) record at the CloudFront domain.
- **End-to-end TLS to the origin (optional, advanced):** if "TLS terminates at CloudFront, HTTP to origin" isn't acceptable for your compliance needs, put a domain on the instance, install a Let's Encrypt cert via certbot, switch the CloudFront origin to **HTTPS only / port 443**, and update the security group accordingly. CloudFront requires a publicly trusted cert on the origin — self-signed won't work.

---

## Rough monthly cost

| Item | Approx. |
|---|---|
| Lightsail/EC2 small instance | $5–10 |
| S3 (static site + backups) | < $1 |
| CloudFront (low traffic) | < $1–2 |
| **Total** | **~$7–13 / month** |

---

## Quick reference

| Task | Command |
|---|---|
| Backend logs | `pm2 logs cepm-api` |
| Restart backend | `pm2 reload cepm-api` |
| Health check | `curl http://$BACKEND_IP/api/health` |
| Redeploy frontend | `npm --prefix client run build && aws s3 sync client/dist/ s3://$APP_BUCKET/ --delete` |
| Invalidate CDN | `aws cloudfront create-invalidation --distribution-id <DIST_ID> --paths "/*"` |
| Manual backup | `~/cepm/backup.sh` |
