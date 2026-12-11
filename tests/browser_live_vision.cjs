const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');

module.exports = async function testLiveVision(page, base, data) {
  const state = await (await page.request.get(base + '/api/state')).json();
  const exam = state.sessions.find(row => row.status === 'scheduled');
  assert.ok(exam);
  const db = new DatabaseSync(path.join(data, 'examwatch.sqlite'));
  try {
    db.prepare(`
      INSERT INTO cv_observations(session_id,capture_id,batch_id,track_id,label,start,end,samples,confidence,box,recorded_at)
      VALUES(?, 'browser', 'browser', 1, 'phone', 0, 1, 2, .9, '[0.1,0.1,0.3,0.3]', '2030-01-01')
    `).run(exam.id);
  } finally {
    db.close();
  }

  // Exercise browser capture with Chromium's synthetic device; inference is tested separately through HTTP.
  const intercept = base + '/api/cv/**';
  let submitted, cancelled = false;
  await page.route(intercept, async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/api/cv/status') return route.fulfill({ json: { configured: true } });
    if (url.pathname === '/api/cv/jobs') {
      if (request.method() === 'POST') submitted = request.postDataJSON();
      return route.fulfill({ json: { id: 'browser-job', status: 'running' } });
    }
    if (url.pathname === '/api/cv/cancel') {
      cancelled = true;
      return route.fulfill({ json: { status: 'cancelled' } });
    }
    return route.continue();
  });
  try {
    await page.getByRole('button', { name: 'Analyse vidéo locale' }).click();
    await page.getByLabel('Examen', { exact: true }).selectOption(String(exam.id));
    const row = page.getByRole('row', { name: /Téléphone/ });
    await row.getByLabel(/Décision pour observation/).selectOption('Écartée');
    await row.getByLabel(/Commentaire pour observation/).fill('Fixture navigateur autorisée.');
    await row.getByRole('button', { name: 'Enregistrer la revue' }).click();
    await page.getByText('Revue enregistrée.').waitFor();
    await page.getByRole('button', { name: 'Activer la webcam' }).click();
    await page.getByText('Analyse en cours…').waitFor();
    assert.equal(submitted.session_id, exam.id);
    assert.equal(submitted.frames.length, 3);
    assert.match(submitted.frames[0].image, /^data:image\/png;base64,/);
    const cancel = page.waitForResponse(response => response.url() === base + '/api/cv/cancel');
    await page.getByRole('button', { name: 'Arrêter l’analyse' }).click();
    await cancel;
    assert.equal(cancelled, true);
    assert.equal(await page.locator('.live-vision video').evaluate(video => video.srcObject), null);
    await page.getByText('Analyse arrêtée.').waitFor();
    console.log('PASS Chrome : webcam synthétique, lots PNG, annulation et revue persistante.');
  } finally {
    await page.unroute(intercept);
  }
};
