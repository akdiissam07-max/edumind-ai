'use strict';

const subjectPanel = (() => {
  const requests = new WeakMap();

  function configure() {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.page = 'subjects';
    button.textContent = 'Catalogue des matières';
    document.querySelector('#sidebar nav').append(button);
  }

  async function fill(form, exam) {
    const select = form.elements.subject_id;
    const subject = form.elements.subject;
    const token = Symbol();
    requests.set(form, token);
    const saved = exam?.subject_id ?? null;
    select.disabled = true;
    subject.disabled = saved !== null;
    const { subjects } = await api('subjects');
    if (!form.isConnected || requests.get(form) !== token) return;
    select.replaceChildren(new Option('Saisie libre', ''), ...subjects.map(row => new Option(row.name, row.id)));
    if (saved !== null && !subjects.some(row => row.id === saved)) {
      select.add(new Option(exam.subject + ' (archivée)', saved));
    }
    select.value = String(saved ?? '');
    select.onchange = () => {
      subject.disabled = Boolean(select.value);
      subject.required = !subject.disabled;
    };
    select.onchange();
    select.disabled = false;
    select.closest('label').hidden = false;
  }

  function open() {
    const panel = document.createElement('section');
    panel.innerHTML = `<h1>Catalogue des matières</h1>
      <form class="card"><label>Nom de la matière<input name="name" required maxlength="120"></label>
      <button>Ajouter la matière</button></form>
      <div class="card student-table"><table><thead><tr><th>Matière</th><th>État</th><th>Actions</th></tr></thead><tbody></tbody></table></div>
      <p role="status"></p>`;
    document.querySelector('#app').replaceChildren(panel);
    const form = panel.querySelector('form');
    const rows = panel.querySelector('tbody');
    const feedback = panel.querySelector('p');
    let busy = false;

    async function load() {
      const { subjects } = await api('subjects?status=all');
      rows.replaceChildren();
      for (const subject of subjects) {
        const row = rows.insertRow();
        const name = row.insertCell();
        name.textContent = subject.name;
        row.insertCell().textContent = subject.archived_at ? 'Archivée' : 'Active';
        const actions = row.insertCell();
        if (subject.archived_at) continue;
        const rename = document.createElement('button');
        rename.type = 'button';
        rename.textContent = 'Renommer';
        rename.onclick = () => {
          const edit = document.createElement('form');
          const input = document.createElement('input');
          input.value = subject.name;
          input.required = true;
          input.maxLength = 120;
          input.setAttribute('aria-label', 'Nouveau nom');
          const save = document.createElement('button');
          save.textContent = 'Enregistrer le nom';
          edit.append(input, save);
          edit.onsubmit = event => {
            event.preventDefault();
            submit('subjects/update', { id: subject.id, name: input.value }, 'Matière renommée.');
          };
          name.replaceChildren(edit);
          input.focus();
        };
        const archive = document.createElement('button');
        archive.type = 'button';
        archive.textContent = 'Archiver';
        archive.onclick = () => {
          if (confirm('Archiver cette matière pour les prochaines réservations ?')) {
            submit('subjects/archive', { id: subject.id }, 'Matière archivée.');
          }
        };
        actions.append(rename, ' ', archive);
      }
    }

    async function submit(route, values, success) {
      if (busy) return;
      busy = true;
      try {
        await api(route, values);
        form.reset();
        await load();
        feedback.textContent = success;
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        busy = false;
      }
    }

    form.onsubmit = event => {
      event.preventDefault();
      submit('subjects', { name: form.elements.name.value }, 'Matière ajoutée.');
    };
    load().catch(error => { feedback.textContent = error.message; });
  }

  return { configure, fill, open };
})();
