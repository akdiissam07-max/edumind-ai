const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');

module.exports = async function testAccounts(page, browser, base, data) {
  const adminLink = page.getByRole('button', { name: 'Administration des comptes' });
  await adminLink.waitFor({ timeout: 5000 });
  await adminLink.click();
  await page.getByRole('heading', { name: 'Administration des comptes' }).waitFor();
  const current = page.getByRole('row', { name: /browser-fixture/ });
  await current.getByText('Inscrit', { exact: true }).waitFor();
  const editor = page.getByRole('dialog');
  const account = 'browser-surveillant';
  const password = 'temporary test account password only';
  const row = page.getByRole('row', { name: new RegExp(account) });
  const responseFor = (route, method) => page.waitForResponse(
    response => new URL(response.url()).pathname === '/api/auth/' + route && response.request().method() === method);
  const [list] = await Promise.all([
    responseFor('accounts', 'GET'),
    adminLink.click(),
  ]);
  assert.deepEqual(Object.keys((await list.json()).accounts[0]).sort(),
    ['enabled', 'id', 'mfa_enrolled', 'role', 'username']);
  await page.getByText('Inviter un collaborateur', { exact: true }).click();
  await page.getByLabel('Identifiant du collaborateur').fill('invite-navigateur');
  await page.getByLabel('Rôle du collaborateur').selectOption('proctor');
  await page.getByRole('button', { name: 'Générer l’invitation' }).click();
  await page.getByText('Transmettez le code en privé à invite-navigateur.').waitFor();
  const code = await page.getByLabel('Code privé, valable 24 heures').inputValue();
  assert.match(code, /^[A-Za-z0-9_-]{32}$/);
  const inviteContext = await browser.newContext();
  try {
    const memberPage = await inviteContext.newPage();
    await memberPage.goto(base);
    await memberPage.getByText('Activer un compte invité', { exact: true }).click();
    await memberPage.getByLabel('Code d’invitation').fill(code);
    await memberPage.getByLabel('Choisir mon mot de passe').fill(password);
    await memberPage.getByRole('button', { name: 'Activer mon compte' }).click();
    await memberPage.getByText('Compte activé.', { exact: false }).waitFor();
    assert.equal(await memberPage.getByLabel('Compte', { exact: true }).inputValue(), 'invite-navigateur');
    await memberPage.getByLabel('Mot de passe', { exact: true }).fill(password);
    await memberPage.getByRole('button', { name: 'Se connecter' }).click();
    await memberPage.getByRole('button', { name: 'Se déconnecter', exact: true }).waitFor();
    const post = (route, data) => inviteContext.request.post(base + '/api/auth/' + route, {
      headers: { Origin: base }, data,
    });
    assert.equal((await post('invitations/accept', { code, password })).status(), 400);
    assert.equal((await post('invitations', { username: 'unauthorized', role: 'proctor' })).status(), 403);
    const member = await (await inviteContext.request.get(base + '/api/auth/me')).json();
    assert.equal(member.role, 'proctor');
    assert.equal((await (await inviteContext.request.get(base + '/api/state')).json()).sessions.length, 0);
  } finally {
    await inviteContext.close();
  }
  await page.getByRole('button', { name: 'Créer un compte' }).click();
  await editor.getByLabel('Identifiant').fill('nom invalide');
  assert.equal(await editor.getByLabel('Identifiant').evaluate(input => input.validity.patternMismatch), true);
  await editor.getByLabel('Mot de passe initial').fill(password);
  await editor.getByRole('button', { name: 'Annuler' }).click();
  await page.getByRole('button', { name: 'Créer un compte' }).click();
  assert.equal(await editor.getByLabel('Mot de passe initial').inputValue(), '');
  await editor.getByLabel('Identifiant').fill(account);
  await editor.getByLabel('Rôle').selectOption('proctor');
  await editor.getByLabel('Mot de passe initial').fill(password);
  const [created] = await Promise.all([
    responseFor('accounts', 'POST'),
    editor.getByRole('button', { name: 'Enregistrer' }).click(),
  ]);
  assert.equal(created.status(), 201);
  await row.getByText('Surveillant', { exact: true }).waitFor();
  const id = (await created.json()).id;
  const other = await browser.newContext();
  try {
    const proctor = await other.newPage();
    await proctor.goto(base);
    const signIn = async () => {
      await proctor.getByLabel('Compte', { exact: true }).fill(account);
      await proctor.getByLabel('Mot de passe', { exact: true }).fill(password);
      const result = proctor.waitForResponse(response => response.url() === base + '/api/auth/login');
      await proctor.getByRole('button', { name: 'Se connecter' }).click();
      return (await result).status();
    };
    assert.equal(await signIn(), 200);
    await proctor.getByRole('button', { name: 'Se déconnecter' }).waitFor();
    assert.equal(await proctor.getByRole('button', { name: 'Administration des comptes' }).count(), 0);
    assert.equal((await other.request.get(base + '/api/auth/accounts')).status(), 403);
    assert.equal(await proctor.getByRole('button', { name: 'Journal d’audit' }).count(), 0);
    assert.equal(await proctor.getByRole('button', { name: 'Étudiants et inscriptions' }).count(), 0);
    assert.equal((await other.request.get(base + '/api/audit')).status(), 403);
    await proctor.getByRole('button', { name: 'Tableau de bord', exact: true }).click();
    await proctor.getByText('Données de vos examens affectés.').waitFor();
    assert.equal(await proctor.getByText('Étudiants actifs', { exact: true }).count(), 0);
    await row.getByRole('button', { name: 'Révoquer les sessions' }).click();
    await editor.getByRole('button', { name: 'Révoquer les sessions' }).click();
    await page.getByText('Sessions révoquées.', { exact: true }).waitFor();
    assert.equal((await other.request.get(base + '/api/auth/me')).status(), 401);
    await proctor.reload();
    assert.equal(await signIn(), 200);

    await row.getByRole('button', { name: 'Modifier' }).click();
    await editor.getByLabel('Rôle').selectOption('auditor');
    await editor.getByLabel('Compte actif').uncheck();
    await editor.getByRole('button', { name: 'Enregistrer' }).click();
    await row.getByText('Désactivé', { exact: true }).waitFor();
    await row.getByText('Auditeur', { exact: true }).waitFor();
    assert.equal((await other.request.get(base + '/api/auth/me')).status(), 401);
    await proctor.reload();
    assert.equal(await signIn(), 401);
    await row.getByRole('button', { name: 'Modifier' }).click();
    await editor.getByLabel('Compte actif').check();
    await editor.getByRole('button', { name: 'Enregistrer' }).click();
    await row.getByText('Actif', { exact: true }).waitFor();
    assert.equal(await signIn(), 200);
    assert.equal((await other.request.get(base + '/api/auth/me').then(result => result.json())).role, 'auditor');
    await proctor.getByRole('button', { name: 'Journal d’audit' }).click();
    await proctor.getByText('Création de salle', { exact: true }).first().waitFor();
    assert.equal(await proctor.getByRole('button', { name: 'Administration des comptes' }).count(), 0);
  } finally {
    await other.close();
  }

  await current.getByRole('button', { name: 'Modifier' }).click();
  await editor.getByLabel('Compte actif').uncheck();
  const [locked] = await Promise.all([
    responseFor('accounts/update', 'POST'),
    editor.getByRole('button', { name: 'Enregistrer' }).click(),
  ]);
  assert.equal(locked.status(), 409);
  await editor.getByText(/Le dernier super administrateur actif/).waitFor();
  await page.keyboard.press('Escape');
  await current.getByText('Actif', { exact: true }).waitFor();

  const db = new DatabaseSync(path.join(data, 'examwatch.sqlite'));
  try {
    db.prepare(
      "WITH RECURSIVE n(v) AS (VALUES(1) UNION ALL SELECT v+1 FROM n WHERE v<100) " +
      "INSERT INTO auth_accounts(username, role, salt, password_hash) " +
      "SELECT printf('pagination-%03d', n.v), 'auditor', a.salt, a.password_hash " +
      "FROM n CROSS JOIN auth_accounts a WHERE a.id=?"
    ).run(id);
  } finally {
    db.close();
  }
  await adminLink.click();
  await page.getByRole('button', { name: 'Page suivante' }).click();
  await page.getByRole('row', { name: /pagination-100/ }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  const fits = await page.evaluate(() => document.documentElement.scrollWidth === window.innerWidth);
  assert.equal(fits, true, 'la table doit défiler sans élargir la page sur mobile');
  await page.getByRole('button', { name: 'Page précédente' }).click();
  await row.getByText('Auditeur', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Salles & réservations' }).click();
  await page.getByRole('heading', { name: 'Inventaire des salles' }).waitFor();
  console.log('PASS Chrome : création, accès limité, révocation, désactivation, réactivation, dernier super administrateur et pagination sur écran étroit.');
};
