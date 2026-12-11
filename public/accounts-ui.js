'use strict';

const accountAdmin = (() => {
  const roles = {
    superadmin: 'Super administrateur',
    admin: 'Administrateur',
    exam_manager: 'Gestionnaire des examens',
    proctor: 'Surveillant',
    auditor: 'Auditeur',
  };
  let actor;

  function configure(account) {
    actor = account;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.page = 'accounts';
    button.textContent = 'Administration des comptes';
    document.querySelector('#sidebar nav').append(button);
  }

  async function request(route, body) {
    const response = await fetch('/api/auth/' + route, body ? {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    } : {});
    if (response.status === 401) location.reload();
    const data = await response.json();
    if (!response.ok) throw Error(data.error || 'Impossible de terminer cette opération.');
    return data;
  }

  function open() {
    const app = document.querySelector('#app');
    app.innerHTML = '';
    const panel = document.createElement('section');
    panel.className = 'account-admin';
    panel.innerHTML = `
      <div class="account-toolbar">
        <h1>Administration des comptes</h1>
        <button type="button" data-create disabled>Créer un compte</button>
      </div>
      <details class="card" data-invite-panel>
        <summary>Inviter un collaborateur</summary>
        <form data-invite-form>
          <label>Identifiant du collaborateur
            <input name="username" required pattern="[a-z][a-z0-9_.&#92;-]{2,39}" maxlength="40" autocomplete="off">
          </label>
          <label>Rôle du collaborateur
            <select name="role">
              <option value="proctor">Surveillant</option>
              <option value="exam_manager">Gestionnaire des examens</option>
              <option value="auditor">Auditeur</option>
            </select>
          </label>
          <button type="submit">Générer l’invitation</button>
        </form>
        <label data-invite-result hidden>Code privé, valable 24 heures
          <input data-invite-code readonly autocomplete="off">
        </label>
        <p role="status" data-invite-status></p>
      </details>
      <p role="status" data-feedback></p>
      <div class="card account-table" tabindex="0" role="region" aria-label="Liste des comptes">
        <table>
          <thead><tr>
            <th scope="col">Identifiant</th><th scope="col">Rôle</th><th scope="col">État</th>
            <th scope="col">MFA</th><th scope="col">Actions</th>
          </tr></thead>
          <tbody></tbody>
        </table>
      </div>
      <div class="account-pagination">
        <button type="button" class="account-secondary" data-previous disabled>Page précédente</button>
        <span data-page-number>Page 1</span>
        <button type="button" class="account-secondary" data-next disabled>Page suivante</button>
      </div>
      <dialog aria-labelledby="account-editor-title">
        <form>
          <h2 id="account-editor-title"></h2>
          <div data-details>
            <label data-identity>Identifiant
              <input name="username" autocomplete="off" pattern="[a-z][a-z0-9_.&#92;-]{2,39}" maxlength="40">
            </label>
            <label>Rôle<select name="role"></select></label>
            <label data-initial>Mot de passe initial
              <input name="password" type="password" autocomplete="new-password" minlength="14" maxlength="256">
            </label>
            <label class="account-check" data-enabled><input name="enabled" type="checkbox">Compte actif</label>
          </div>
          <p data-hint></p>
          <p class="account-error" role="alert"></p>
          <div class="account-dialog-actions">
            <button type="button" class="account-secondary" data-cancel>Annuler</button>
            <button type="submit">Enregistrer</button>
          </div>
        </form>
      </dialog>`;
    app.append(panel);
    const get = selector => panel.querySelector(selector);
    const table = get('tbody');
    const feedback = get('[data-feedback]');
    const create = get('[data-create]');
    const previous = get('[data-previous]');
    const next = get('[data-next]');
    const dialog = get('dialog');
    const form = dialog.querySelector('form');
    const controls = form.elements;
    const submit = form.querySelector('[type="submit"]');
    const cancel = get('[data-cancel]');
    const hint = get('[data-hint]');
    const error = get('[role="alert"]');
    for (const [value, label] of Object.entries(roles)) controls.role.add(new Option(label, value));
    const cursors = [0];
    let nextAfter = null;
    let save, focusBefore;
    const invitation = get('[data-invite-form]');
    invitation.onsubmit = async event => {
      event.preventDefault();
      const button = invitation.querySelector('button');
      const result = get('[data-invite-result]');
      const code = get('[data-invite-code]');
      const status = get('[data-invite-status]');
      button.disabled = true;
      result.hidden = true;
      code.value = '';
      status.textContent = '';
      try {
        const created = await request('invitations', Object.fromEntries(new FormData(invitation)));
        code.value = created.code;
        result.hidden = false;
        code.focus();
        code.select();
        status.textContent = 'Transmettez le code en privé à ' + created.username + '.';
      } catch (failure) {
        status.textContent = failure.message;
      } finally {
        button.disabled = false;
      }
    };

    function renderRow(account) {
      const row = table.insertRow();
      const name = document.createElement('th');
      name.scope = 'row';
      name.textContent = account.username + (account.id === actor.id ? ' (vous)' : '');
      row.append(name);
      for (const value of [roles[account.role], account.enabled ? 'Actif' : 'Désactivé',
        account.mfa_enrolled ? 'Inscrit' : 'Non inscrit']) row.insertCell().textContent = value;
      const cell = row.insertCell();
      cell.className = 'account-row-actions';
      for (const [mode, label] of [['edit', 'Modifier'], ['revoke', 'Révoquer les sessions']]) {
        const action = document.createElement('button');
        action.type = 'button';
        action.className = 'account-secondary';
        action.textContent = label;
        action.onclick = () => edit(mode, account);
        cell.append(action);
      }
    }

    async function load(destination, completion = '') {
      feedback.textContent = 'Chargement des comptes…';
      create.disabled = previous.disabled = next.disabled = true;
      table.inert = true;
      try {
        const result = await request('accounts?after=' + destination.at(-1));
        table.replaceChildren();
        for (const account of result.accounts) renderRow(account);
        cursors.splice(0, cursors.length, ...destination);
        nextAfter = result.next_after;
        get('[data-page-number]').textContent = 'Page ' + cursors.length;
        feedback.textContent = completion || (result.accounts.length ? '' : 'Aucun compte à afficher.');
        create.disabled = false;
        previous.disabled = cursors.length === 1;
        next.disabled = nextAfter === null;
      } catch (failure) {
        table.replaceChildren();
        feedback.textContent = failure.message;
        previous.disabled = cursors.length === 1;
      } finally {
        table.inert = false;
      }
    }

    function edit(mode, account) {
      const isCreate = mode === 'create';
      const revoke = mode === 'revoke';
      form.reset();
      focusBefore = document.activeElement;
      get('#account-editor-title').textContent = isCreate ? 'Créer un compte' :
        (revoke ? 'Révoquer les sessions de ' : 'Modifier le compte ') + account.username;
      get('[data-details]').hidden = revoke;
      get('[data-identity]').hidden = get('[data-initial]').hidden = !isCreate;
      get('[data-enabled]').hidden = isCreate;
      controls.username.required = controls.password.required = isCreate;
      controls.role.value = isCreate ? 'proctor' : account.role;
      controls.enabled.checked = account?.enabled ?? true;
      submit.textContent = revoke ? 'Révoquer les sessions' : 'Enregistrer';
      error.textContent = '';
      function describe() {
        const privileged = ['admin', 'superadmin'].includes(controls.role.value);
        const mfa = privileged && !account?.mfa_enrolled ? ' Un opérateur doit inscrire le MFA avant la connexion.' : '';
        hint.textContent = revoke ? 'Le compte devra se reconnecter sur chaque appareil.' :
          (isCreate ? 'Choisissez un mot de passe initial d’au moins 14 caractères.' :
            'Un changement de rôle ou d’état ferme toutes les sessions du compte.') + mfa;
      }
      describe();
      controls.role.onchange = describe;
      save = async () => {
        if (isCreate) {
          const username = controls.username.value;
          await request('accounts', { username, role: controls.role.value, password: controls.password.value });
          return 'Compte créé (' + username + ').';
        }
        const b = { account_id: account.id };
        if (revoke) {
          await request('revoke-sessions', b);
          if (account.id === actor.id) location.reload();
          return 'Sessions révoquées.';
        }
        if (controls.role.value !== account.role) b.role = controls.role.value;
        if (controls.enabled.checked !== account.enabled) b.enabled = controls.enabled.checked;
        if (!Object.hasOwn(b, 'role') && !Object.hasOwn(b, 'enabled')) return 'Aucune modification.';
        const result = await request('accounts/update', b);
        if (account.id === actor.id && result.changed) location.reload();
        return result.changed ? 'Compte modifié.' : 'Aucune modification.';
      };
      dialog.showModal();
    }

    dialog.oncancel = event => { if (submit.disabled) event.preventDefault(); };
    dialog.onclose = () => {
      form.reset();
      save = null;
      if (focusBefore?.isConnected) focusBefore.focus();
    };
    cancel.onclick = () => dialog.close();
    form.onsubmit = async event => {
      event.preventDefault();
      if (submit.disabled || !save) return;
      error.textContent = '';
      submit.disabled = cancel.disabled = true;
      try {
        const completion = await save();
        dialog.close();
        await load([...cursors], completion);
      } catch (failure) {
        error.textContent = failure.message;
      } finally {
        controls.password.value = '';
        submit.disabled = cancel.disabled = false;
      }
    };
    create.onclick = () => edit('create');
    previous.onclick = () => load(cursors.slice(0, -1));
    next.onclick = () => load([...cursors, nextAfter]);
    load([0]);
  }

  return { configure, open };
})();
