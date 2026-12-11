'use strict';

const { createHash } = require('node:crypto');
const { PublicHttpError } = require('./http-errors');
const validId = id => Number.isSafeInteger(id) && id > 0;

function readId(value) {
  if (!validId(value)) throw new PublicHttpError(400, 'Identifiant invalide.');
  return value;
}

function readName(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 80 || /[\u0000-\u001F\u007F]/.test(value)) {
    throw new PublicHttpError(400, 'Le nom et le prénom doivent contenir de 1 à 80 caractères.');
  }
  return value.trim();
}

function createStudentRegistry(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS exam_registration_lists (
      session_id INTEGER PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS exam_registrations (
      session_id INTEGER NOT NULL REFERENCES exam_registration_lists(session_id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id),
      PRIMARY KEY(session_id, student_id)
    );
    CREATE TABLE IF NOT EXISTS student_imports (
      id INTEGER PRIMARY KEY,
      fingerprint TEXT NOT NULL UNIQUE
    );
    CREATE INDEX IF NOT EXISTS exam_registrations_student ON exam_registrations(student_id);
    CREATE INDEX IF NOT EXISTS assignments_student ON assignments(student_id);
  `);

  const student = db.prepare('SELECT id, first_name, last_name FROM students WHERE id=?');
  const explicitList = db.prepare('SELECT 1 FROM exam_registration_lists WHERE session_id=?');
  const listIds = db.prepare('SELECT student_id FROM exam_registrations WHERE session_id=? ORDER BY student_id');
  const addList = db.prepare('INSERT OR IGNORE INTO exam_registration_lists(session_id) VALUES(?)');
  const exam = db.prepare(`
    SELECT e.id, e.start, e.end, r.capacity
    FROM sessions e JOIN rooms r ON r.id=e.room_id WHERE e.id=?
  `);
  const overlap = db.prepare(`
    SELECT 1 FROM exam_registrations x JOIN sessions e ON e.id=x.session_id
    WHERE x.student_id=? AND e.id<>? AND e.start<? AND e.end>?
  `);

  const seatOverlap = db.prepare(`
    SELECT 1 FROM assignments a JOIN sessions e ON e.id=a.session_id
    WHERE a.student_id=? AND e.id<>? AND e.start<? AND e.end>?
  `);

  function hasConflict(id, session) {
    const period = [id, session.id, session.end, session.start];
    return Boolean(overlap.get(...period) || seatOverlap.get(...period));
  }

  function requireStudent(id) {
    const record = student.get(readId(id));
    if (!record) throw new PublicHttpError(404, 'Étudiant introuvable.');
    return record;
  }

  function requireExam(id) {
    const record = exam.get(readId(id));
    if (!record) throw new PublicHttpError(404, 'Examen introuvable.');
    return record;
  }

  function readRegistrations(sessionId) {
    return explicitList.get(sessionId)
      ? { mode: 'selected', student_ids: listIds.all(sessionId).map(row => row.student_id) }
      : { mode: 'all', student_ids: [] };
  }

  function create(body) {
    const names = [readName(body.first_name), readName(body.last_name)];
    const record = db.prepare(`
      INSERT INTO students(id,first_name,last_name)
      SELECT MAX(
        COALESCE((SELECT MAX(id) FROM students),0),
        COALESCE((SELECT CAST(value AS INTEGER) FROM app_metadata WHERE key='last_student_id'),0)
      )+1,?,? RETURNING id,first_name,last_name
    `).get(...names);
    db.prepare(`
      INSERT INTO app_metadata(key,value) VALUES('last_student_id',?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value
    `).run(String(record.id));
    return record;
  }

  return {
    create,

    importStudents(rows) {
      const validated = rows.map(row => ({ first_name: readName(row.first_name), last_name: readName(row.last_name) }));
      const normalized = validated.map(row => JSON.stringify([row.first_name, row.last_name])).sort();
      const fingerprint = createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
      const batch = db.prepare('INSERT INTO student_imports(fingerprint) VALUES(?) ON CONFLICT DO NOTHING RETURNING id')
        .get(fingerprint);
      if (!batch) return null;
      for (const row of validated) create(row);
      return { id: batch.id, imported: validated.length };
    },

    update(body) {
      const current = requireStudent(body.id);
      const firstName = readName(body.first_name);
      const lastName = readName(body.last_name);
      if (firstName === current.first_name && lastName === current.last_name) return null;
      db.prepare('UPDATE students SET first_name=?,last_name=? WHERE id=?').run(firstName, lastName, current.id);
      return { id: current.id };
    },

    remove(id) {
      requireStudent(id);
      const referenced = db.prepare(`
        SELECT 1 FROM assignments WHERE student_id=?
        UNION ALL SELECT 1 FROM exam_registrations WHERE student_id=? LIMIT 1
      `).get(id, id);
      if (referenced) throw new PublicHttpError(409, 'Cet étudiant est inscrit à un examen ou possède une place attribuée.');
      db.prepare(`
        INSERT INTO app_metadata(key,value) VALUES('last_student_id',?)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value
        WHERE CAST(app_metadata.value AS INTEGER) < CAST(excluded.value AS INTEGER)
      `).run(String(id));
      db.prepare('DELETE FROM students WHERE id=?').run(id);
      return { id };
    },

    initializeList(sessionId) {
      addList.run(sessionId);
    },

    getRegistrations(sessionId) {
      requireExam(sessionId);
      return readRegistrations(sessionId);
    },

    saveRegistrations(body) {
      const session = requireExam(body.session_id);
      const ids = body.student_ids;
      if (!['all', 'selected'].includes(body.mode) || !Array.isArray(ids) || ids.length > 1000 ||
          ids.some(id => !validId(id)) || new Set(ids).size !== ids.length ||
          (body.mode === 'all' && ids.length)) {
        throw new PublicHttpError(400, 'Liste d’inscriptions invalide.');
      }
      const sorted = [...ids].sort((a, b) => a - b);
      const current = readRegistrations(session.id);
      if (current.mode === body.mode && sorted.join(',') === current.student_ids.join(',')) return null;
      if (ids.length > session.capacity) {
        throw new PublicHttpError(409, 'Le nombre d’inscrits dépasse la capacité de la salle.');
      }
      for (const id of ids) {
        if (!student.get(id)) throw new PublicHttpError(400, 'Un étudiant de la liste est introuvable.');
        if (hasConflict(id, session)) {
          throw new PublicHttpError(409, 'Un étudiant est déjà inscrit ou affecté à un examen sur ce créneau.');
        }
      }
      db.prepare('DELETE FROM exam_registration_lists WHERE session_id=?').run(session.id);
      if (body.mode === 'selected') {
        addList.run(session.id);
        const insert = db.prepare('INSERT INTO exam_registrations(session_id,student_id) VALUES(?,?)');
        for (const id of ids) insert.run(session.id, id);
        db.prepare(`
          DELETE FROM assignments WHERE session_id=?
          AND student_id NOT IN (SELECT student_id FROM exam_registrations WHERE session_id=?)
        `).run(session.id, session.id);
      }
      return { id: session.id, sessionId: session.id };
    },

    studentsForAllocation(session) {
      const candidates = explicitList.get(session.id)
        ? db.prepare(`
            SELECT s.id FROM students s JOIN exam_registrations x ON x.student_id=s.id
            WHERE x.session_id=? ORDER BY s.last_name,s.first_name,s.id
          `).all(session.id)
        : db.prepare('SELECT id FROM students ORDER BY last_name,first_name,id').all();
      if (candidates.some(({ id }) => hasConflict(id, session))) {
        throw new PublicHttpError(409, 'L’affectation créerait un conflit avec un autre examen.');
      }
      return candidates;
    },
  };
}

module.exports = { createStudentRegistry };
