'use strict';

const canManageStudents = role => ['superadmin', 'admin', 'exam_manager'].includes(role);

async function authenticate() {
  const login = document.getElementById('login');
  const form = document.getElementById('login-form');
  const message = document.getElementById('login-message');
  const post = (route, body) => fetch('/api/auth/' + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  try {
    const response = await fetch('/api/auth/me');
    if (response.ok) {
      document.getElementById('sidebar').hidden = false;
      document.getElementById('workspace').hidden = false;
      const logout = document.createElement('button');
      logout.textContent = 'Se déconnecter';
      logout.onclick = async () => {
        const result = await post('logout', {});
        if (result.ok || result.status === 401) location.reload();
      };
      const revoke = document.createElement('button');
      revoke.textContent = 'Fermer toutes mes sessions';
      revoke.onclick = async () => {
        if (!confirm('Fermer toutes les sessions de ton compte ?')) return;
        revoke.disabled = true;
        try {
          const result = await post('revoke-sessions', {});
          if (result.ok || result.status === 401) location.reload();
          else alert('Impossible de fermer les sessions.');
        } catch {
          alert('Service de connexion indisponible.');
        } finally {
          revoke.disabled = false;
        }
      };
      document.querySelector('#sidebar nav').append(logout, revoke);
      const account = await response.json();
      document.getElementById('workspace').dataset.role = account.role;
      const sources = [];
      if (account.role === 'superadmin') sources.push('/accounts-ui.js');
      if (['superadmin', 'admin', 'auditor'].includes(account.role)) sources.push('/audit-ui.js');
      if (canManageStudents(account.role)) sources.push('/students-ui.js', '/subjects-ui.js');
      if (['superadmin', 'admin', 'proctor'].includes(account.role)) sources.push('/vision-ui.js', '/live-vision-ui.js');
      sources.push('/exams-ui.js', '/dashboard-ui.js', '/app.js', '/ml-ui.js');
      for (const source of sources) {
        await new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = source;
          script.onload = resolve;
          script.onerror = reject;
          document.body.append(script);
        });
        if (source === '/accounts-ui.js') accountAdmin.configure(account);
        if (source === '/audit-ui.js') auditPanel.configure();
        if (source === '/subjects-ui.js') subjectPanel.configure();
        if (source === '/students-ui.js') studentPanel.configure();
        if (source === '/exams-ui.js') examPanel.configure();
        if (source === '/dashboard-ui.js') dashboardPanel.configure();
        if (source === '/vision-ui.js') visionPanel.configure();
        if (source === '/live-vision-ui.js') liveVisionPanel.configure();
      }
      return;
    }
    if (response.status !== 401) message.textContent = 'Service de connexion indisponible.';
  } catch {
    message.textContent = 'Service de connexion indisponible.';
  }
  login.hidden = false;
  const invitation = document.getElementById('invitation-form');
  const invitationDetails = document.getElementById('accept-invitation');
  const invitationMessage = document.getElementById('invitation-message');
  invitation.onsubmit = async event => {
    event.preventDefault();
    const button = invitation.querySelector('button');
    button.disabled = true;
    invitationMessage.textContent = '';
    try {
      const response = await post('invitations/accept', Object.fromEntries(new FormData(invitation)));
      const account = await response.json();
      if (!response.ok) {
        invitationMessage.textContent = account.error;
        return;
      }
      invitation.reset();
      invitationDetails.open = false;
      message.textContent = 'Compte activé. Connectez-vous avec le mot de passe que vous venez de choisir.';
      form.elements.username.value = account.username;
      form.elements.password.focus();
    } catch {
      invitationMessage.textContent = 'Service de connexion indisponible.';
    } finally {
      invitation.elements.password.value = '';
      button.disabled = false;
    }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const response = await post('login', Object.fromEntries(new FormData(form)));
      if (response.ok) location.reload();
      else message.textContent = (await response.json()).error;
    } catch {
      message.textContent = 'Service de connexion indisponible.';
    } finally {
      form.elements.password.value = '';
      form.elements.otp.value = '';
      button.disabled = false;
    }
  };
}

authenticate();
