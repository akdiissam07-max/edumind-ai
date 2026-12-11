const assert = require('node:assert/strict');

module.exports = async function testAudit(page, base) {
  const link = page.getByRole('button', { name: 'Journal d’audit' });
  await link.waitFor({ timeout: 5000 });
  await link.click();
  await page.getByRole('heading', { name: 'Journal d’audit' }).waitFor();
  await page.getByText('Aucune opération dans le journal actif.').waitFor();

  const api = page.context().request;
  for (let index = 0; index < 31; index++) {
    const created = await api.post(base + '/api/rooms', {
      headers: { Origin: base },
      data: { name: 'Salle audit ' + index, capacity: 20 },
    });
    assert.equal(created.status(), 200);
  }
  const refresh = page.getByRole('button', { name: 'Actualiser' });
  await refresh.click();
  const newest = page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'N° 31', exact: true }) });
  await newest.getByText('Création de salle', { exact: true }).waitFor();
  await newest.getByText('Compte n° 1 · Super administrateur', { exact: true }).waitFor();
  assert.match(await newest.locator('time').getAttribute('datetime'), /Z$/);
  assert.equal(await page.locator('tbody tr').count(), 30);
  const lateEntry = await api.post(base + '/api/rooms', {
    headers: { Origin: base }, data: { name: 'Salle audit ajoutée ensuite', capacity: 20 },
  });
  assert.equal(lateEntry.status(), 200);
  await page.getByRole('button', { name: 'Entrées plus anciennes' }).click();
  const oldest = page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'N° 1', exact: true }) });
  await oldest.getByText('Création de salle', { exact: true }).waitFor();
  assert.equal(await page.locator('tbody tr').count(), 1);
  assert.equal(await page.getByRole('button', { name: 'Entrées plus anciennes' }).isEnabled(), false);

  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === window.innerWidth), true);
  await page.getByRole('button', { name: 'Entrées plus récentes' }).click();
  await page.getByRole('cell', { name: 'N° 32', exact: true }).waitFor();
  await newest.waitFor();
  await page.setViewportSize({ width: 1280, height: 720 });
  const mutate = (route, data) => api.post(base + '/api/' + route, { headers: { Origin: base }, data });
  const state = async () => (await api.get(base + '/api/state')).json();
  assert.equal((await mutate('sessions', {
    room_id: 1, subject: 'Examen fictif audit', start: '2026-12-21T08:00:00Z', end: '2026-12-21T10:00:00Z',
  })).status(), 200);
  const exam = (await state()).sessions.find(session => session.subject === 'Examen fictif audit');
  assert.equal((await mutate('simulate', { session_id: exam.id })).status(), 200);
  const event = (await state()).events.find(item => item.session_id === exam.id);
  assert.equal((await mutate('review', { id: event.id, status: 'Écartée' })).status(), 200);
  await refresh.click();
  const reviewed = page.getByRole('row').filter({ has: page.getByText('Revue d’une alerte', { exact: true }) });
  await reviewed.getByText('Alerte n° ' + event.id, { exact: true }).waitFor();
  await reviewed.getByText('Examen n° ' + exam.id + ' · Écartée', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Salles & réservations' }).click();
  await page.getByRole('heading', { name: 'Inventaire des salles' }).waitFor();
  assert.equal((await mutate('allocate', { session_id: exam.id })).status(), 200);
  await page.reload();
  await page.getByRole('heading', { name: 'Inventaire des salles' }).waitFor();
  await page.getByRole('button', { name: 'Étudiants & places' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Télécharger la liste de présence' }).click(),
  ]);
  assert.equal(download.suggestedFilename(), 'presence-examen-' + exam.id + '.csv');
  assert.equal(await download.failure(), null);
  console.log('PASS Chrome : téléchargement de la liste de présence CSV.');

  console.log('PASS Chrome : journal vide, attribution, décision de revue, pagination stable malgré une nouvelle opération et écran étroit.');
};
