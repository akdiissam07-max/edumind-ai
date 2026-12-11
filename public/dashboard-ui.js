'use strict';

const dashboardPanel = (() => {
  function configure() {
    const navigation = document.querySelector('#sidebar nav');
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.page = 'dashboard';
    button.textContent = 'Tableau de bord';
    navigation.prepend(button);
    const theme = document.createElement('button');
    theme.type = 'button';
    theme.setAttribute('aria-pressed', 'false');
    theme.textContent = 'Mode sombre';
    function apply(dark) {
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      theme.setAttribute('aria-pressed', String(dark));
    }
    apply(localStorage.getItem('examwatch-theme') === 'dark');
    theme.onclick = () => {
      const dark = document.documentElement.dataset.theme !== 'dark';
      apply(dark);
      localStorage.setItem('examwatch-theme', dark ? 'dark' : 'light');
    };
    navigation.append(theme);
  }

  async function open() {
    const panel = document.createElement('section');
    panel.className = 'dashboard';
    panel.innerHTML = `
      <h1>Tableau de bord</h1>
      <p role="status" data-dashboard-status>Chargement du tableau de bord…</p>
      <dl class="dashboard-stats" aria-label="Indicateurs"></dl>
      <div class="grid dashboard-panels">
        <section class="card"><h2>Prochains examens</h2><ol data-upcoming></ol></section>
        <section class="card"><h2>Occupation des salles</h2><ul data-rooms></ul></section>
      </div>
      <section class="card" data-ml-card hidden><h2>Moteur ML</h2><p data-ml-info role="status"></p></section>`;
    document.querySelector('#app').replaceChildren(panel);
    const get = selector => panel.querySelector(selector);
    const role = document.getElementById('workspace').dataset.role;
    const status = get('[data-dashboard-status]');
    const number = get('dl');
    const dateText = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

    function statistic(label, value) {
      const card = document.createElement('div');
      card.className = 'card';
      const title = document.createElement('dt');
      title.textContent = label;
      const data = document.createElement('dd');
      data.textContent = value;
      card.append(title, data);
      number.append(card);
    }

    function list(parent, rows, fallback) {
      for (const label of rows.length ? rows : [fallback]) {
        const element = document.createElement('li');
        element.textContent = label;
        parent.append(element);
      }
    }

    try {
      const data = await api('state');
      if (!panel.isConnected) return;
      const manager = canManageStudents(role);
      const activeStudents = data.students.filter(student => !student.archived_at);
      const now = new Date();
      const occupied = new Set(data.sessions.filter(exam =>
        !['completed', 'cancelled'].includes(exam.status) &&
        new Date(exam.start) <= now && new Date(exam.end) > now
      ).map(exam => exam.room_id));
      const waiting = data.events.filter(event => ['À vérifier', 'À examiner'].includes(event.status)).length;
      if (manager) {
        statistic('Étudiants actifs', activeStudents.length);
        statistic('Groupes', new Set(activeStudents.map(student => student.group_name?.trim().toLocaleLowerCase('fr')).filter(Boolean)).size);
      }
      statistic('Salles', data.rooms.length);
      for (const [key, label] of [['scheduled', 'Examens programmés'], ['in_progress', 'Examens en cours'], ['completed', 'Examens terminés']]) {
        statistic(label, data.sessions.filter(exam => (exam.status ?? 'scheduled') === key).length);
      }
      statistic('Observations à examiner', waiting);
      statistic('Salles occupées', occupied.size + ' / ' + data.rooms.length);
      const roomNames = new Map(data.rooms.map(room => [room.id, room.name]));
      const upcoming = data.sessions.filter(exam => (exam.status ?? 'scheduled') === 'scheduled' && new Date(exam.start) >= now)
        .sort((a, b) => a.start.localeCompare(b.start) || a.id - b.id).slice(0, 8);
      list(get('[data-upcoming]'), upcoming.map(exam => exam.subject + ' · ' + (roomNames.get(exam.room_id) ?? '—') +
        ' · ' + dateText.format(new Date(exam.start))), 'Aucun examen programmé à venir.');
      list(get('[data-rooms]'), data.rooms.map(room => room.name + ' · ' +
        (occupied.has(room.id) ? 'Occupée' : 'Disponible') + ' · ' + room.capacity + ' places'), 'Aucune salle dans votre périmètre.');
      status.textContent = role === 'proctor' ? 'Données de vos examens affectés.' : '';
    } catch (error) {
      status.textContent = error.message;
      return;
    }

    if (!['superadmin', 'admin', 'proctor'].includes(role)) return;
    const ml = get('[data-ml-card]');
    ml.hidden = false;
    const info = get('[data-ml-info]');
    info.textContent = 'Vérification du moteur…';
    try {
      const results = await api('ml/status');
      const annotations = Object.values(results.counts).flatMap(split => Object.values(split))
        .reduce((sum, value) => sum + value, 0);
      info.textContent = annotations + ' annotation(s) · ' +
        (results.ready ? results.models.length + ' modèle(s) actif(s)' : 'Aucun modèle entraîné actif');
    } catch {
      info.textContent = 'État du moteur temporairement indisponible.';
    }
  }
  return { configure, open };
})();
