'use strict';

const visionPanel = (() => {
  const labels = new Map([
    ['person', 'Personne'], ['phone', 'Téléphone visible'], ['book', 'Livre'],
    ['laptop', 'Ordinateur portable'], ['backpack', 'Sac à dos'],
  ]);
  const validBox = box => Array.isArray(box) && box.length === 4 && box.every(Number.isFinite) &&
    box[0] >= 0 && box[1] >= 0 && box[2] <= 1 && box[3] <= 1 && box[0] < box[2] && box[1] < box[3];
  const confidenceOk = value => Number.isFinite(value) && value >= 0 && value <= 1;
  const timeOk = time => Number.isFinite(time) && time >= 0 && time <= 120;

  function configure() {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.page = 'vision';
    button.textContent = 'Observations vidéo';
    document.querySelector('#sidebar nav').append(button);
  }

  function open() {
    const app = document.querySelector('#app');
    const panel = document.createElement('section');
    panel.className = 'vision-view';
    panel.innerHTML = `
      <h1>Observations vidéo</h1>
      <div class="card">
        <p>Ouvrez la vidéo locale et son rapport NanoDet. Les observations expérimentales sont à vérifier par un surveillant.</p>
        <label>Vidéo locale<input type="file" accept="video/*" data-video-file></label>
        <label>Rapport d’observations JSON<input type="file" accept="application/json,.json" data-report></label>
        <div class="vision-player"><video controls preload="metadata"></video><canvas aria-hidden="true"></canvas></div>
        <p role="status" data-vision-status></p>
      </div>
      <div class="card student-table" role="region" aria-label="Observations temporelles" tabindex="0">
        <table><thead><tr><th scope="col">Objet</th><th scope="col">Début</th><th scope="col">Fin</th>
          <th scope="col">Score maximal</th><th scope="col">Action</th></tr></thead><tbody></tbody></table>
      </div>`;
    app.replaceChildren(panel);
    const get = selector => panel.querySelector(selector);
    const video = get('video');
    const canvas = get('canvas');
    const output = get('[data-vision-status]');
    const rows = get('tbody');
    let videoUrl, report, reportRequest = 0;

    function draw() {
      if (!canvas.clientWidth || !canvas.clientHeight) return;
      canvas.width = canvas.clientWidth;
      canvas.height = canvas.clientHeight;
      if (!video.videoWidth || !video.videoHeight || !report) return;
      const sample = report.frames.findLast(entry => entry.time <= video.currentTime);
      const tolerance = report.frames.length > 1
        ? Math.max(.2, (report.frames[1].time - report.frames[0].time) * 1.1) : .5;
      if (!sample || video.currentTime - sample.time > tolerance) return;
      const scale = Math.min(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
      const width = video.videoWidth * scale;
      const height = video.videoHeight * scale;
      const x = (canvas.width - width) / 2, y = (canvas.height - height) / 2;
      const context = canvas.getContext('2d');
      context.lineWidth = 2;
      context.font = '14px system-ui';
      for (const entry of sample.boxes) {
        const [left, top, right, bottom] = entry.box;
        const xx = x + left * width, yy = y + top * height;
        context.strokeStyle = '#53efc4';
        context.strokeRect(xx, yy, (right - left) * width, (bottom - top) * height);
        const label = labels.get(entry.label) + ' ' + Math.round(entry.confidence * 100) + ' %';
        const labelTop = Math.max(0, yy - 18);
        context.fillStyle = '#101c2c';
        context.fillRect(xx, labelTop, context.measureText(label).width + 8, 18);
        context.fillStyle = '#ffffff';
        context.fillText(label, xx + 4, labelTop + 14);
      }
    }

    function render(summary) {
      rows.replaceChildren();
      for (const item of summary.observations) {
        const row = rows.insertRow();
        for (const value of [labels.get(item.label), item.start.toFixed(2) + ' s', item.end.toFixed(2) + ' s',
          Math.round(item.peak_confidence * 100) + ' %']) {
          row.insertCell().textContent = value;
        }
        const jump = document.createElement('button');
        jump.type = 'button';
        jump.className = 'account-secondary';
        jump.textContent = 'Aller au début';
        jump.onclick = () => {
          if (!video.videoWidth) {
            output.textContent = 'Ouvrez la vidéo associée pour rejoindre cette observation.';
            return;
          }
          video.currentTime = item.start;
        };
        row.insertCell().append(jump);
      }
      output.textContent = summary.observations.length + ' observation(s) regroupée(s).';
      draw();
    }

    get('[data-video-file]').onchange = event => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      const file = event.target.files[0];
      if (!file) {
        video.removeAttribute('src');
        video.load();
        return;
      }
      videoUrl = URL.createObjectURL(file);
      video.src = videoUrl;
    };
    get('[data-report]').onchange = async event => {
      const request = ++reportRequest;
      const file = event.target.files[0];
      report = undefined;
      rows.replaceChildren();
      draw();
      if (!file) return;
      try {
        if (file.size > 8_388_608) throw Error();
        const data = JSON.parse(await file.text());
        if (request !== reportRequest || !panel.isConnected) return;
        const framesOk = Array.isArray(data.frames) && data.frames.length <= 300 &&
          data.frames.every((frame, i) => timeOk(frame.time) && (i === 0 || data.frames[i - 1].time < frame.time) &&
            Array.isArray(frame.boxes) && frame.boxes.length <= 64 &&
            frame.boxes.every(entry => labels.has(entry.label) && validBox(entry.box) && confidenceOk(entry.confidence)));
        const observationsOk = Array.isArray(data.observations) && data.observations.length <= 19200 &&
          data.observations.every(item => labels.has(item.label) && timeOk(item.start) && timeOk(item.end) &&
            item.start <= item.end && confidenceOk(item.peak_confidence));
        if (data.schema_version !== 1 || data.source !== 'cv_experimental' || !framesOk || !observationsOk) throw Error();
        report = data;
        render(report);
      } catch {
        if (request !== reportRequest) return;
        output.textContent = 'Rapport NanoDet invalide ou trop volumineux.';
      }
    };
    video.addEventListener('loadedmetadata', draw);
    video.addEventListener('timeupdate', draw);
    video.addEventListener('seeked', draw);
    video.addEventListener('error', () => { output.textContent = 'Cette vidéo ne peut pas être lue dans le navigateur.'; });
    const sizing = new ResizeObserver(draw);
    sizing.observe(video);
    const removal = new MutationObserver(() => {
      if (panel.isConnected) return;
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      sizing.disconnect();
      removal.disconnect();
    });
    removal.observe(app, { childList: true });
  }

  return { configure, open };
})();
