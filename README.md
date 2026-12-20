# University Club Membership System

A web application for managing university club memberships — students browse and apply to clubs, admins create clubs and approve/reject applications.

**Built for CSE 3391 Web Engineering (IUBAT, Fall 2026)**

## Architecture

| Layer | Technology |
|---|---|
| Frontend | Vanilla HTML, CSS, JavaScript (static assets) |
| Backend | Cloudflare Worker — plain `fetch`/`Response` API (no framework), `nodejs_compat_v2` |
| Database | PostgreSQL on [Neon](https://neon.tech) via the `pg` driver |
| Hosting | Cloudflare Workers — a single Worker serves the API *and* the static frontend, so everything is same-origin (no CORS, no hardcoded localhost) |
| Auth | JWT (`jsonwebtoken`) + bcryptjs password hashing, role-based access (student / admin) |

## How it works

`src/index.js` exports one Worker `fetch` handler:

1. Any request to `/api/*` is routed to the JSON API (JWT middleware inline, parameterized SQL).
2. All other requests fall through to `env.ASSETS` (the `static/` folder), with an SPA fallback to `index.html`.
3. A single `pg` connection pool is persisted on `globalThis` so the Neon TCP connection is reused across requests; the three tables are created automatically on the first API request.

## Local Development

```bash
npm install

# 1. Create a local .env file (gitignored):
#    DATABASE_URL=postgresql://neondb_owner:YOUR_KEY@ep-xxx-pooler.c-5.aws.neon.tech/neondb?sslmode=require

# 2. Run the Worker locally (serves frontend + API on http://localhost:8787):
npx wrangler dev
```

> Wrangler reads `DATABASE_URL` from `.env` for local dev. The `nodejs_compat_v2` flag (set in `wrangler.jsonc`) is what allows `pg` to open a real TCP connection to Neon from the Worker.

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

## Deploying to Cloudflare

This is a **Cloudflare Worker**, not a Pages project — do *not* deploy it to Pages (Pages is static-only and cannot run the API).

```bash
# 1. Log in
npx wrangler login

# 2. Deploy (frontend + API as one Worker)
npx wrangler deploy

# 3. Set your Neon connection string as a Worker secret (never committed to git):
npx wrangler secret put DATABASE_URL
#   then paste the connection string when prompted.
#   Verify: npx wrangler secret list
```

Your app will be live at `https://university-club-system.<your-account>.workers.dev`.

> To create the first **admin** account, register with `"role": "admin"` in the request body, or update a student row in Neon: `UPDATE users SET role='admin' WHERE id=1;`

## Security Notes

- `.env` is gitignored — `DATABASE_URL` lives in a Worker secret, never in the repo.
- Passwords are hashed with bcryptjs (10 rounds); the DB stores only the hash.
- All user input goes through parameterized SQL queries (no SQL injection).
- JWTs are verified on every authenticated route; admin-only routes check the role claim.
- `SECRET_KEY` is currently hardcoded in `src/index.js` — for production, move it to a Worker secret and read it from `env`.
