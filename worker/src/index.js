// ---------------------------------------------------------------------------
// Cloudflare Worker — API only (the static frontend lives on Cloudflare Pages)
// Talks to Neon PostgreSQL via `pg` with nodejs_compat_v2.
// CORS is enabled so the Pages-hosted frontend can call this Worker.
// ---------------------------------------------------------------------------
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { Pool } from 'pg';

const SECRET_KEY = 'university_club_system_secret_2026';

// --- Neon pg pool (persisted on globalThis so the TCP connection survives
//     between requests within the same isolate) ---
function getPool(env) {
    if (!globalThis.__pool) {
        globalThis.__pool = new Pool({
            connectionString: env.DATABASE_URL,
            ssl: { rejectUnauthorized: false },
            max: 5,
            idleTimeoutMillis: 30000
        });
        globalThis.__pool.on('error', (e) => console.error('pg pool error', e.message));
    }
    return globalThis.__pool;
}

let schemaPromise = null;
function ensureSchema(env) {
    if (!schemaPromise) {
        schemaPromise = (async () => {
            const pool = getPool(env);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS users (
                    id SERIAL PRIMARY KEY,
                    name VARCHAR(100) NOT NULL,
                    email VARCHAR(100) UNIQUE NOT NULL,
                    password TEXT NOT NULL,
                    role VARCHAR(20) DEFAULT 'student',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )`);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS clubs (
                    id SERIAL PRIMARY KEY,
                    name VARCHAR(100) NOT NULL,
                    description TEXT,
                    category VARCHAR(50),
                    created_by INTEGER REFERENCES users(id),
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )`);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS memberships (
                    id SERIAL PRIMARY KEY,
                    user_id INTEGER REFERENCES users(id),
                    club_id INTEGER REFERENCES clubs(id),
                    status VARCHAR(20) DEFAULT 'pending',
                    applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE(user_id, club_id)
                )`);
        })().catch((err) => {
            schemaPromise = null; // retry on the next request
            console.error('schema init failed:', err.message);
            throw err;
        });
    }
    return schemaPromise;
}

// --- Helpers ---
function json(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' }
    });
}

function corsHeaders(env) {
    return {
        'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Max-Age': '86400'
    };
}

function withCors(response, env) {
    const headers = new Headers(response.headers);
    Object.entries(corsHeaders(env)).forEach(([k, v]) => headers.set(k, v));
    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers
    });
}

function getToken(request) {
    const header = request.headers.get('authorization') || '';
    return header.startsWith('Bearer ') ? header.slice(7) : null;
}

function readBody(request) {
    return request.json().catch(() => ({}));
}

// --- Authenticated API router ---
async function handleApi(request, env, pathname) {
    const pool = getPool(env);
    const method = request.method;

    // Public: login / register
    if (method === 'POST' && pathname === '/api/auth/register') {
        const { name, email, password, role } = await readBody(request);
        try {
            const hash = await bcrypt.hash(password, 10);
            const { rows: [user] } = await pool.query(
                'INSERT INTO users (name, email, password, role) VALUES ($1,$2,$3,$4) RETURNING id, name, email, role',
                [name, email, hash, role || 'student']
            );
            const token = jwt.sign({ id: user.id, role: user.role, name: user.name }, SECRET_KEY);
            return json({ token, user }, 201);
        } catch (err) {
            if (err.code === '23505') return json({ error: 'Email already exists' }, 400);
            console.error(err);
            return json({ error: 'Registration failed' }, 500);
        }
    }

    if (method === 'POST' && pathname === '/api/auth/login') {
        const { email, password } = await readBody(request);
        const { rows: [user] } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
        if (user && await bcrypt.compare(password, user.password)) {
            const token = jwt.sign({ id: user.id, role: user.role, name: user.name }, SECRET_KEY);
            return json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
        }
        return json({ error: 'Invalid credentials' }, 401);
    }

    // Everything below requires a valid JWT
    const token = getToken(request);
    let user = null;
    if (token) {
        try {
            user = jwt.verify(token, SECRET_KEY);
        } catch {
            return json({ error: 'Invalid token' }, 400);
        }
    }
    if (!user) return json({ error: 'Access denied' }, 401);

    const requireAdmin = () => (user.role === 'admin' ? null : json({ error: 'Only admins can do that' }, 403));

    // GET /api/clubs  (public)
    if (method === 'GET' && pathname === '/api/clubs') {
        const { rows } = await pool.query('SELECT * FROM clubs ORDER BY created_at DESC');
        return json(rows);
    }

    // POST /api/clubs (admin)
    if (method === 'POST' && pathname === '/api/clubs') {
        const guard = requireAdmin();
        if (guard) return guard;
        const { name, description, category } = await readBody(request);
        const { rows: [club] } = await pool.query(
            'INSERT INTO clubs (name, description, category, created_by) VALUES ($1,$2,$3,$4) RETURNING *',
            [name, description || '', category || 'Other', user.id]
        );
        return json(club, 201);
    }

    // POST /api/memberships/apply
    if (method === 'POST' && pathname === '/api/memberships/apply') {
        const { club_id } = await readBody(request);
        try {
            await pool.query('INSERT INTO memberships (user_id, club_id) VALUES ($1,$2)', [user.id, parseInt(club_id)]);
            return json({ message: 'Application submitted' }, 201);
        } catch (err) {
            if (err.code === '23505') return json({ error: 'Already applied to this club' }, 400);
            if (err.code === '23503') return json({ error: 'Club not found' }, 404);
            console.error(err);
            return json({ error: 'Failed to submit application' }, 500);
        }
    }

    // GET /api/memberships/my
    if (method === 'GET' && pathname === '/api/memberships/my') {
        const { rows } = await pool.query(
            'SELECT m.*, c.name AS club_name, c.category FROM memberships m JOIN clubs c ON m.club_id = c.id WHERE m.user_id = $1 ORDER BY m.applied_at DESC',
            [user.id]
        );
        return json(rows);
    }

    // GET /api/memberships/pending (admin)
    if (method === 'GET' && pathname === '/api/memberships/pending') {
        const guard = requireAdmin();
        if (guard) return guard;
        const { rows } = await pool.query(
            `SELECT m.id, m.status, m.applied_at, u.name AS user_name, u.email AS user_email, c.name AS club_name
             FROM memberships m
             JOIN users u ON m.user_id = u.id
             JOIN clubs c ON m.club_id = c.id
             WHERE m.status = 'pending'
             ORDER BY m.applied_at DESC`
        );
        return json(rows);
    }

    // PATCH /api/memberships/:id (admin)
    const membershipMatch = pathname.match(/^\/api\/memberships\/(\d+)$/);
    if (method === 'PATCH' && membershipMatch) {
        const guard = requireAdmin();
        if (guard) return guard;
        const { status } = await readBody(request);
        if (!['approved', 'rejected', 'pending'].includes(status)) {
            return json({ error: 'Invalid status' }, 400);
        }
        const { rowCount } = await pool.query(
            'UPDATE memberships SET status = $1 WHERE id = $2',
            [status, membershipMatch[1]]
        );
        if (rowCount === 0) return json({ error: 'Membership not found' }, 404);
        return json({ message: 'Status updated' });
    }

    return json({ error: 'Not found' }, 404);
}

// --- Worker entry point (API only; the frontend is served by Cloudflare Pages) ---
export default {
    async fetch(request, env) {
        const url = new URL(request.url);

        if (!url.pathname.startsWith('/api/')) {
            return new Response(JSON.stringify({ error: 'Not found' }), {
                status: 404,
                headers: { 'Content-Type': 'application/json', ...corsHeaders(env) }
            });
        }

        // CORS preflight from the Pages-hosted frontend
        if (request.method === 'OPTIONS') {
            return new Response(null, { status: 204, headers: corsHeaders(env) });
        }

        try {
            await ensureSchema(env);
            const response = await handleApi(request, env, url.pathname);
            return withCors(response, env);
        } catch (err) {
            console.error(err);
            return withCors(json({ error: 'Internal server error' }, 500), env);
        }
    }
};
