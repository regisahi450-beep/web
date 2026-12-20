const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const { pool, init } = require('./db');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 5000;
const SECRET_KEY = process.env.SECRET_KEY || 'university_club_system_secret_2026';

app.use(cors());
app.use(express.json());

// Authentication middleware
const authenticate = (req, res, next) => {
    const token = req.headers['authorization']?.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'Access denied' });

    try {
        const decoded = jwt.verify(token, SECRET_KEY);
        req.user = decoded;
        next();
    } catch (err) {
        res.status(400).json({ error: 'Invalid token' });
    }
};

// --- AUTH ROUTES ---

app.post('/api/auth/register', async (req, res) => {
    const { name, email, password, role } = req.body;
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
        if (err.code === '23505') {
            return res.status(400).json({ error: 'Email already exists' });
        }
        console.error(err);
        res.status(500).json({ error: 'Registration failed' });
    }
});

app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body;
    try {
        const { rows: [user] } = await pool.query(
            'SELECT * FROM users WHERE email = $1',
            [email]
        );

        if (user && await bcrypt.compare(password, user.password)) {
            const token = jwt.sign({ id: user.id, role: user.role, name: user.name }, SECRET_KEY);
            res.json({
                token,
                user: { id: user.id, name: user.name, email: user.email, role: user.role }
            });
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
        const { rows } = await pool.query('SELECT * FROM clubs ORDER BY created_at DESC');
        res.json(rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to fetch clubs' });
    }
});

app.post('/api/clubs', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Only admins can create clubs' });
    }
    const { name, description, category } = req.body;
    try {
        const result = await pool.query(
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
        await pool.query(
            'INSERT INTO memberships (user_id, club_id) VALUES ($1, $2)',
            [req.user.id, parseInt(club_id)]
        );
        res.status(201).json({ message: 'Application submitted' });
    } catch (err) {
        if (err.code === '23505') {
            return res.status(400).json({ error: 'Already applied to this club' });
        }
        if (err.code === '23503') {
            return res.status(404).json({ error: 'Club not found' });
        }
        console.error(err);
        res.status(500).json({ error: 'Failed to submit application' });
    }
});

app.get('/api/memberships/my', authenticate, async (req, res) => {
    try {
        const { rows } = await pool.query(
            `SELECT m.*, c.name AS club_name, c.category
             FROM memberships m
             JOIN clubs c ON m.club_id = c.id
             WHERE m.user_id = $1
             ORDER BY m.applied_at DESC`,
            [req.user.id]
        );
        res.json(rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to fetch memberships' });
    }
});

app.get('/api/memberships/pending', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Forbidden' });
    }
    try {
        const { rows } = await pool.query(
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
    if (req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Forbidden' });
    }
    const { status } = req.body;
    if (!['approved', 'rejected', 'pending'].includes(status)) {
        return res.status(400).json({ error: 'Invalid status' });
    }
    try {
        const result = await pool.query(
            'UPDATE memberships SET status = $1 WHERE id = $2 RETURNING id',
            [status, parseInt(req.params.id)]
        );
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'Membership not found' });
        }
        res.json({ message: 'Status updated' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to update membership' });
    }
});

// --- START SERVER ---

init()
    .then(() => {
        app.listen(PORT, () => {
            console.log(`University Club System API running on port ${PORT}`);
            console.log('Connected to Neon PostgreSQL database');
        });
    })
    .catch((err) => {
        console.error('Failed to connect to database:', err.message);
        process.exit(1);
    });
