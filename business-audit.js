'use strict';
const {PublicHttpError}=require('./http-errors');

const { initializeRetention } = require('./audit-retention');

const resources = new Map([
  ['room.create', 'room'],
  ['room.delete', 'room'],
  ['subject.create', 'subject'],
  ['subject.update', 'subject'],
  ['subject.archive', 'subject'],
  ['exam.book', 'exam'],
  ['exam.update', 'exam'],
  ['exam.transition', 'exam'],
  ['exam.assign_seat', 'exam'],
  ['exam.allocate', 'exam'],
  ['exam.registrations', 'exam'],
  ['student.create', 'student'],
  ['student.import', 'student_import'],
  ['student.update', 'student'],
  ['student.delete', 'student'],
  ['student.archive', 'student'],
  ['student.restore', 'student'],
  ['exam.assign_proctor', 'exam'],
  ['event.simulate', 'event'],
  ['event.review', 'event'],
  ['analysis.persist', 'analysis'],
  ['cv.persist', 'cv_observation'],
  ['cv.review', 'cv_observation'],
]);
const decisions = ['Écartée', 'À examiner'];

function createBusinessAudit(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS business_audit (
      id INTEGER PRIMARY KEY,
      recorded_at TEXT NOT NULL,
      actor_id INTEGER NOT NULL REFERENCES auth_accounts(id),
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id INTEGER NOT NULL CHECK(resource_id > 0),
      session_id INTEGER,
      related_account_id INTEGER,
      decision TEXT CHECK(decision IN ('Écartée', 'À examiner'))
    );
    CREATE TRIGGER IF NOT EXISTS business_audit_no_update
      BEFORE UPDATE ON business_audit
      BEGIN SELECT RAISE(ABORT, 'Modification du journal interdite'); END;
  `);
  initializeRetention(db);

  const write = db.prepare(`
    INSERT INTO business_audit
      (id,recorded_at,actor_id,actor_role,action,resource_type,resource_id,session_id,related_account_id,decision)
    SELECT MAX(COALESCE((SELECT MAX(id) FROM business_audit),0), last_archived_id)+1,?,?,?,?,?,?,?,?,?
    FROM audit_retention_control WHERE id=1
  `);

  function record(actor, action, mutate) {
    const type = resources.get(action);
    if (!type) throw Error('Action d’audit inconnue.');
    db.exec('BEGIN IMMEDIATE');
    try {
      const entry = mutate();
      if (entry !== null) {
        const { id, sessionId = null, relatedAccountId = null, decision = null } = entry;
        if (!Number.isSafeInteger(id) || id <= 0 ||
            [sessionId, relatedAccountId].some(value => value !== null && (!Number.isSafeInteger(value) || value <= 0)) ||
            (decision !== null && !decisions.includes(decision))) {
          throw Error('Métadonnées d’audit invalides.');
        }
        write.run(new Date().toISOString(), actor.id, actor.role, action, type,
          id, sessionId, relatedAccountId, decision);
      }
      db.exec('COMMIT');
      return entry;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function list(params) {
    const limit = parseInteger(params, 'limit', 30, 100);
    const before = parseInteger(params, 'before', null, Number.MAX_SAFE_INTEGER);
    const entries = before === null
      ? db.prepare('SELECT * FROM business_audit ORDER BY id DESC LIMIT ?').all(limit + 1)
      : db.prepare('SELECT * FROM business_audit WHERE id < ? ORDER BY id DESC LIMIT ?').all(before, limit + 1);
    const hasMore = entries.length > limit;
    if (hasMore) entries.pop();
    return { entries, next_before: hasMore ? entries.at(-1).id : null };
  }

  return { record, list };
}

function parseInteger(params, key, fallback, maximum) {
  const values = params.getAll(key);
  if (!values.length) return fallback;
  const number = Number(values[0]);
  if (values.length !== 1 || !/^[1-9]\d*$/.test(values[0]) ||
      !Number.isSafeInteger(number) || number > maximum) {
    throw new PublicHttpError(400,'Pagination invalide.');
  }
  return number;
}

module.exports = { createBusinessAudit };
