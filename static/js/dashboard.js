const API_BASE = ''; // same-origin: API and frontend are hosted together on Cloudflare

function authHeaders() {
    return { 'Authorization': `Bearer ${localStorage.getItem('token')}` };
}

document.addEventListener('DOMContentLoaded', async () => {
    const token = localStorage.getItem('token');
    const user = JSON.parse(localStorage.getItem('user'));

    if (!token) {
        window.location.href = '/';
        return;
    }

    document.getElementById('user-name').textContent = user.name;
    document.getElementById('user-greeting').textContent = `Welcome, ${user.name}`;

    // Admin-only UI
    if (user.role === 'admin') {
        document.getElementById('pending-card').classList.remove('hidden');
        await loadPendingApplications();
    }

    await loadMyMemberships();
    await loadAvailableClubs();

    // Create club form
    document.getElementById('create-club-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('club-name').value;
        const description = document.getElementById('club-desc').value;
        const category = document.getElementById('club-category').value;

        try {
            const res = await fetch(API_BASE + '/api/clubs', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...authHeaders() },
                body: JSON.stringify({ name, description, category })
            });
            const data = await res.json();

            if (res.ok) {
                alert('Club created successfully!');
                document.getElementById('club-name').value = '';
                document.getElementById('club-desc').value = '';
                loadAvailableClubs();
            } else {
                alert(data.error || 'Failed to create club');
            }
        } catch (err) {
            alert('Network error while creating club');
        }
    });

    // Logout
    document.getElementById('logout-btn').addEventListener('click', () => {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = '/';
    });
});

async function loadMyMemberships() {
    const container = document.getElementById('my-memberships');
    try {
        const res = await fetch(API_BASE + '/api/memberships/my', { headers: authHeaders() });
        const memberships = await res.json();

        if (res.status === 401) {
            window.location.href = '/';
            return;
        }

        if (memberships.length === 0) {
            container.innerHTML = '<p class="empty-state">You are not a member of any clubs yet.</p>';
            return;
        }

        container.innerHTML = memberships.map(m => `
            <div class="item-card">
                <div class="item-info">
                    <h4>${m.club_name}</h4>
                    <p>Applied: ${new Date(m.applied_at).toLocaleDateString()}</p>
                </div>
                <span class="badge badge-${m.status}">${m.status}</span>
            </div>
        `).join('');
    } catch (err) {
        container.innerHTML = '<p class="empty-state">Could not load memberships.</p>';
    }
}

async function loadAvailableClubs() {
    const container = document.getElementById('available-clubs');
    try {
        const [clubsRes, membersRes] = await Promise.all([
            fetch(API_BASE + '/api/clubs'),
            fetch(API_BASE + '/api/memberships/my', { headers: authHeaders() })
        ]);
        const clubs = await clubsRes.json();
        const myMemberships = await membersRes.json();
        const myClubIds = new Set(myMemberships.map(m => m.club_id));

        const available = clubs.filter(c => !myClubIds.has(c.id));

        if (available.length === 0) {
            container.innerHTML = '<p class="empty-state">You have already joined all available clubs!</p>';
            return;
        }

        container.innerHTML = available.map(c => `
            <div class="item-card">
                <div class="item-info">
                    <h4>${c.name}</h4>
                    <p>${c.description || 'No description'}</p>
                    <span class="category-tag">${c.category}</span>
                </div>
                <button class="apply-btn" data-club-id="${c.id}">Apply to Join</button>
            </div>
        `).join('');

        document.querySelectorAll('.apply-btn').forEach(btn => {
            btn.addEventListener('click', () => applyToClub(btn.getAttribute('data-club-id')));
        });
    } catch (err) {
        container.innerHTML = '<p class="empty-state">Could not load clubs.</p>';
    }
}

async function applyToClub(clubId) {
    try {
        const res = await fetch(API_BASE + '/api/memberships/apply', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders() },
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
    } catch (err) {
        alert('Network error while applying');
    }
}

async function loadPendingApplications() {
    const container = document.getElementById('pending-applications');
    try {
        const res = await fetch(API_BASE + '/api/memberships/pending', { headers: authHeaders() });
        const pending = await res.json();

        if (res.status === 403) {
            document.getElementById('pending-card').classList.add('hidden');
            return;
        }

        if (pending.length === 0) {
            container.innerHTML = '<p class="empty-state">No pending applications.</p>';
            return;
        }

        container.innerHTML = pending.map(m => `
            <div class="item-card">
                <div class="item-info">
                    <h4>${m.user_name} → ${m.club_name}</h4>
                    <p>${m.user_email} · ${new Date(m.applied_at).toLocaleDateString()}</p>
                </div>
                <div style="display:flex; gap:0.5rem;">
                    <button class="approve-btn" data-id="${m.id}" style="width:auto; padding:0.5rem 1rem; background:var(--success); font-size:0.875rem; margin-top:0;">Approve</button>
                    <button class="reject-btn" data-id="${m.id}" style="width:auto; padding:0.5rem 1rem; background:var(--danger); font-size:0.875rem; margin-top:0;">Reject</button>
                </div>
            </div>
        `).join('');

        container.querySelectorAll('.approve-btn').forEach(b =>
            b.addEventListener('click', () => updateStatus(b.getAttribute('data-id'), 'approved')));
        container.querySelectorAll('.reject-btn').forEach(b =>
            b.addEventListener('click', () => updateStatus(b.getAttribute('data-id'), 'rejected')));
    } catch (err) {
        container.innerHTML = '<p class="empty-state">Could not load applications.</p>';
    }
}

async function updateStatus(membershipId, status) {
    try {
        const res = await fetch(`${API_BASE}/api/memberships/${membershipId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...authHeaders() },
            body: JSON.stringify({ status })
        });
        const data = await res.json();
        if (res.ok) {
            loadPendingApplications();
        } else {
            alert(data.error || 'Failed to update status');
        }
    } catch (err) {
        alert('Network error while updating status');
    }
}
