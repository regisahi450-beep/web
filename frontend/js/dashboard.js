document.addEventListener('DOMContentLoaded', async () => {
    const token = localStorage.getItem('token');
    const user = JSON.parse(localStorage.getItem('user'));

    if (!token) {
        window.location.href = 'index.html';
    }

    document.getElementById('user-name').textContent = user.name;
    document.getElementById('user-greeting').textContent = `Welcome back, ${user.name}`;

    // Load user's memberships
    await loadMyMemberships();

    // Load available clubs
    await loadAvailableClubs();

    // Create club form
    document.getElementById('create-club-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('club-name').value;
        const description = document.getElementById('club-desc').value;
        const category = document.getElementById('club-category').value;

        const res = await fetch('/api/clubs', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ name, description, category })
        });
        const data = await res.json();

        if (res.ok) {
            alert('Club created successfully!');
            loadAvailableClubs();
            loadMyMemberships();
            document.getElementById('club-name').value = '';
            document.getElementById('club-desc').value = '';
        } else {
            alert(data.error || 'Failed to create club');
        }
    });

    // Logout
    document.getElementById('logout-btn').addEventListener('click', () => {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = 'index.html';
    });
});

async function loadMyMemberships() {
    const res = await fetch('/api/memberships/my', {
        headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
    });
    const memberships = await res.json();

    const container = document.getElementById('my-memberships');
    if (memberships.length === 0) {
        container.innerHTML = '<p>You are not a member of any clubs yet.</p>';
        return;
    }

    container.innerHTML = memberships.map(m => `
        <div style="margin-bottom: 1rem; padding-bottom: 1rem; border-bottom: 1px solid var(--border);">
            <h4>${m.club_name}</h4>
            <p><strong>Status:</strong> <span class="badge badge-${m.status}">${m.status}</span></p>
            <p>Joined: ${new Date(m.applied_at).toLocaleDateString()}</p>
        </div>
    `).join('');
}

async function loadAvailableClubs() {
    const res = await fetch('/api/clubs');
    const clubs = await res.json();

    const res2 = await fetch('/api/memberships/my', {
        headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
    });
    const myMemberships = await res2.json();
    const myClubIds = new Set(myMemberships.map(m => m.club_id));

    const container = document.getElementById('available-clubs');
    const available = clubs.filter(c => !myClubIds.has(c.id));

    if (available.length === 0) {
        container.innerHTML = '<p>You have already joined all available clubs!</p>';
        return;
    }

    container.innerHTML = available.map(c => `
        <div style="margin-bottom: 1rem; padding-bottom: 1rem; border-bottom: 1px solid var(--border);">
            <h4>${c.name}</h4>
            <p>${c.description || 'No description'}</p>
            <p><strong>Category:</strong> ${c.category}</p>
            <button class="apply-btn" data-club-id="${c.id}">Apply to Join</button>
        </div>
    `).join('');

    // Add event listeners for apply buttons
    document.querySelectorAll('.apply-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const clubId = btn.getAttribute('data-club-id');
            applyToClub(clubId);
        });
    });
}

async function applyToClub(clubId) {
    const res = await fetch('/api/memberships/apply', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({ club_id: clubId })
    });
    const data = await res.json();

    if (res.ok) {
        alert('Application submitted successfully!');
        loadMyMemberships();
        loadAvailableClubs();
    } else {
        alert(data.error || 'Failed to submit application');
    }
}
