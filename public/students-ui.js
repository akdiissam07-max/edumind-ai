'use strict';

const studentPanel = (() => {
  function configure() {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.page = 'students';
    button.textContent = 'Étudiants et inscriptions';
    document.querySelector('#sidebar nav').append(button);
  }

  async function open() {
    const panel = document.createElement('section');
    panel.innerHTML = `
      <h1>Étudiants et inscriptions</h1>
      <p data-load-status role="status">Chargement des étudiants et des examens…</p>
      <div class="grid">
        <div>
          <form class="card" data-student>
            <h2>Ajouter un étudiant</h2>
            <label>Prénom<input name="first_name" required maxlength="80"></label>
            <label>Nom<input name="last_name" required maxlength="80"></label>
            <button>Ajouter</button>
            <button type="button" class="account-secondary" data-cancel hidden>Annuler</button>
            <p role="status" data-student-status></p>
          </form>
          <form class="card" data-import>
            <h2>Importer des étudiants</h2>
            <p>CSV UTF-8 avec les colonnes Prénom et Nom. Jusqu’à 500 étudiants et 128 Kio.</p>
            <label>Fichier CSV<input type="file" name="csv" accept=".csv,text/csv" required></label>
            <button>Importer le CSV</button>
            <p role="status" data-import-status></p>
          </form>
          <div class="card student-list">
            <h2>Liste des étudiants</h2>
            <table>
              <thead><tr><th scope="col">N°</th><th scope="col">Nom</th><th scope="col">Prénom</th><th scope="col">Actions</th></tr></thead>
              <tbody></tbody>
            </table>
          </div>
        </div>
        <form class="card student-registration" data-registration>
          <h2>Inscriptions à un examen</h2>
          <label for="registration-exam">Examen</label><select id="registration-exam" name="session_id"></select>
          <label for="registration-mode">Mode d’inscription</label><select id="registration-mode" name="mode">
            <option value="selected">Liste personnalisée</option>
            <option value="all">Tous les étudiants</option>
          </select>
          <fieldset>
            <legend>Étudiants à inscrire</legend>
            <div data-choices></div>
          </fieldset>
          <p data-count></p>
          <p>La désinscription retire la place attribuée. Lancez l’affectation depuis Étudiants &amp; places pour placer les nouveaux inscrits.</p>
          <button>Enregistrer les inscriptions</button>
          <p data-roster-status role="status"></p>
        </form>
      </div>`;
    document.querySelector('#app').replaceChildren(panel);

    const get = selector => panel.querySelector(selector);
    const studentForm = get('[data-student]');
    const studentSubmit = studentForm.querySelector('button');
    const studentFields = studentForm.elements;
    const cancel = get('[data-cancel]');
    const studentStatus = get('[data-student-status]');
    const importForm = get('[data-import]');
    const importSubmit = importForm.querySelector('button');
    const importStatus = get('[data-import-status]');
    const rows = get('tbody');
    const roster = get('[data-registration]');
    const sessionSelect = roster.elements.session_id;
    const mode = roster.elements.mode;
    const choices = get('[data-choices]');
    const rosterStatus = get('[data-roster-status]');
    const count = get('[data-count]');
    const save = roster.querySelector('button');
    const fieldset = roster.querySelector('fieldset');
    let data, editing, rosterRequest = 0, studentBusy = false, rosterReady = false;
    studentSubmit.disabled = importSubmit.disabled = mode.disabled = save.disabled = true;

    const checked = () => [...choices.querySelectorAll('input:checked')].map(input => Number(input.value));
    function updateCount() {
      fieldset.hidden = mode.value === 'all';
      count.textContent = mode.value === 'all'
        ? data.students.length + ' étudiants concernés.' : checked().length + ' étudiants sélectionnés.';
    }

    function showStudents(ids = []) {
      const selectedIds = new Set(ids);
      rows.replaceChildren();
      choices.replaceChildren();
      const students = [...data.students].sort((a, b) => a.last_name.localeCompare(b.last_name, 'fr') ||
        a.first_name.localeCompare(b.first_name, 'fr') || a.id - b.id);
      for (const student of students) {
        const name = student.first_name + ' ' + student.last_name;
        const row = rows.insertRow();
        row.insertCell().textContent = student.id;
        row.insertCell().textContent = student.last_name;
        row.insertCell().textContent = student.first_name;
        const actions = row.insertCell();
        for (const [text, act] of [['Modifier', () => startEdit(student)], ['Supprimer', () => remove(student)]]) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'account-secondary';
          button.textContent = text;
          button.onclick = () => { if (!studentBusy) act(); };
          actions.append(button);
        }
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.value = student.id;
        input.checked = selectedIds.has(student.id);
        input.onchange = updateCount;
        label.append(input, document.createTextNode(name + ' · n° ' + student.id));
        choices.append(label);
      }
      updateCount();
    }

    function startEdit(student) {
      editing = student;
      studentForm.reset();
      studentForm.querySelector('h2').textContent = student ? 'Modifier un étudiant' : 'Ajouter un étudiant';
      studentSubmit.textContent = student ? 'Enregistrer la modification' : 'Ajouter';
      cancel.hidden = !student;
      if (student) {
        studentFields.first_name.value = student.first_name;
        studentFields.last_name.value = student.last_name;
        studentFields.first_name.focus();
      }
    }

    function setStudentBusy(value) {
      studentBusy = studentSubmit.disabled = importSubmit.disabled = value;
    }

    async function refreshStudents() {
      await refresh();
      data = state;
      if (panel.isConnected) showStudents(checked());
    }

    async function changeStudent(route, body, success) {
      if (studentBusy) return;
      setStudentBusy(true);
      studentStatus.textContent = '';
      try {
        await api(route, body);
        await refreshStudents();
        startEdit();
        studentStatus.textContent = success;
      } catch (error) {
        studentStatus.textContent = error.message;
      } finally {
        setStudentBusy(false);
      }
    }

    function remove(student) {
      if (confirm('Supprimer cet étudiant du registre ?')) {
        changeStudent('students/delete', { id: student.id }, 'Étudiant supprimé.');
      }
    }

    async function loadRoster() {
      const request = ++rosterRequest;
      rosterReady = false;
      mode.disabled = save.disabled = fieldset.disabled = true;
      rosterStatus.textContent = 'Chargement des inscriptions…';
      try {
        const result = await api('exams/registrations?session_id=' + sessionSelect.value);
        if (rosterRequest !== request || !panel.isConnected) return;
        mode.value = result.mode;
        showStudents(result.student_ids);
        rosterReady = true;
        rosterStatus.textContent = '';
      } catch (error) {
        if (rosterRequest === request) rosterStatus.textContent = error.message;
      } finally {
        if (rosterRequest === request && rosterReady) mode.disabled = save.disabled = fieldset.disabled = false;
      }
    }

    cancel.onclick = () => { if (!studentBusy) startEdit(); };
    studentForm.onsubmit = event => {
      event.preventDefault();
      const fields = Object.fromEntries(new FormData(studentForm));
      if (editing) fields.id = editing.id;
      changeStudent(editing ? 'students/update' : 'students', fields, editing ? 'Étudiant modifié.' : 'Étudiant ajouté.');
    };
    importForm.onsubmit = async event => {
      event.preventDefault();
      if (studentBusy) return;
      const file = importForm.elements.csv.files[0];
      if (!file) return;
      if (file.size > 131072) {
        importStatus.textContent = 'Le fichier CSV dépasse 128 Kio.';
        return;
      }
      setStudentBusy(true);
      importStatus.textContent = 'Import en cours…';
      try {
        let csv;
        try {
          csv = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
        } catch {
          throw Error('Le fichier doit être un CSV encodé en UTF-8.');
        }
        const result = await api('students/import', { csv });
        if (result.imported) await refreshStudents();
        importForm.reset();
        importStatus.textContent = result.already_imported
          ? 'Cette liste a déjà été importée.' : result.imported + ' étudiant(s) importé(s).';
      } catch (error) {
        importStatus.textContent = error.message;
      } finally {
        setStudentBusy(false);
      }
    };
    sessionSelect.onchange = loadRoster;
    mode.onchange = updateCount;
    roster.onsubmit = async event => {
      event.preventDefault();
      if (save.disabled) return;
      const body = { session_id: Number(sessionSelect.value), mode: mode.value,
        student_ids: mode.value === 'selected' ? checked() : [] };
      save.disabled = sessionSelect.disabled = mode.disabled = fieldset.disabled = true;
      try {
        await api('exams/registrations', body);
        if (panel.isConnected) selected = body.session_id;
        await refresh();
        data = state;
        rosterStatus.textContent = 'Inscriptions enregistrées.';
      } catch (error) {
        rosterStatus.textContent = error.message;
      } finally {
        save.disabled = sessionSelect.disabled = mode.disabled = fieldset.disabled = false;
      }
    };

    try {
      data = await api('state');
      if (!panel.isConnected) return;
      studentSubmit.disabled = importSubmit.disabled = false;
      showStudents();
      for (const exam of data.sessions) {
        const room = data.rooms.find(item => item.id === exam.room_id);
        sessionSelect.add(new Option(exam.subject + ' · ' + (room?.name ?? 'Salle inconnue') + ' · ' + new Date(exam.start).toLocaleString('fr-FR'), exam.id));
      }
      get('[data-load-status]').textContent = '';
      if (sessionSelect.options.length) {
        if (selected && data.sessions.some(exam => exam.id === selected)) sessionSelect.value = selected;
        loadRoster();
      } else {
        sessionSelect.disabled = true;
        fieldset.hidden = true;
        rosterStatus.textContent = 'Réservez une salle pour créer un examen.';
      }
    } catch (error) {
      get('[data-load-status]').textContent = error.message;
    }
  }

  return { configure, open };
})();
