document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('login-email').value;
    const password = document.getElementById('login-password').value;

    const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
    });
    const data = await res.json();

    if (res.ok) {
        localStorage.setItem('token', data.token);
        localStorage.setItem('user', JSON.stringify(data.user));
        showDashboard();
    } else {
        alert(data.error || 'Login failed');
    }
});

document.getElementById('register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('reg-name').value;
    const email = document.getElementById('reg-email').value;
    const password = document.getElementById('reg-password').value;
    const role = document.getElementById('reg-role').value;

    const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password, role })
    });
    const data = await res.json();

    if (res.ok) {
        alert('Registration successful! Please login.');
        toggleAuthForms();
    } else {
        alert(data.error || 'Registration failed');
    }
});

function toggleAuthForms() {
    const loginBox = document.getElementById('auth-box');
    loginBox.classList.toggle('register-mode');

    const title = document.getElementById('auth-title');
    title.textContent = title.textContent === 'Login' ? 'Register' : 'Login';

    const btn = loginBox.querySelector('button');
    btn.textContent = btn.textContent === 'Login' ? 'Register' : 'Login';

    const forms = loginBox.querySelectorAll('form');
    forms.forEach(f => f.classList.toggle('hidden'));
}
