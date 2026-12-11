const assert = require('node:assert/strict');

module.exports = async function testSubjects(page, base) {
  const menu = name => page.getByRole('button', { name, exact: true });
  const active = page.getByRole('row', { name: /Mathématiques navigateur/ });
  await menu('Catalogue des matières').click();
  await page.getByLabel('Nom de la matière').fill('Mathématiques navigateur');
  await menu('Ajouter la matière').click();
  await active.waitFor();

  await menu('Salles & réservations').click();
  const booking = page.locator('#sessionForm');
  await booking.getByLabel('Catalogue pour cet examen').selectOption({ label: 'Mathématiques navigateur' });
  await booking.getByLabel('Début').fill('2035-01-05T10:00');
  await booking.getByLabel('Fin').fill('2035-01-05T11:00');
  await menu('Réserver le créneau').click();
  await active.waitFor();

  await menu('Catalogue des matières').click();
  await active.getByRole('button', { name: 'Renommer' }).click();
  await page.getByLabel('Nouveau nom').fill('Calcul navigateur');
  await menu('Enregistrer le nom').click();
  const renamed = page.getByRole('row', { name: /Calcul navigateur/ });
  await renamed.waitFor();
  page.once('dialog', dialog => dialog.accept());
  await renamed.getByRole('button', { name: 'Archiver' }).click();
  await renamed.getByRole('cell', { name: 'Archivée' }).waitFor();
  const state = await (await page.request.get(base + '/api/state')).json();
  assert.ok(state.sessions.find(exam => exam.subject === 'Mathématiques navigateur')?.subject_id);
  console.log('PASS Chrome : catalogue, réservation, renommage et archivage historique.');
};
