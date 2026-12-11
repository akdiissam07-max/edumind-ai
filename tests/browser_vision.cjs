const assert = require('node:assert/strict');
const path = require('node:path');

module.exports = async function testVision(page) {
  await page.getByRole('button', { name: 'Observations vidéo' }).click();
  const viewer = page.locator('.vision-view');
  const file = viewer.getByLabel('Rapport d’observations JSON');
  const report = content => file.setInputFiles({
    name: 'synthétique.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(content)),
  });
  await report({ source: 'not_supported' });
  await viewer.getByText('Rapport NanoDet invalide ou trop volumineux.').waitFor();
  await report({
    schema_version: 1, source: 'cv_experimental',
    frames: [{ time: 0, boxes: [{ label: 'phone', box: [.2, .2, .5, .5], confidence: .84 }] }],
    observations: [{ label: 'phone', start: 0, end: .2, peak_confidence: .84 }],
  });
  const row = viewer.getByRole('row', { name: /Téléphone visible/ });
  await row.getByRole('cell', { name: '84 %', exact: true }).waitFor();
  await row.getByRole('button', { name: 'Aller au début' }).click();
  await viewer.getByText('Ouvrez la vidéo associée pour rejoindre cette observation.').waitFor();

  // A 64×64 three-frame synthetic VP8 sample generated with OpenCV.
  await viewer.getByLabel('Vidéo locale').setInputFiles(path.join(__dirname, 'fixtures', 'vision-synthetic.webm'));
  await page.waitForFunction(() => {
    const canvas = document.querySelector('.vision-view canvas');
    return canvas.width > 0 && canvas.height > 0 &&
      canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
        .some((value, index) => index % 4 === 3 && value > 0);
  }, undefined, { timeout: 5000 }).catch(async error => {
    const diagnostics = await viewer.evaluate(node => {
      const player = node.querySelector('video');
      const layer = node.querySelector('canvas');
      return { status: node.querySelector('[data-vision-status]').textContent, error: player.error?.message,
        urlScheme: player.currentSrc.split(':')[0], ready: player.readyState, width: player.videoWidth,
        time: player.currentTime, layer: [layer.width, layer.height] };
    });
    throw Error(String(error) + ' ' + JSON.stringify(diagnostics));
  });
  console.log('PASS Chrome : rapport expérimental local, score, vidéo synthétique et affichage de la zone.');
};
