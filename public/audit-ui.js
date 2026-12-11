'use strict';

const auditPanel = (() => {
  const actions = new Map([
    ['room.create', 'Création de salle'],
    ['room.delete', 'Suppression de salle'],
    ['exam.book', 'Réservation d’examen'],
    ['exam.update', 'Modification d’un examen'],
    ['exam.transition', 'Changement d’état d’un examen'],
    ['exam.assign_seat', 'Affectation manuelle d’une place'],
    ['exam.allocate', 'Affectation des étudiants'],
    ['exam.registrations', 'Modification des inscriptions'],
    ['cv.persist', 'Enregistrement d’observations vidéo'],
    ['cv.review', 'Revue humaine d’une observation vidéo'],
    ['subject.create', 'Création d’une matière'],
    ['subject.update', 'Renommage d’une matière'],
    ['subject.archive', 'Archivage d’une matière'],
    ['student.create', 'Création d’un étudiant'],
    ['student.import', 'Import CSV d’étudiants'],
    ['student.update', 'Modification d’un étudiant'],
    ['student.delete', 'Suppression d’un étudiant'],
    ['student.archive', 'Archivage d’un étudiant'],
    ['student.restore', 'Restauration d’un étudiant'],
    ['exam.assign_proctor', 'Affectation d’un surveillant'],
    ['event.simulate', 'Simulation d’une alerte'],
    ['event.review', 'Revue d’une alerte'],
    ['analysis.persist', 'Enregistrement d’une analyse ML'],
  ]);
  const resources = new Map([
    ['room', 'Salle'], ['subject', 'Matière'], ['cv_observation', 'Observation vidéo'], ['exam', 'Examen'], ['event', 'Alerte'], ['analysis', 'Analyse'], ['student', 'Étudiant'], ['student_import', 'Lot CSV'],
  ]);
  const roles = new Map([
    ['superadmin', 'Super administrateur'], ['admin', 'Administrateur'],
    ['exam_manager', 'Gestionnaire des examens'], ['proctor', 'Surveillant'], ['auditor', 'Auditeur'],
  ]);
  const dateFormat = new Intl.DateTimeFormat('fr-FR', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });

  function configure() {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.page = 'audit';
    button.textContent = 'Journal d’audit';
    document.querySelector('#sidebar nav').append(button);
  }

  function appendEntry(table, entry) {
    const row = table.insertRow();
    row.insertCell().textContent = 'N° ' + entry.id;
    const time = document.createElement('time');
    time.dateTime = entry.recorded_at;
    const recordedAt = new Date(entry.recorded_at);
    time.textContent = Number.isNaN(recordedAt.getTime()) ? entry.recorded_at : dateFormat.format(recordedAt);
    row.insertCell().append(time);
    row.insertCell().textContent = actions.get(entry.action) ?? entry.action;
    row.insertCell().textContent = 'Compte n° ' + entry.actor_id + ' · ' + (roles.get(entry.actor_role) ?? entry.actor_role);
    row.insertCell().textContent = (resources.get(entry.resource_type) ?? entry.resource_type) + ' n° ' + entry.resource_id;
    const details = [];
    if (entry.session_id !== null && entry.resource_type !== 'exam') details.push('Examen n° ' + entry.session_id);
    if (entry.related_account_id !== null) details.push('Compte concerné n° ' + entry.related_account_id);
    if (entry.decision !== null) details.push(entry.decision);
    row.insertCell().textContent = details.join(' · ') || '—';
  }

  function open() {
    const app = document.querySelector('#app');
    const panel = document.createElement('section');
    panel.className = 'audit-panel';
    panel.innerHTML = `
      <div class="audit-toolbar">
        <h1>Journal d’audit</h1>
        <button type="button" data-refresh>Actualiser</button>
      </div>
      <p>Opérations métier du journal actif, des plus récentes aux plus anciennes.</p>
      <p role="status" data-audit-status></p>
      <div class="card audit-table" tabindex="0" role="region" aria-label="Opérations du journal d’audit">
        <table aria-label="Entrées du journal actif">
          <thead><tr>
            <th scope="col">Entrée</th><th scope="col">Date et heure locales</th>
            <th scope="col">Action</th><th scope="col">Auteur</th>
            <th scope="col">Ressource</th><th scope="col">Détails</th>
          </tr></thead>
          <tbody></tbody>
        </table>
      </div>
      <div class="audit-pagination">
        <button type="button" class="audit-secondary" data-newer disabled>Entrées plus récentes</button>
        <span data-page-number>Page 1</span>
        <button type="button" class="audit-secondary" data-older disabled>Entrées plus anciennes</button>
      </div>`;
    app.replaceChildren(panel);

    const status = panel.querySelector('[data-audit-status]');
    const body = panel.querySelector('tbody');
    const refresh = panel.querySelector('[data-refresh]');
    const newer = panel.querySelector('[data-newer]');
    const older = panel.querySelector('[data-older]');
    const pageNumber = panel.querySelector('[data-page-number]');
    const table = panel.querySelector('table');
    let cursors = [null];
    let nextBefore = null;

    async function load(destination) {
      refresh.disabled = newer.disabled = older.disabled = true;
      table.setAttribute('aria-busy', 'true');
      status.textContent = 'Chargement du journal…';
      const params = new URLSearchParams({ limit: '30' });
      if (destination.at(-1) !== null) params.set('before', destination.at(-1));
      try {
        const response = await fetch('/api/audit?' + params);
        if (!panel.isConnected) return;
        if (response.status === 401) {
          body.replaceChildren();
          location.reload();
          return;
        }
        if (response.status === 403) {
          body.replaceChildren();
          cursors = [null];
          nextBefore = null;
          pageNumber.textContent = 'Page 1';
          status.textContent = 'Votre compte ne peut pas consulter ce journal.';
          return;
        }
        if (!response.ok) throw Error('Journal indisponible');
        const { entries, next_before } = await response.json();
        if (!panel.isConnected) return;
        body.replaceChildren();
        for (const entry of entries) appendEntry(body, entry);
        cursors = destination;
        nextBefore = next_before;
        pageNumber.textContent = 'Page ' + cursors.length;
        status.textContent = entries.length
          ? (entries.length === 1 ? '1 entrée affichée.' : entries.length + ' entrées affichées.')
          : (cursors.length === 1 ? 'Aucune opération dans le journal actif.' : 'Aucune opération sur cette page.');
      } catch {
        status.textContent = 'Impossible de charger le journal. Réessayez avec Actualiser.';
      } finally {
        table.removeAttribute('aria-busy');
        refresh.disabled = false;
        newer.disabled = cursors.length === 1;
        older.disabled = nextBefore === null;
      }
    }

    refresh.onclick = () => load([null]);
    newer.onclick = () => load(cursors.slice(0, -1));
    older.onclick = () => load([...cursors, nextBefore]);
    load([null]);
  }

  return { configure, open };
})();
