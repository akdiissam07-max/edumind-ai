const assert = require('node:assert/strict');

module.exports = async function testExams(page, base) {
  const state = (await (await page.request.get(base + '/api/state')).json());
  const exam = state.sessions.find(entry => entry.subject === 'Examen navigateur inscriptions');
  const student = state.students.find(entry => entry.first_name === 'TESTCSV');
  const post = (route, data) => page.request.post(base + '/api/' + route, { headers: { Origin: base }, data });
  assert.equal((await post('exams/registrations', {
    session_id: exam.id, mode: 'selected', student_ids: [student.id],
  })).status(), 200);
  const proctor = await post('auth/accounts', {
    username: 'calendar-browser-proctor', password: 'temporary browser proctor passphrase', role: 'proctor',
  });
  assert.equal(proctor.status(), 201);

  await page.getByRole('button', { name: 'Calendrier des examens' }).click();
  const date = page.getByLabel('Date repère');
  await date.fill('2026-12-22');
  const period = page.getByLabel('Période', { exact: true });
  let row = page.getByRole('row', { name: /Examen navigateur inscriptions/ });
  for (const view of ['day', 'month', 'week']) {
    await period.selectOption(view);
    await row.waitFor();
  }
  await row.getByRole('button', { name: 'Ouvrir' }).click();
  const editor = page.locator('[data-exam-edit]');
  await editor.getByLabel('Matière').fill('Examen modifié dans le calendrier');
  await editor.getByRole('button', { name: 'Enregistrer l’examen' }).click();
  await page.getByText('Examen modifié.', { exact: true }).waitFor();
  row = page.getByRole('row', { name: /Examen modifié dans le calendrier/ });
  await row.waitFor();

  await page.getByRole('button', { name: 'Étudiants & places' }).click();
  await page.getByLabel('Session surveillée').selectOption(String(exam.id));
  await page.getByRole('button', { name: 'Attribuer la place 3', exact: true }).click();
  const seat = page.locator('[data-seat]');
  await seat.getByLabel('Étudiant inscrit').selectOption(String(student.id));
  assert.equal(await seat.getByLabel('Numéro de place').inputValue(), '3');
  await seat.getByRole('button', { name: 'Attribuer cette place' }).click();
  await page.getByText('Place attribuée.', { exact: true }).waitFor();

  const supervisors = page.locator('[data-supervisor]');
  await supervisors.getByLabel('Compte surveillant').selectOption({ label: 'calendar-browser-proctor' });
  await supervisors.getByRole('button', { name: 'Affecter le surveillant' }).click();
  await page.getByText('Surveillant affecté.', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Démarrer', exact: true }).click();
  await row.getByRole('cell', { name: 'En cours', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Terminer', exact: true }).click();
  await row.getByRole('cell', { name: 'Terminé', exact: true }).waitFor();
  await seat.waitFor({ state: 'hidden' });
  console.log('PASS Chrome : calendrier jour/semaine/mois, modification, place interactive, surveillant et états.');
};
