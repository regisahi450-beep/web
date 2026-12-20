import express from 'express';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { Pool } from 'pg';

// ---------------------------------------------------------------------------
// Express app (API)
// ---------------------------------------------------------------------------
const app = express();
const SECRET_KEY = 'university_club_system_secret_2026';
let dbPool = null;

// Lazy pg pool (created per-worker; Workers isolate per-request by default,
// so we attach the pool to the global scope to reuse the TCP connection).
function getPool(env) {
    if (dbPool) return dbPool;
    dbPool = new Pool({
        connectionString: env.DATABASE_URL,
        ssl: { rejectUnauthorized: false },
        max: 5,
        idleTimeoutMillis: 30000
    });
    // Keep-alive: Neon pooler drops idle connections
    dbPool.on('error', (err) => console.error('pg pool error', err.message));
    return dbPool;
}

async function initSchema(env) {
    const pool = getPool(env);
    await pool.query(`
        CREATE TABLE IF NOT EXISTS users (
            id SERIAL PRIMARY KEY,
            name VARCHAR(100) NOT NULL,
            email VARCHAR(100) UNIQUE NOT NULL,
            password TEXT NOT NULL,
            role VARCHAR(20) DEFAULT 'student',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    `);
    await pool.query(`
        CREATE TABLE IF NOT EXISTS clubs (
            id SERIAL PRIMARY KEY,
            name VARCHAR(100) NOT NULL,
            description TEXT,
            category VARCHAR(50),
            created_by INTEGER REFERENCES users(id),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    `);
    await pool.query(`
        CREATE TABLE IF NOT EXISTS memberships (
            id SERIAL PRIMARY KEY,
            user_id INTEGER REFERENCES users(id),
            club_id INTEGER REFERENCES clubs(id),
            status VARCHAR(20) DEFAULT 'pending',
            applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(user_id, club_id)
        )
    `);
    console.log('Neon schema verified');
}

app.use(cors());
app.use(express.json());

// Authentication middleware
const authenticate = (req, res, next) => {
    const token = req.headers['authorization']?.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'Access denied' });
    try {
        req.user = jwt.verify(token, SECRET_KEY);
        next();
    } catch (err) {
        res.status(400).json({ error: 'Invalid token' });
    }
};

// --- AUTH ROUTES ---

app.post('/api/auth/register', async (req, res) => {
    const { name, email, password, role } = req.body;
    const pool = getPool(req.env);
    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        const result = await pool.query(
            `INSERT INTO users (name, email, password, role)
             VALUES ($1, $2, $3, $4) RETURNING id, name, email, role`,
            [name, email, hashedPassword, role || 'student']
        );
        const user = result.rows[0];
        const token = jwt.sign({ id: user.id, role: user.role, name: user.name }, SECRET_KEY);
        res.status(201).json({ token, user });
    } catch (err) {
        if (err.code === '23505') return res.status(400).json({ error: 'Email already exists' });
        console.error(err);
        res.status(500).json({ error: 'Registration failed' });
    }
});

app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body;
    const pool = getPool(req.env);
    try {
        const { rows: [user] } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
        if (user && await bcrypt.compare(password, user.password)) {
            const token = jwt.sign({ id: user.id, role: user.role, name: user.name }, SECRET_KEY);
            res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
        } else {
            res.status(401).json({ error: 'Invalid credentials' });
        }
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Login failed' });
    }
});

// --- CLUB ROUTES ---

app.get('/api/clubs', async (req, res) => {
    try {
        const { rows } = await getPool(req.env).query('SELECT * FROM clubs ORDER BY created_at DESC');
        res.json(rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to fetch clubs' });
    }
});

app.post('/api/clubs', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Only admins can create clubs' });
    const { name, description, category } = req.body;
    try {
        const result = await getPool(req.env).query(
            `INSERT INTO clubs (name, description, category, created_by)
             VALUES ($1, $2, $3, $4) RETURNING *`,
            [name, description || '', category || 'Other', req.user.id]
        );
        res.status(201).json(result.rows[0]);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to create club' });
    }
});

// --- MEMBERSHIP ROUTES ---

app.post('/api/memberships/apply', authenticate, async (req, res) => {
    const { club_id } = req.body;
    try {
        await getPool(req.env).query(
            'INSERT INTO memberships (user_id, club_id) VALUES ($1, $2)',
            [req.user.id, parseInt(club_id)]
        );
        res.status(201).json({ message: 'Application submitted' });
    } catch (err) {
        if (err.code === '23505') return res.status(400).json({ error: 'Already applied to this club' });
        if (err.code === '23503') return res.status(404).json({ error: 'Club not found' });
        console.error(err);
        res.status(500).json({ error: 'Failed to submit application' });
    }
});

app.get('/api/memberships/my', authenticate, async (req, res) => {
    try {
        const { rows } = await getPool(req.env).query(
            `SELECT m.*, c.name AS club_name, c.category
             FROM memberships m JOIN clubs c ON m.club_id = c.id
             WHERE m.user_id = $1 ORDER BY m.applied_at DESC`,
            [req.user.id]
        );
        res.json(rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to fetch memberships' });
    }
});

app.get('/api/memberships/pending', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    try {
        const { rows } = await getPool(req.env).query(
            `SELECT m.id, m.status, m.applied_at,
                    u.name AS user_name, u.email AS user_email,
                    c.name AS club_name
             FROM memberships m
             JOIN users u ON m.user_id = u.id
             JOIN clubs c ON m.club_id = c.id
             WHERE m.status = 'pending'
             ORDER BY m.applied_at DESC`
        );
        res.json(rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to fetch pending applications' });
    }
});

app.patch('/api/memberships/:id', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    const { status } = req.body;
    if (!['approved', 'rejected', 'pending'].includes(status)) {
        return res.status(400).json({ error: 'Invalid status' });
    }
    try {
        const result = await getPool(req.env).query(
            'UPDATE memberships SET status = $1 WHERE id = $2 RETURNING id',
            [status, parseInt(req.params.id)]
        );
        if (result.rowCount === 0) return res.status(404).json({ error: 'Membership not found' });
        res.json({ message: 'Status updated' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to update membership' });
    }
});

// ---------------------------------------------------------------------------
// Cloudflare Worker entry: API + static frontend (same-origin, no CORS needed
// in the browser, no localhost hardcoding)
// ---------------------------------------------------------------------------

// Schema init runs once per worker isolate (cached in globalThis), API routes
// await it so tables exist before first query.
let initPromise = null;
function ensureSchema(env) {
    if (!initPromise) {
        initPromise = initSchema(env).catch((err) => {
            initPromise = null; // allow retry on next request
            console.error('schema init failed:', err.message);
        });
    }
    return initPromise;
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);

        if (url.pathname.startsWith('/api/')) {
            await ensureSchema(env);
            return app.fetch(request, env);
        }

        // Static frontend assets (Wrangler assets binding)
        if (env.ASSETS) {
            const asset = await env.ASSETS.fetch(request);
            if (asset.status !== 404) return asset;
            // SPA fallback: unknown non-API routes serve the dashboard
            if (request.method === 'GET' && url.pathname !== '/index.html') {
                return env.ASSETS.fetch(new Request(new URL('/index.html', url.origin)));
            }
            return asset;
        }

        return new Response('Not Found', { status: 404 });
    }
};
