'use strict';

const { createHash } = require('node:crypto');
const { PublicHttpError } = require('./http-errors');
const validId = id => Number.isSafeInteger(id) && id > 0;
const profileFields = ['first_name', 'last_name', 'student_code', 'group_name', 'cohort'];
const studentColumns = 'id,first_name,last_name,student_code,group_name,cohort,archived_at';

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

function optionalText(value, field, maximum) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || /[\u0000-\u001F\u007F]/.test(value) || value.trim().length > maximum) {
    throw new PublicHttpError(400, field + ' invalide.');
  }
  return value.trim() || null;
}

function readProfile(body, current) {
  function optional(field, label, maximum) {
    return Object.hasOwn(body, field) ? optionalText(body[field], label, maximum) : current?.[field] ?? null;
  }
  const code = optional('student_code', 'Matricule', 64);
  if (code && !/^[a-z0-9][a-z0-9.\/_-]*$/i.test(code)) {
    throw new PublicHttpError(400, 'Matricule invalide.');
  }
  return {
    first_name: readName(body.first_name),
    last_name: readName(body.last_name),
    student_code: code,
    group_name: optional('group_name', 'Groupe', 80),
    cohort: optional('cohort', 'Promotion', 80),
  };
}

function searchKey(value) {
  return String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function readQuery(params, field, fallback, maximum) {
  const values = params.getAll(field);
  if (!values.length) return fallback;
  if (values.length !== 1 || values[0].length > maximum || /[\u0000-\u001F\u007F]/.test(values[0])) {
    throw new PublicHttpError(400, 'Filtre étudiant invalide.');
  }
  return values[0].trim();
}

function readPage(params, name, fallback, maximum) {
  const value = readQuery(params, name, null, 16);
  if (value === null) return fallback;
  const number = Number(value);
  if (!/^[1-9]\d*$/.test(value) || !validId(number) || number > maximum) {
    throw new PublicHttpError(400, 'Pagination invalide.');
  }
  return number;
}

function initializeProfiles(db) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const columns = new Set(db.prepare('PRAGMA table_info(students)').all().map(column => column.name));
    for (const name of [...profileFields.slice(2), 'archived_at']) {
      if (!columns.has(name)) db.exec(`ALTER TABLE students ADD COLUMN ${name} TEXT`);
    }
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS students_unique_code
             ON students(student_code COLLATE NOCASE) WHERE student_code IS NOT NULL`);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function createStudentRegistry(db) {
  initializeProfiles(db);
  db.function('student_search_key', { deterministic: true, directOnly: true }, searchKey);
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

  const student = db.prepare(`SELECT ${studentColumns} FROM students WHERE id=?`);
  const studentByCode = db.prepare(`SELECT ${studentColumns} FROM students WHERE student_code=? COLLATE NOCASE`);
  const explicitList = db.prepare('SELECT 1 FROM exam_registration_lists WHERE session_id=?');
  const listIds = db.prepare('SELECT student_id FROM exam_registrations WHERE session_id=? ORDER BY student_id');
  const addList = db.prepare('INSERT OR IGNORE INTO exam_registration_lists(session_id) VALUES(?)');
  const exam = db.prepare(`
    SELECT e.id, e.start, e.end, r.capacity
    FROM sessions e JOIN rooms r ON r.id=e.room_id WHERE e.id=?
  `);
  const overlap = db.prepare(`
    SELECT 1 FROM exam_registrations x JOIN sessions e ON e.id=x.session_id
    WHERE x.student_id=? AND e.id<>? AND e.status<>'cancelled' AND e.start<? AND e.end>?
  `);

  const seatOverlap = db.prepare(`
    SELECT 1 FROM assignments a JOIN sessions e ON e.id=a.session_id
    WHERE a.student_id=? AND e.id<>? AND e.status<>'cancelled' AND e.start<? AND e.end>?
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

  function ensureUniqueCode(code, currentId) {
    const duplicate = code && studentByCode.get(code);
    if (duplicate && duplicate.id !== currentId) {
      throw new PublicHttpError(409, 'Ce matricule est déjà utilisé.');
    }
  }

  function insertStudent(profile) {
    const record = db.prepare(`
      INSERT INTO students(id,first_name,last_name,student_code,group_name,cohort)
      SELECT MAX(
        COALESCE((SELECT MAX(id) FROM students),0),
        COALESCE((SELECT CAST(value AS INTEGER) FROM app_metadata WHERE key='last_student_id'),0)
      )+1,?,?,?,?,? RETURNING ${studentColumns}
    `).get(...profileFields.map(field => profile[field]));
    db.prepare(`
      INSERT INTO app_metadata(key,value) VALUES('last_student_id',?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value
    `).run(String(record.id));
    return record;
  }

  return {
    list(params) {
      const status = readQuery(params, 'status', 'active', 8);
      if (!['active', 'archived', 'all'].includes(status)) {
        throw new PublicHttpError(400, 'Statut étudiant invalide.');
      }
      const limit = readPage(params, 'limit', 30, 100);
      const before = readPage(params, 'before', null, Number.MAX_SAFE_INTEGER);
      const filters = [];
      const args = [];
      if (status === 'active') filters.push('archived_at IS NULL');
      if (status === 'archived') filters.push('archived_at IS NOT NULL');
      if (before !== null) {
        filters.push('id < ?');
        args.push(before);
      }
      for (const field of ['group_name', 'cohort']) {
        const value = readQuery(params, field, '', 80);
        if (value) {
          filters.push(`student_search_key(${field}) = ?`);
          args.push(searchKey(value));
        }
      }
      const query = readQuery(params, 'q', '', 100);
      for (const term of searchKey(query).split(/\s+/).filter(Boolean)) {
        filters.push("instr(student_search_key(first_name || ' ' || last_name || ' ' || "
          + "coalesce(student_code,'') || ' ' || coalesce(group_name,'') || ' ' || coalesce(cohort,'')),?) > 0");
        args.push(term);
      }
      const where = filters.length ? 'WHERE ' + filters.join(' AND ') : '';
      const entries = db.prepare(`SELECT ${studentColumns} FROM students ${where} ORDER BY id DESC LIMIT ?`)
        .all(...args, limit + 1);
      const hasMore = entries.length > limit;
      if (hasMore) entries.pop();
      return { entries, next_before: hasMore ? entries.at(-1).id : null };
    },

    create(body) {
      const profile = readProfile(body);
      ensureUniqueCode(profile.student_code);
      return insertStudent(profile);
    },

    importStudents(rows) {
      const validated = rows.map(row => readProfile(row));
      // Preserve fingerprints for previously imported files containing only names.
      const normalized = validated.map(row => {
        const fields = [row.first_name, row.last_name];
        if (row.student_code || row.group_name || row.cohort) {
          fields.push(row.student_code?.toLowerCase() ?? null, row.group_name, row.cohort);
        }
        return JSON.stringify(fields);
      }).sort();
      const fingerprint = createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
      if (db.prepare('SELECT 1 FROM student_imports WHERE fingerprint=?').get(fingerprint)) return null;
      const pending = [];
      const seen = new Map();
      for (const row of validated) {
        if (row.student_code) {
          const code = row.student_code.toLowerCase();
          const existing = seen.get(code) ?? studentByCode.get(row.student_code);
          if (existing) {
            if (row.first_name !== existing.first_name || row.last_name !== existing.last_name) {
              throw new PublicHttpError(409, 'Un matricule du CSV correspond à une autre identité.');
            }
            if (seen.has(code) && (row.group_name !== existing.group_name || row.cohort !== existing.cohort)) {
              throw new PublicHttpError(409, 'Un même matricule du CSV contient des informations contradictoires.');
            }
            continue;
          }
          seen.set(code, row);
        }
        pending.push(row);
      }
      if (!pending.length) return null;
      const batch = db.prepare('INSERT INTO student_imports(fingerprint) VALUES(?) RETURNING id').get(fingerprint);
      for (const row of pending) insertStudent(row);
      return { id: batch.id, imported: pending.length };
    },

    update(body) {
      const current = requireStudent(body.id);
      const profile = readProfile(body, current);
      if (profileFields.every(field => profile[field] === current[field])) return null;
      ensureUniqueCode(profile.student_code, current.id);
      db.prepare('UPDATE students SET first_name=?,last_name=?,student_code=?,group_name=?,cohort=? WHERE id=?')
        .run(...profileFields.map(field => profile[field]), current.id);
      return { id: current.id };
    },

    setArchived(id, archived) {
      const current = requireStudent(id);
      if (Boolean(current.archived_at) === archived) return null;
      db.prepare('UPDATE students SET archived_at=? WHERE id=?')
        .run(archived ? new Date().toISOString() : null, current.id);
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
      const previouslyRegistered = new Set(current.student_ids);
      for (const id of ids) {
        const record = student.get(id);
        if (!record) throw new PublicHttpError(400, 'Un étudiant de la liste est introuvable.');
        if (record.archived_at) {
          if (!previouslyRegistered.has(id)) {
            throw new PublicHttpError(409, 'Un étudiant archivé ne peut pas être inscrit à un nouvel examen.');
          }
          continue;
        }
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
      if (db.prepare(`SELECT 1 FROM assignments a JOIN students s ON s.id=a.student_id
                      WHERE a.session_id=? AND s.archived_at IS NOT NULL LIMIT 1`).get(session.id)) {
        throw new PublicHttpError(409, 'Le plan contient une place réservée à un étudiant archivé.');
      }
      const candidates = explicitList.get(session.id)
        ? db.prepare(`
            SELECT s.id FROM students s JOIN exam_registrations x ON x.student_id=s.id
            WHERE x.session_id=? AND s.archived_at IS NULL ORDER BY s.last_name,s.first_name,s.id
          `).all(session.id)
        : db.prepare('SELECT id FROM students WHERE archived_at IS NULL ORDER BY last_name,first_name,id').all();
      if (candidates.some(({ id }) => hasConflict(id, session))) {
        throw new PublicHttpError(409, 'L’affectation créerait un conflit avec un autre examen.');
      }
      return candidates;
    },
  };
}

module.exports = { createStudentRegistry };
