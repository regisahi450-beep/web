const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 5000;
const SECRET_KEY = process.env.SECRET_KEY || 'university_club_system_secret_2026';

app.use(cors());
app.use(express.json());

// --- DATA DIRECTORY SETUP ---

const DATA_DIR = path.join(__dirname, '..', 'data');
const DATABASE_FILE = path.join(DATA_DIR, 'database.json');

if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

const defaultDB = { users: [], clubs: [], memberships: [] };
if (!fs.existsSync(DATABASE_FILE)) {
    fs.writeFileSync(DATABASE_FILE, JSON.stringify(defaultDB, null, 2));
}

function getData() {
    return JSON.parse(fs.readFileSync(DATABASE_FILE, 'utf8'));
}

function saveData(data) {
    fs.writeFileSync(DATABASE_FILE, JSON.stringify(data, null, 2));
}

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
    const data = getData();
    if (data.users.find(u => u.email === email)) {
        return res.status(400).json({ error: 'Email already exists' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const newUser = {
        id: Date.now(),
        name,
        email,
        password: hashedPassword,
        role: role || 'student',
        created_at: new Date().toISOString()
    };

    data.users.push(newUser);
    saveData(data);

    const token = jwt.sign({ id: newUser.id, role: newUser.role, name: newUser.name }, SECRET_KEY);
    res.status(201).json({ token, user: { id: newUser.id, name: newUser.name, email: newUser.email, role: newUser.role } });
});

app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body;
    const data = getData();
    const user = data.users.find(u => u.email === email);

    if (user && await bcrypt.compare(password, user.password)) {
        const token = jwt.sign({ id: user.id, role: user.role, name: user.name }, SECRET_KEY);
        res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
    } else {
        res.status(401).json({ error: 'Invalid credentials' });
    }
});

// --- CLUB ROUTES ---

app.get('/api/clubs', (req, res) => {
    const data = getData();
    res.json(data.clubs);
});

app.post('/api/clubs', authenticate, (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Only admins can create clubs' });
    const { name, description, category } = req.body;
    const data = getData();

    const newClub = {
        id: Date.now(),
        name,
        description: description || '',
        category: category || 'Other',
        created_by: req.user.id,
        created_at: new Date().toISOString()
    };

    data.clubs.push(newClub);
    saveData(data);
    res.status(201).json(newClub);
});

// --- MEMBERSHIP ROUTES ---

app.post('/api/memberships/apply', authenticate, (req, res) => {
    const { club_id } = req.body;
    const data = getData();
    if (data.memberships.some(m => m.user_id === req.user.id && m.club_id === parseInt(club_id))) {
        return res.status(400).json({ error: 'Already applied' });
    }

    const newMembership = {
        id: Date.now(),
        user_id: req.user.id,
        club_id: parseInt(club_id),
        status: 'pending',
        applied_at: new Date().toISOString()
    };

    data.memberships.push(newMembership);
    saveData(data);
    res.status(201).json({ message: 'Application submitted' });
});

app.get('/api/memberships/my', authenticate, (req, res) => {
    const data = getData();
    const userMemberships = data.memberships.filter(m => m.user_id === req.user.id);
    const clubs = data.clubs.reduce((acc, club) => {
        acc[club.id] = club.name;
        return acc;
    }, {});

    const result = userMemberships.map(m => ({
        ...m,
        club_name: clubs[m.club_id] || 'Unknown club'
    }));
    res.json(result);
});

app.get('/api/memberships/pending', authenticate, (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    const data = getData();
    const pending = data.memberships
        .filter(m => m.status === 'pending')
        .map(m => ({
            ...m,
            user_name: data.users.find(u => u.id === m.user_id)?.name || 'Unknown',
            club_name: data.clubs.find(c => c.id === m.club_id)?.name || 'Unknown club'
        }));
    res.json(pending);
});

app.patch('/api/memberships/:id', authenticate, (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    const { status } = req.body;
    const data = getData();
    const membership = data.memberships.find(m => m.id === parseInt(req.params.id));
    if (!membership) return res.status(404).json({ error: 'Membership not found' });
    membership.status = status;
    saveData(data);
    res.json({ message: 'Status updated' });
});

app.listen(PORT, () => {
    console.log(`University Club System API running on port ${PORT}`);
});
