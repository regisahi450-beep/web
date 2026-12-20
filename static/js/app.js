const API_BASE = ''; // same-origin: API and frontend are hosted together on Cloudflare

document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('login-email').value;
    const password = document.getElementById('login-password').value;

    try {
        const res = await fetch(API_BASE + '/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password })
        });
        const data = await res.json();

        if (res.ok) {
            localStorage.setItem('token', data.token);
            localStorage.setItem('user', JSON.stringify(data.user));
            window.location.href = '/dashboard.html';
        } else {
            alert(data.error || 'Login failed');
        }
    } catch (err) {
        alert('Cannot connect to server. Make sure the backend is running.');
    }
});

document.getElementById('register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('reg-name').value;
    const email = document.getElementById('reg-email').value;
    const password = document.getElementById('reg-password').value;
    const role = document.getElementById('reg-role').value;

    try {
        const res = await fetch(API_BASE + '/api/auth/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, email, password, role })
        });
        const data = await res.json();

        if (res.ok) {
            alert('Registration successful! Please sign in.');
            toggleAuthForms();
            document.getElementById('login-email').value = email;
        } else {
            alert(data.error || 'Registration failed');
        }
    } catch (err) {
        alert('Cannot connect to server. Make sure the backend is running.');
    }
});

document.getElementById('show-register').addEventListener('click', (e) => {
    e.preventDefault();
    toggleAuthForms();
});

document.getElementById('show-login').addEventListener('click', (e) => {
    e.preventDefault();
    toggleAuthForms();
});

function toggleAuthForms() {
    const title = document.getElementById('auth-title');
    const subtitle = document.getElementById('auth-subtitle');

    if (title.textContent === 'Welcome Back') {
        title.textContent = 'Create Account';
        subtitle.textContent = 'Join the university club system';
    } else {
        title.textContent = 'Welcome Back';
        subtitle.textContent = 'Sign in to your university club account';
    }

    document.getElementById('login-form').classList.toggle('hidden');
    document.getElementById('register-form').classList.toggle('hidden');
}
