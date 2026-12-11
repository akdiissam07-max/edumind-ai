'use strict';

const { PublicHttpError } = require('./http-errors');

const columns = 'id, name, archived_at';
const statusFilters = new Map([
  ['active', 'WHERE archived_at IS NULL'],
  ['archived', 'WHERE archived_at IS NOT NULL'],
  ['all', ''],
]);

function readId(value) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new PublicHttpError(400, 'Identifiant de matière invalide.');
  }
  return value;
}

function readName(value) {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new PublicHttpError(400, 'La matière doit contenir de 1 à 120 caractères.');
  }
  const name = value.trim().normalize('NFC');
  if (!name || name.length > 120 || !nameKey(name)) {
    throw new PublicHttpError(400, 'La matière doit contenir de 1 à 120 caractères.');
  }
  return name;
}

function nameKey(name) {
  return name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/gu, ' ').trim();
}

function migrate(db) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS subjects (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
        name_key TEXT NOT NULL UNIQUE,
        archived_at TEXT
      );
    `);
    const fields = db.prepare('PRAGMA table_info(sessions)').all();
    if (!fields.some(field => field.name === 'subject_id')) {
      db.exec('ALTER TABLE sessions ADD COLUMN subject_id INTEGER REFERENCES subjects(id)');
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function createSubjectCatalog(db) {
  migrate(db);
  const byId = db.prepare(`SELECT ${columns} FROM subjects WHERE id=?`);
  const byNameKey = db.prepare('SELECT id FROM subjects WHERE name_key=?');

  function requireSubject(id) {
    const row = byId.get(readId(id));
    if (!row) throw new PublicHttpError(404, 'Matière introuvable.');
    return row;
  }

  function requireActive(row) {
    if (row.archived_at !== null) throw new PublicHttpError(409, 'Cette matière est archivée.');
  }

  function duplicateError() {
    return new PublicHttpError(409, 'Une matière porte déjà ce libellé.');
  }

  // Mutations join the caller's transaction so the corresponding journal entry is atomic.
  return {
    list(params = new URLSearchParams()) {
      const statuses = params.getAll('status');
      const status = statuses[0] ?? 'active';
      if (statuses.length > 1 || !statusFilters.has(status)) {
        throw new PublicHttpError(400, 'Statut de matière invalide.');
      }
      return db.prepare(`SELECT ${columns} FROM subjects ${statusFilters.get(status)}
                         ORDER BY name_key, id`).all();
    },

    create(body) {
      const name = readName(body?.name);
      const row = db.prepare(`INSERT INTO subjects(name,name_key) VALUES(?,?)
                              ON CONFLICT(name_key) DO NOTHING RETURNING ${columns}`)
        .get(name, nameKey(name));
      if (!row) throw duplicateError();
      return row;
    },

    update(body) {
      const row = requireSubject(body?.id);
      requireActive(row);
      const name = readName(body?.name);
      if (name === row.name) return null;
      const key = nameKey(name);
      const existing = byNameKey.get(key);
      if (existing && existing.id !== row.id) throw duplicateError();
      return db.prepare(`UPDATE subjects SET name=?,name_key=? WHERE id=? RETURNING ${columns}`)
        .get(name, key, row.id);
    },

    archive(body) {
      const row = requireSubject(body?.id);
      if (row.archived_at !== null) return null;
      return db.prepare(`UPDATE subjects SET archived_at=? WHERE id=? RETURNING ${columns}`)
        .get(new Date().toISOString(), row.id);
    },

    use(subjectId, subject) {
      if (subjectId === undefined || subjectId === null) {
        return { subject_id: null, subject: readName(subject) };
      }
      const row = requireSubject(subjectId);
      requireActive(row);
      return { subject_id: row.id, subject: row.name };
    },
  };
}

module.exports = { createSubjectCatalog };
