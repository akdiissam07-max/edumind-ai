const assert = require('node:assert/strict');

module.exports = async function testStudents(page, base) {
  await page.getByRole('button', { name: 'Salles & réservations' }).click();
  const booking = page.locator('#sessionForm');
  await booking.getByLabel('Salle').selectOption('1');
  await booking.getByLabel('Matière').fill('Examen navigateur inscriptions');
  await booking.getByLabel('Début').fill('2026-12-22T08:00');
  await booking.getByLabel('Fin').fill('2026-12-22T10:00');
  const [booked] = await Promise.all([
    page.waitForResponse(response => response.url() === base + '/api/sessions'),
    booking.getByRole('button', { name: 'Réserver le créneau' }).click(),
  ]);
  assert.equal(booked.status(), 200);
  const examRow = page.getByRole('row', { name: /Examen navigateur inscriptions/ });
  await examRow.waitFor();
  const state = await (await page.request.get(base + '/api/state')).json();
  const exam = state.sessions.find(session => session.subject === 'Examen navigateur inscriptions');
  await page.getByRole('button', { name: 'Étudiants et inscriptions', exact: true }).click();
  await page.getByRole('heading', { name: 'Étudiants et inscriptions' }).waitFor();
  const importForm = page.locator('[data-import]');
  const csvInput = importForm.getByLabel('Fichier CSV');
  const upload = content => csvInput.setInputFiles({
    name: 'étudiants.csv', mimeType: 'text/csv', buffer: Buffer.from(content, 'utf-8'),
  });
  const importButton = importForm.getByRole('button', { name: 'Importer le CSV' });
  await upload('Nom;Prénom\nDouble;TESTCSV\n;Entrée invalide');
  await importButton.click();
  await importForm.getByText(/1 à 80 caractères/).waitFor();
  assert.equal(await page.getByRole('row', { name: /TESTCSV/ }).count(), 0);
  const validCsv = '\ufeffPrénom;Nom\r\nTESTCSV;Import fictif\r\nÉlodie;"Test; ""Import"""\r\n';
  await upload(validCsv);
  await importButton.click();
  await importForm.getByText('2 étudiant(s) importé(s).', { exact: true }).waitFor();
  await page.getByRole('row', { name: /TESTCSV/ }).waitFor();
  await page.getByRole('row', { name: /Élodie/ }).waitFor();
  await upload(validCsv);
  await importButton.click();
  await importForm.getByText('Cette liste a déjà été importée.').waitFor();
  assert.equal(await page.getByRole('row', { name: /TESTCSV/ }).count(), 1);
  console.log('PASS Chrome : rejet atomique, import CSV et refus du double import.');
  const studentForm = page.locator('[data-student]');
  await studentForm.getByLabel('Prénom', { exact: true }).fill('Lina');
  await studentForm.getByLabel('Nom', { exact: true }).fill('Inscription fictive');
  await studentForm.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await page.getByText('Étudiant ajouté.', { exact: true }).waitFor();
  const student = page.getByRole('row', { name: /Inscription fictive/ });
  await student.getByRole('button', { name: 'Modifier', exact: true }).click();
  await studentForm.getByLabel('Nom', { exact: true }).fill('Inscription corrigée');
  await studentForm.getByRole('button', { name: 'Enregistrer la modification' }).click();
  await page.getByText('Étudiant modifié.', { exact: true }).waitFor();

  const list = page.locator('[data-registration]');
  await list.getByLabel('Examen', { exact: true }).selectOption(String(exam.id));
  const checkbox = list.getByRole('checkbox', { name: /^Lina Inscription corrigée · n° / });
  await checkbox.waitFor();
  assert.equal(await list.getByLabel('Mode d’inscription').inputValue(), 'selected');
  assert.equal(await checkbox.isChecked(), false);
  await checkbox.check();
  await list.getByRole('button', { name: 'Enregistrer les inscriptions' }).click();
  await page.getByText('Inscriptions enregistrées.', { exact: true }).waitFor();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('row', { name: /Inscription corrigée/ }).getByRole('button', { name: 'Supprimer' }).click();
  await page.getByText('Cet étudiant est inscrit à un examen ou possède une place attribuée.').waitFor();

  await page.getByRole('button', { name: 'Étudiants & places' }).click();
  await page.getByLabel('Session surveillée').selectOption(String(exam.id));
  await page.getByRole('button', { name: 'Affecter les places' }).click();
  await page.getByText('Lina Inscription corrigée', { exact: false }).waitFor();
  assert.equal(await page.locator('.seat:not(.empty)').count(), 1);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Télécharger la liste de présence' }).click(),
  ]);
  assert.equal(download.suggestedFilename(), 'presence-examen-' + exam.id + '.csv');
  assert.equal(await download.failure(), null);
  await page.getByRole('button', { name: 'Étudiants et inscriptions', exact: true }).click();
  await checkbox.uncheck();
  await list.getByRole('button', { name: 'Enregistrer les inscriptions' }).click();
  await page.getByText('Inscriptions enregistrées.', { exact: true }).waitFor();
  assert.equal(await page.getByRole('row', { name: /Inscription corrigée/ }).count(), 1);
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('row', { name: /Inscription corrigée/ }).getByRole('button', { name: 'Supprimer' }).click();
  await page.getByText('Étudiant supprimé.', { exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === window.innerWidth), true);
  await page.setViewportSize({ width: 1280, height: 720 });
  console.log('PASS Chrome : création d’examen, fiche étudiante, inscription, affectation et CSV, désinscription et suppression.');
};
