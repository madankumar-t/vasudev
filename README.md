# Construction Expense & Progress Manager (CEPM)

A lightweight, responsive web app for a small construction company to manage **one
building/construction project at a time** — expenses, client & vendor payments,
progress photos, vendors/labour, and reports. Runs **locally**, works on both
laptop and mobile browsers.

**Stack:** React + Vite · Node.js + Express · SQLite (better-sqlite3) · local file
storage (multer) · JWT auth with bcrypt password hashing.

---

## 1. Requirements

- Node.js 18+ (tested on Node 20)
- npm 9+

## 2. Setup

From the project root:

```bash
npm install            # root dev tools (concurrently)
npm run install:all    # installs root + server + client dependencies
npm run seed           # creates the SQLite DB and inserts sample data
npm run dev            # starts backend (5000) and frontend (5173) together
```

> `npm run install:all` is a convenience script. You can also install manually:
> `npm install`, then `npm --prefix server install`, then `npm --prefix client install`.

Then open **http://localhost:5173**.

- Frontend (Vite): http://localhost:5173
- Backend (Express API): http://localhost:5000
  (Vite proxies `/api` and `/uploads` to the backend, so you only need to open 5173.)

## 3. Default login accounts

| Role        | Username     | Password        | Capabilities |
|-------------|--------------|-----------------|--------------|
| Admin       | `admin`      | `admin123`      | Everything: users, expenses, payments, photos, delete, reports |
| Accountant  | `accountant` | `accountant123` | Add/edit expenses, payments, uploads, reports (no user mgmt, no delete) |
| Read Only   | `readonly`   | `readonly123`   | View dashboard, expenses, payments, photos, reports only |

> ⚠️ These are for local testing only. Change them from the **Users** page (Admin) after first login.

## 4. Environment variables

Configured in `server/.env` (a working copy is included; see `server/.env.example`):

```
SERVER_PORT=5000
JWT_SECRET=local-dev-secret
DATABASE_PATH=./database/app.db
UPLOAD_DIR=./uploads
MAX_UPLOAD_MB=10
CLIENT_ORIGIN=http://localhost:5173
```

## 5. Project structure

```
.
├── package.json            # root scripts (dev, seed, install:all) via concurrently
├── client/                 # React + Vite frontend
│   ├── vite.config.js       # dev proxy to backend
│   └── src/
│       ├── api.js           # fetch wrapper (JWT)
│       ├── auth.jsx         # auth context + role helpers
│       ├── App.jsx          # routes + protected routes
│       ├── components/      # Layout (responsive nav), shared UI
│       └── pages/           # Login, Dashboard, Expenses, Payments, Progress, Vendors, Reports, Project, Users
└── server/                 # Express backend
    ├── .env
    ├── database/app.db      # SQLite DB (created by seed/first run)
    ├── uploads/             # progress / expenses / payments file storage
    └── src/
        ├── index.js         # app entry
        ├── db.js            # schema init
        ├── seed.js          # sample data
        ├── middleware/      # auth, upload (multer), error handling
        └── routes/          # auth, users, project, categories, vendors, expenses, progress, payments, reports
```

## 6. Features

- **Dashboard:** budget, total expenses, client received, vendor/labour paid,
  pending balances, expense-by-category & monthly charts, recent activity.
- **Expenses:** full CRUD, search, filter (category/vendor/status/date range),
  bill/receipt/invoice upload, filtered total. Delete = Admin only.
- **Payments:** client-received & vendor/labour-paid, filters, totals & balance,
  optional proof upload. Delete = Admin only.
- **Progress photos:** upload, gallery, filter by area/date, lightbox view.
- **Vendors/Labour:** CRUD with linked expense/paid/pending totals.
- **Reports:** Expense, Daily Progress, Payment Balance, Vendor-wise, Monthly
  Summary — with CSV export and print-friendly view.
- **Users:** Admin-only management.
- **Roles enforced** on both backend (API guards) and frontend (hidden/disabled actions).

## 7. File uploads

- Stored under `server/uploads/{progress,expenses,payments}`; metadata in SQLite.
- Allowed: images `jpg jpeg png webp`, documents `pdf`. Max size: `MAX_UPLOAD_MB` (default 10MB).

## 8. Reset the database

Re-running the seed wipes and repopulates all tables:

```bash
npm run seed
```

To start completely fresh, delete `server/database/app.db` (and the `-wal`/`-shm`
files) and the contents of `server/uploads/*`, then run `npm run seed`.

## 9. Manual test checklist

1. Log in as **admin**, **accountant**, **readonly** — confirm the readonly user sees no add/edit/delete buttons.
2. Add an expense (admin/accountant) and attach a receipt; verify it appears with a "View" link.
3. Filter expenses by category/date and confirm the filtered total updates.
4. Record a **client payment received** and a **vendor/labour payment made**; check dashboard balances change.
5. Upload a progress photo; confirm it shows in the gallery and recent uploads.
6. Add a vendor and confirm expense/paid/pending totals compute.
7. Open **Reports**, switch tabs, export a CSV, and try the Print button.
8. As **admin**, create a new user and log in as them.
9. Confirm **delete** buttons are absent for accountant/readonly and present for admin.

## 10. Troubleshooting

**"Connection refused" / page loads but login fails**
- Open the app at **http://localhost:5173** — *not* `:5000` (that's the API only).
- A previous run may have left a process holding a port. If `npm run dev` prints
  `EADDRINUSE: address already in use :::5000`, the backend didn't start. Free the port:
  - Windows: `npx kill-port 5000 5173` (or change `SERVER_PORT` in `server/.env`).
  - macOS/Linux: `lsof -ti:5000 | xargs kill`
  Then run `npm run dev` again. Always stop the dev servers with **Ctrl+C** so children exit.

**Opening from a phone**
- Vite binds to the network (`host: true`). Run `npm run dev` and use the **Network**
  URL it prints, e.g. `http://<your-computer-ip>:5173`, from the phone on the same Wi-Fi.
- The laptop's firewall must allow inbound on port 5173. (You do *not* need to expose
  5000 — Vite proxies `/api` to the backend on the laptop itself.)

## 11. Production note

This app is intended for **local use**. For any networked/production deployment,
change `JWT_SECRET`, set strong passwords, build the client (`npm run build`) and
serve it behind a proper web server, and restrict CORS / file serving.
