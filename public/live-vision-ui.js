'use strict';

const liveVisionPanel = (() => {
  const labels = { person: 'Personne', phone: 'Téléphone', laptop: 'Ordinateur portable',
    book: 'Livre', backpack: 'Sac à dos' };
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const terminal = new Set(['completed', 'failed', 'cancelled']);

  function configure() {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.page = 'live-vision';
    button.textContent = 'Analyse vidéo locale';
    document.querySelector('#sidebar nav').append(button);
  }

  function open() {
    const panel = document.createElement('section');
    panel.className = 'live-vision';
    panel.innerHTML = `
      <h1>Analyse vidéo locale</h1>
      <p>Utilisez une source autorisée. Le serveur local conserve les observations pour revue humaine.</p>
      <div class="card">
        <label for="live-vision-exam">Examen</label><select id="live-vision-exam" data-exam></select>
        <label>Fichier vidéo à analyser<input type="file" accept="video/*" data-file></label>
        <button type="button" data-camera disabled>Activer la webcam</button>
        <button type="button" data-play disabled>Analyser le fichier</button>
        <button type="button" data-stop disabled>Arrêter l’analyse</button>
        <p data-status role="status"></p>
        <div class="grid">
          <div><h2>Aperçu de la source</h2><video autoplay muted playsinline></video></div>
          <div><h2>Dernière image analysée</h2><canvas width="480" height="270" role="img" aria-label="Dernière image analysée et boîtes de détection"></canvas></div>
        </div>
      </div>
      <section class="card">
        <h2>Observations et revue</h2>
        <p data-review-status role="status"></p>
        <button type="button" data-refresh>Actualiser les observations</button>
        <div class="student-table" tabindex="0" role="region" aria-label="Observations enregistrées">
          <table><thead><tr><th>Objet</th><th>Temps dans la source</th><th>Enregistrée le</th>
            <th>Score</th><th>Revue humaine</th></tr></thead><tbody></tbody></table>
        </div>
        <button type="button" data-more hidden>Observations précédentes</button>
      </section>`;
    const app = document.querySelector('#app');
    app.replaceChildren(panel);
    const get = selector => panel.querySelector(selector);
    const exam = get('[data-exam]');
    const file = get('[data-file]');
    const camera = get('[data-camera]');
    const play = get('[data-play]');
    const halt = get('[data-stop]');
    const status = get('[data-status]');
    const reviewStatus = get('[data-review-status]');
    const video = get('video');
    const overlay = get('canvas');
    const canvas = document.createElement('canvas');
    const rows = get('tbody');
    const more = get('[data-more]');
    let configured = false;
    let sessions = [];
    let capture;
    let listing = 0;

    function controls() {
      const chosen = sessions.find(row => row.id === Number(exam.value));
      const editable = chosen && !['completed', 'cancelled'].includes(chosen.status);
      const available = configured && editable && !capture;
      camera.disabled = !available || !navigator.mediaDevices?.getUserMedia;
      play.disabled = !available || !file.files.length;
      exam.disabled = file.disabled = Boolean(capture);
      halt.disabled = !capture;
    }

    function cancel(job) {
      if (job) void api('cv/cancel', { id: job }).catch(() => {});
    }

    function stop(active, text) {
      if (capture !== active) return;
      capture = undefined;
      cancel(active.job);
      video.srcObject = null;
      video.removeAttribute('src');
      video.load();
      active.stream?.getTracks().forEach(track => track.stop());
      if (active.url) URL.revokeObjectURL(active.url);
      status.textContent = text;
      controls();
    }

    function draw(image, boxes, active) {
      const still = new Image();
      still.onload = () => {
        if (capture !== active && capture) return;
        overlay.width = still.width;
        overlay.height = still.height;
        const context = overlay.getContext('2d');
        context.drawImage(still, 0, 0);
        context.strokeStyle = '#53efc4';
        context.fillStyle = '#53efc4';
        context.lineWidth = 2;
        context.font = '14px system-ui';
        for (const { box, label } of boxes) {
          const [x1, y1, x2, y2] = box;
          context.strokeRect(x1 * still.width, y1 * still.height, (x2 - x1) * still.width, (y2 - y1) * still.height);
          context.fillText(labels[label] ?? label, x1 * still.width + 2, Math.max(14, y1 * still.height - 3));
        }
      };
      still.src = image;
    }

    async function observations(before = null) {
      const token = ++listing;
      const sessionId = Number(exam.value);
      if (!before) {
        rows.replaceChildren();
        more.hidden = true;
      }
      if (!sessionId) return;
      try {
        const result = await api('cv/observations?session_id=' + sessionId + (before ? '&before=' + before : ''));
        if (token !== listing || !panel.isConnected) return;
        for (const item of result.observations) {
          const row = rows.insertRow();
          for (const value of [labels[item.label] ?? item.label,
            item.start.toFixed(1) + '–' + item.end.toFixed(1) + ' s',
            new Date(item.recorded_at).toLocaleString('fr-FR'), Math.round(item.confidence * 100) + ' %']) {
            row.insertCell().textContent = value;
          }
          const cell = row.insertCell();
          const form = document.createElement('form');
          const decision = document.createElement('select');
          decision.setAttribute('aria-label', 'Décision pour observation ' + item.id);
          decision.replaceChildren(...['À vérifier', 'Observée', 'Écartée'].map(label => new Option(label, label)));
          decision.value = item.status;
          const comment = document.createElement('textarea');
          comment.required = true;
          comment.maxLength = 500;
          comment.rows = 2;
          comment.setAttribute('aria-label', 'Commentaire pour observation ' + item.id);
          comment.placeholder = 'Motif de la revue';
          const prior = document.createElement('p');
          prior.textContent = item.last_comment ?? '';
          prior.hidden = !item.last_comment;
          const button = document.createElement('button');
          button.textContent = 'Enregistrer la revue';
          form.append(decision, prior, comment, button);
          cell.append(form);
          form.onsubmit = async event => {
            event.preventDefault();
            button.disabled = true;
            try {
              await api('cv/review', { session_id: sessionId, observation_id: item.id,
                status: decision.value, comment: comment.value });
              prior.textContent = comment.value.trim();
              prior.hidden = false;
              comment.value = '';
              reviewStatus.textContent = 'Revue enregistrée.';
            } catch (error) {
              reviewStatus.textContent = error.message;
            } finally {
              button.disabled = false;
            }
          };
        }
        more.hidden = result.next_before === null;
        more.onclick = () => observations(result.next_before);
        if (!before) reviewStatus.textContent = rows.rows.length ? '' : 'Aucune observation pour cet examen.';
      } catch (error) {
        if (token === listing) reviewStatus.textContent = error.message;
      }
    }

    async function detect(active) {
      const started = performance.now();
      let latestTime = -1;
      while (capture === active) {
        const frames = [];
        for (let index = 0; index < 3 && capture === active; index++) {
          const time = active.stream ? (performance.now() - started) / 1000 : video.currentTime;
          if (video.readyState >= 2 && video.videoWidth && time > latestTime) {
            const scale = Math.min(1, 384 / Math.max(video.videoWidth, video.videoHeight));
            canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
            canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
            canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
            frames.push({ time, image: canvas.toDataURL('image/png') });
            latestTime = time;
          }
          if (video.ended) break;
          await delay(650);
        }
        if (capture !== active) break;
        if (frames.length) {
          // Pause a file while the worker consumes its frames so slow devices keep sampling it.
          if (!active.stream) video.pause();
          let job = await api('cv/jobs', { session_id: active.exam, capture_id: active.id, frames });
          if (capture !== active) {
            cancel(job.id);
            break;
          }
          active.job = job.id;
          while (capture === active && !terminal.has(job.status)) {
            status.textContent = job.status === 'queued' ? 'Lot en file d’attente.' : 'Analyse en cours…';
            await delay(350);
            if (capture === active) job = await api('cv/jobs?id=' + active.job);
          }
          if (capture !== active) break;
          active.job = undefined;
          if (job.status !== 'completed') throw Error(job.error || 'Lot vidéo interrompu.');
          const last = job.result.frames.at(-1);
          if (last) draw(frames.at(-1).image, last.boxes, active);
          status.textContent = 'Dernier lot traité sur ' + job.result.configured_target.toUpperCase()
            + (job.result.fallback_reason ? ' (secours CPU).' : '.');
          if (job.observation_ids.length && !rows.querySelector('textarea:focus')) void observations();
          if (!active.stream && !video.ended) await video.play();
        }
        if (capture === active && video.ended) stop(active, 'Analyse du fichier terminée.');
      }
    }

    async function start(webcam) {
      const active = { id: crypto.randomUUID(), exam: Number(exam.value) };
      capture = active;
      status.textContent = webcam ? 'Autorisation de la webcam en attente…' : 'Ouverture de la vidéo…';
      controls();
      overlay.getContext('2d').clearRect(0, 0, overlay.width, overlay.height);
      try {
        if (webcam) {
          active.stream = await navigator.mediaDevices.getUserMedia({
            audio: false, video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 12, max: 15 } },
          });
          if (capture !== active) {
            active.stream.getTracks().forEach(track => track.stop());
            return;
          }
          for (const track of active.stream.getVideoTracks()) {
            track.addEventListener('ended', () => stop(active, 'Webcam déconnectée.'), { once: true });
          }
          video.srcObject = active.stream;
        } else {
          active.url = URL.createObjectURL(file.files[0]);
          video.src = active.url;
        }
        video.onerror = () => stop(active, 'Lecture vidéo interrompue.');
        await video.play();
        await detect(active);
      } catch (error) {
        const text = error instanceof DOMException
          ? (webcam ? 'Webcam inaccessible ou autorisation refusée.' : 'Cette vidéo ne peut pas être lue.')
          : error.message;
        stop(active, text);
      }
    }

    const close = () => { if (capture) stop(capture, 'Analyse arrêtée.'); };
    const removal = new MutationObserver(() => {
      if (panel.isConnected) return;
      removal.disconnect();
      window.removeEventListener('pagehide', close);
      close();
    });
    removal.observe(app, { childList: true });
    window.addEventListener('pagehide', close, { once: true });
    camera.onclick = () => start(true);
    play.onclick = () => start(false);
    halt.onclick = close;
    file.onchange = controls;
    exam.onchange = () => { controls(); void observations(); };
    get('[data-refresh]').onclick = () => observations();
    Promise.all([api('state'), api('cv/status')]).then(([state, detector]) => {
      sessions = state.sessions;
      exam.replaceChildren(...sessions.map(row => new Option(row.subject, row.id)));
      configured = detector.configured;
      if (!configured) status.textContent = 'Détecteur local à configurer avant de lancer une analyse.';
      else if (!sessions.length) status.textContent = 'Aucun examen accessible à ce compte.';
      controls();
      return observations();
    }).catch(error => { status.textContent = error.message; });
  }
  return { configure, open };
})();
