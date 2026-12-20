# University Club Membership System

A web application for managing university club memberships — students browse and apply to clubs, admins create clubs and approve/reject applications.

**Built for CSE 3391 Web Engineering (IUBAT, Fall 2026)**

## Architecture

| Layer | Technology |
|---|---|
| Frontend | Vanilla HTML, CSS, JavaScript (static files) |
| Frontend hosting | [Cloudflare Pages](https://pages.cloudflare.com) — static site |
| Backend | Cloudflare Worker — plain `fetch`/`Response` JSON API (no framework), `nodejs_compat_v2` |
| Database | PostgreSQL on [Neon](https://neon.tech) via the `pg` driver |
| Auth | JWT (`jsonwebtoken`) + bcryptjs password hashing, role-based access (student / admin) |

## Repository layout

```
static/          → Cloudflare Pages site (HTML/CSS/JS frontend)
worker/          → Cloudflare Worker (API only, talks to Neon)
  src/index.js   → the fetch handler + routes
  wrangler.jsonc → Worker config
```

The frontend calls the API cross-origin (Pages → Worker), so the Worker sends CORS headers. The API URL is configured in **one place**: `static/js/config.js` (`API_BASE`).

## Deploying (2 steps)

### 1. Deploy the API Worker

```bash
cd worker
npm install
npx wrangler login
npx wrangler deploy

# Set your Neon connection string as a Worker secret (never committed to git):
npx wrangler secret put DATABASE_URL
#   paste the connection string when prompted
#   verify: npx wrangler secret list
```

Wrangler prints the Worker URL (e.g. `https://university-club-system.<your-account>.workers.dev`).

### 2. Put the Worker URL in the frontend

Open `static/js/config.js` and replace the placeholder:

```js
const API_BASE = 'https://university-club-system.<your-account>.workers.dev';
```

### 3. Deploy the frontend to Cloudflare Pages

In the Cloudflare dashboard: **Workers & Pages → Create → Pages → Connect to Git**, select this repo:

- Build command: *(leave empty)*
- Build output directory: `static`

Or from the CLI:

```bash
npx wrangler pages deploy static --project-name=university-club-system
```

Pages builds on git push, so any change to `static/` redeploys automatically; the API redeploy only when you run `wrangler deploy` from `worker/`.

## How the API works

`worker/src/index.js` exports one Worker `fetch` handler:

1. Requests under `/api/*` hit the JSON routes (inline JWT auth, parameterized SQL).
2. CORS headers are added to every response (`OPTIONS` preflight handled), so the Pages site can call the Worker.
3. A single `pg` pool is persisted on `globalThis` so the Neon TCP connection is reused across requests; the three tables are created automatically on the first API request.

## API Endpoints

| Method | Route | Auth | Description |
|---|---|---|---|
| POST | `/api/auth/register` | — | Create account (student or admin) |
| POST | `/api/auth/login` | — | Get JWT token |
| GET | `/api/clubs` | — | List all clubs |
| POST | `/api/clubs` | admin | Create a club |
| POST | `/api/memberships/apply` | any | Apply to join a club |
| GET | `/api/memberships/my` | any | Show my applications + status |
| GET | `/api/memberships/pending` | admin | List pending applications |
| PATCH | `/api/memberships/:id` | admin | Approve / reject an application |

Database tables (`users`, `clubs`, `memberships`) are created automatically on first API request.

> To create the first **admin** account, register with `"role": "admin"`, or update a row in Neon: `UPDATE users SET role='admin' WHERE id=1;`

## Local Development

```bash
cd worker
npm install

# 1. Create worker/.env (gitignored):
#    DATABASE_URL=postgresql://neondb_owner:YOUR_KEY@ep-xxx-pooler.c-5.aws.neon.tech/neondb?sslmode=require

# 2. Run the API locally (http://localhost:8787):
npx wrangler dev
```

For the frontend, just open `static/index.html` (or run any static server in `static/`) and point `API_BASE` in `config.js` at `http://localhost:8787`.

> The `nodejs_compat_v2` flag (in `worker/wrangler.jsonc`) is what allows `pg` to open a real TCP connection to Neon from the Worker.

## Security Notes

- `DATABASE_URL` lives in a Worker secret (and `.env` locally, which is gitignored) — never in the repo.
- Passwords are hashed with bcryptjs (10 rounds); the DB stores only the hash.
- All user input goes through parameterized SQL queries (no SQL injection).
- JWTs are verified on every authenticated route; admin-only routes check the role claim.
- `SECRET_KEY` is currently hardcoded in `worker/src/index.js` — for production, move it to a Worker secret and read it from `env`.
- Optionally set the `ALLOWED_ORIGIN` Worker secret to your Pages URL to restrict CORS to your own site instead of `*`.
