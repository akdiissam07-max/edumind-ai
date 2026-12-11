'use strict';

const examPanel = (() => {
  const statuses = new Map([
    ['scheduled', 'Programmé'], ['in_progress', 'En cours'],
    ['completed', 'Terminé'], ['cancelled', 'Annulé'],
  ]);
  const dateText = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
  const editable = status => status === 'scheduled' || status === 'in_progress';
  const transitions = {
    scheduled: [['in_progress', 'Démarrer'], ['cancelled', 'Annuler l’examen']],
    in_progress: [['completed', 'Terminer']],
  };

  function localDateTime(date) {
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  }

  function windowFor(value, mode) {
    const start = new Date(value + 'T00:00:00');
    if (mode === 'week') start.setDate(start.getDate() - (start.getDay() + 6) % 7);
    if (mode === 'month') start.setDate(1);
    const end = new Date(start);
    if (mode === 'month') end.setMonth(end.getMonth() + 1);
    else end.setDate(end.getDate() + (mode === 'week' ? 7 : 1));
    return { start, end };
  }

  function configure() {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.page = 'exams';
    button.textContent = 'Calendrier des examens';
    document.querySelector('#sidebar nav').append(button);
  }

  async function open(examId, requestedSeat) {
    const panel = document.createElement('section');
    panel.className = 'exam-calendar';
    panel.innerHTML = `
      <h1>Calendrier des examens</h1>
      <div class="card">
        <div class="exam-toolbar">
          <label for="exam-period">Période</label>
          <select id="exam-period"><option value="day">Jour</option><option value="week" selected>Semaine</option><option value="month">Mois</option></select>
          <label>Date repère <input type="date" data-date></label>
          <button type="button" data-prev class="account-secondary">Précédente</button>
          <button type="button" data-next class="account-secondary">Suivante</button>
        </div>
        <p data-summary role="status"></p>
        <div class="student-table" tabindex="0" role="region" aria-label="Examens de la période">
          <table><thead><tr><th scope="col">Examen</th><th scope="col">Salle</th><th scope="col">Début</th>
          <th scope="col">Fin</th><th scope="col">État</th><th scope="col">Action</th></tr></thead><tbody></tbody></table>
        </div>
      </div>
      <section class="card" data-exam-detail hidden>
        <h2></h2>
        <p data-exam-meta></p>
        <form data-exam-edit hidden>
          <label data-subject-catalog hidden>Catalogue pour cet examen<select name="subject_id" disabled></select></label>
          <label>Matière<input name="subject" required maxlength="120"></label>
          <label>Salle<select name="room_id" required></select></label>
          <label>Début<input type="datetime-local" name="start" required></label>
          <label>Fin<input type="datetime-local" name="end" required></label>
          <button>Enregistrer l’examen</button>
        </form>
        <div class="exam-controls" data-transitions></div>
        <form data-seat hidden>
          <h3>Attribuer une place</h3>
          <label for="seat-student">Étudiant inscrit</label><select id="seat-student" name="student_id" required></select>
          <label>Numéro de place<input type="number" name="seat" min="1" required></label>
          <button>Attribuer cette place</button>
        </form>
        <form data-supervisor hidden>
          <h3>Affecter un surveillant</h3>
          <label for="exam-proctor">Compte surveillant</label><select id="exam-proctor" name="account_id" required></select>
          <button>Affecter le surveillant</button>
        </form>
      </section>
      <p role="status" data-feedback></p>`;
    document.querySelector('#app').replaceChildren(panel);
    const get = selector => panel.querySelector(selector);
    const period = get('#exam-period');
    const focusDate = get('[data-date]');
    const detail = get('[data-exam-detail]');
    const edit = get('[data-exam-edit]');
    const seat = get('[data-seat]');
    const supervisor = get('[data-supervisor]');
    const feedback = get('[data-feedback]');
    const control = get('[data-transitions]');
    const body = get('tbody');
    const manager = canManageStudents(document.getElementById('workspace').dataset.role);
    focusDate.value = localDateTime(new Date()).slice(0, 10);
    let data, selectedId, busy = false, requestNumber = 0;

    function roomName(id) {
      return data.rooms.find(room => room.id === id)?.name ?? '—';
    }

    function render() {
      const periodDates = windowFor(focusDate.value, period.value);
      const exams = data.sessions.filter(item =>
        new Date(item.start) < periodDates.end && new Date(item.end) > periodDates.start
      ).sort((a, b) => a.start.localeCompare(b.start) || a.id - b.id);
      get('[data-summary]').textContent = exams.length
        ? exams.length + ' examen(s) dans cette période.' : 'Aucun examen dans cette période.';
      body.replaceChildren();
      for (const exam of exams) {
        const row = body.insertRow();
        for (const value of [exam.subject, roomName(exam.room_id), dateText.format(new Date(exam.start)),
          dateText.format(new Date(exam.end)), statuses.get(exam.status) ?? 'Programmé']) {
          row.insertCell().textContent = value;
        }
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'account-secondary';
        button.textContent = 'Ouvrir';
        button.onclick = () => { if (!busy) openExam(exam.id); };
        row.insertCell().append(button);
      }
    }

    async function openExam(id) {
      const token = ++requestNumber;
      const exam = data.sessions.find(item => item.id === id);
      if (!exam) return;
      selectedId = id;
      const status = exam.status ?? 'scheduled';
      detail.hidden = false;
      detail.querySelector('h2').textContent = exam.subject;
      get('[data-exam-meta]').textContent = roomName(exam.room_id) + ' · ' + statuses.get(status);
      edit.hidden = !manager || status !== 'scheduled';
      seat.hidden = supervisor.hidden = true;
      control.replaceChildren();
      if (!manager) return;
      edit.elements.subject.value = exam.subject;
      if (!edit.hidden) subjectPanel.fill(edit, exam).catch(error => { if (token === requestNumber) feedback.textContent = error.message; });
      edit.elements.room_id.replaceChildren(...data.rooms.map(room => new Option(room.name, room.id)));
      edit.elements.room_id.value = exam.room_id;
      edit.elements.start.value = localDateTime(new Date(exam.start));
      edit.elements.end.value = localDateTime(new Date(exam.end));
      for (const [target, label] of transitions[status] ?? []) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.onclick = () => {
          if (target !== 'cancelled' || confirm('Annuler cet examen et libérer le créneau ?')) {
            mutate('exams/transition', { status: target }, 'État de l’examen mis à jour.');
          }
        };
        control.append(button);
      }
      if (!editable(status)) return;
      try {
        const [registrations, proctors] = await Promise.all([
          api('exams/registrations?session_id=' + exam.id), api('exams/supervisors'),
        ]);
        if (token !== requestNumber || !panel.isConnected) return;
        const ids = new Set(registrations.student_ids);
        const students = data.students.filter(student => !student.archived_at &&
          (registrations.mode === 'all' || ids.has(student.id)));
        seat.elements.student_id.replaceChildren(...students.map(student =>
          new Option(student.first_name + ' ' + student.last_name + ' · n° ' + student.id, student.id)));
        seat.elements.seat.max = data.rooms.find(room => room.id === exam.room_id)?.capacity ?? 1000;
        seat.hidden = !students.length;
        supervisor.elements.account_id.replaceChildren(...proctors.accounts.map(account =>
          new Option(account.username, account.id)));
        supervisor.hidden = !proctors.accounts.length;
      } catch (error) {
        if (token === requestNumber) feedback.textContent = error.message;
      }
    }

    async function mutate(route, values, success) {
      if (busy) return;
      busy = true;
      feedback.textContent = 'Enregistrement…';
      try {
        await api(route, { session_id: selectedId, ...values });
        data = await api('state');
        if (panel.isConnected) {
          render();
          await openExam(selectedId);
          feedback.textContent = success;
        }
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        busy = false;
      }
    }

    edit.onsubmit = event => {
      event.preventDefault();
      const b = Object.fromEntries(new FormData(edit));
      const exam = data.sessions.find(item => item.id === selectedId);
      const values = { room_id: +b.room_id, start: new Date(b.start).toISOString(),
        end: new Date(b.end).toISOString() };
      if (b.subject_id !== undefined) {
        const subjectId = b.subject_id ? Number(b.subject_id) : null;
        if (subjectId !== exam.subject_id) values.subject_id = subjectId;
      }
      if (!b.subject_id && b.subject !== undefined && b.subject !== exam.subject) values.subject = b.subject;
      mutate('exams/update', values, 'Examen modifié.');
    };
    seat.onsubmit = event => {
      event.preventDefault();
      const b = Object.fromEntries(new FormData(seat));
      mutate('exams/seat', { student_id: +b.student_id, seat: +b.seat }, 'Place attribuée.');
    };
    supervisor.onsubmit = event => {
      event.preventDefault();
      mutate('auth/assign', { account_id: +supervisor.elements.account_id.value }, 'Surveillant affecté.');
    };
    function filter() {
      if (!data || !focusDate.value) return;
      detail.hidden = true;
      requestNumber++;
      render();
    }
    focusDate.onchange = period.onchange = filter;
    for (const [selector, direction] of [['[data-prev]', -1], ['[data-next]', 1]]) {
      get(selector).onclick = () => {
        if (!focusDate.value) return;
        const { start } = windowFor(focusDate.value, period.value);
        if (period.value === 'month') start.setMonth(start.getMonth() + direction);
        else start.setDate(start.getDate() + direction * (period.value === 'week' ? 7 : 1));
        focusDate.value = localDateTime(start).slice(0, 10);
        filter();
      };
    }
    try {
      data = await api('state');
      if (panel.isConnected) {
        const target = data.sessions.find(exam => exam.id === examId);
        if (target) focusDate.value = localDateTime(new Date(target.start)).slice(0, 10);
        render();
        if (target) {
          await openExam(examId);
          if (!seat.hidden && requestedSeat) {
            seat.elements.seat.value = requestedSeat;
            seat.elements.student_id.focus();
          }
        }
      }
    } catch (error) {
      feedback.textContent = error.message;
    }
  }

  return { configure, open };
})();
