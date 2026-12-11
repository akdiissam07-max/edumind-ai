'use strict';
const { PublicHttpError } = require('./http-errors');

const labels = new Set(['person', 'phone', 'laptop', 'book', 'backpack']);
const decisions = new Set(['Observée', 'Écartée', 'À vérifier']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const id = value => Number.isSafeInteger(value) && value > 0;
const unit = value => Number.isFinite(value) && value >= 0 && value <= 1;

function validateCapture({ session_id, capture_id, frames }) {
  if (!id(session_id) || typeof capture_id !== 'string' || !uuid.test(capture_id) ||
      !Array.isArray(frames) || frames.length < 1 || frames.length > 8) {
    throw new PublicHttpError(400, 'Examen, identifiant de capture ou lot invalide.');
  }
  let previous = -1;
  const valid = frames.every(frame => {
    if (!frame || Object.keys(frame).length !== 2 ||
        !Number.isFinite(frame.time) || frame.time < 0 || frame.time <= previous || frame.time > 86400 ||
        typeof frame.image !== 'string' || frame.image.length > 1070000 ||
        !frame.image.startsWith('data:image/png;base64,')) return false;
    previous = frame.time;
    return true;
  });
  if (!valid) throw new PublicHttpError(400, 'Une trame ou son horodatage est invalide.');
}

function validObservation(row, timestamps) {
  return row && labels.has(row.label) && id(row.track_id) && timestamps.includes(row.start) &&
    timestamps.includes(row.end) && row.end >= row.start &&
    id(row.samples) && row.samples <= timestamps.length && unit(row.peak_confidence) &&
    Array.isArray(row.box) && row.box.length === 4 && row.box.every(unit) &&
    row.box[0] < row.box[2] && row.box[1] < row.box[3];
}

function createCvReview(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS cv_observations (
      id INTEGER PRIMARY KEY,
      session_id INTEGER NOT NULL REFERENCES sessions(id),
      capture_id TEXT NOT NULL,
      batch_id TEXT NOT NULL,
      track_id INTEGER NOT NULL,
      label TEXT NOT NULL,
      start REAL NOT NULL,
      end REAL NOT NULL,
      samples INTEGER NOT NULL,
      confidence REAL NOT NULL,
      box TEXT NOT NULL,
      recorded_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'À vérifier' CHECK(status IN ('À vérifier','Observée','Écartée')),
      UNIQUE(batch_id,track_id)
    );
    CREATE INDEX IF NOT EXISTS cv_observations_session ON cv_observations(session_id, id);
    CREATE TABLE IF NOT EXISTS cv_reviews (
      id INTEGER PRIMARY KEY,
      observation_id INTEGER NOT NULL REFERENCES cv_observations(id),
      reviewer_id INTEGER NOT NULL REFERENCES auth_accounts(id),
      recorded_at TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('À vérifier','Observée','Écartée')),
      comment TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS cv_reviews_observation ON cv_reviews(observation_id, id);
  `);

  const write = db.prepare(`
    INSERT INTO cv_observations(session_id,capture_id,batch_id,track_id,label,start,end,samples,confidence,box,recorded_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?) RETURNING id
  `);
  const byExam = db.prepare(`
    SELECT id,capture_id,label,start,end,samples,confidence,box,recorded_at,status,
      (SELECT comment FROM cv_reviews WHERE observation_id=cv_observations.id ORDER BY id DESC LIMIT 1) AS last_comment
    FROM cv_observations WHERE session_id=? AND id<? ORDER BY id DESC LIMIT 26
  `);
  const saveReview = db.prepare(`
    INSERT INTO cv_reviews(observation_id,reviewer_id,recorded_at,status,comment) VALUES(?,?,?,?,?)
  `);
  const find = db.prepare('SELECT id,status FROM cv_observations WHERE id=? AND session_id=?');
  const update = db.prepare('UPDATE cv_observations SET status=? WHERE id=?');

  return {
    list(sessionId, cursor) {
      const before = cursor === null ? Number.MAX_SAFE_INTEGER : Number(cursor);
      if (!id(sessionId) || !id(before)) throw new PublicHttpError(400, 'Examen ou curseur invalide.');
      const rows = byExam.all(sessionId, before);
      const more = rows.length > 25;
      if (more) rows.pop();
      return { observations: rows.map(row => ({ ...row, box: JSON.parse(row.box) })),
        next_before: more ? rows.at(-1).id : null };
    },

    persist({ session_id, capture_id, batch, timestamps, result }) {
      const rows = result.observations;
      if (!Array.isArray(rows) || rows.length > 128 || !rows.every(row => validObservation(row, timestamps))) {
        throw new PublicHttpError(503, 'Résultat vidéo local invalide.');
      }
      if (!rows.length) return null;
      const recorded = new Date().toISOString();
      const ids = rows.map(row => write.get(session_id, capture_id, batch, row.track_id,
        row.label, row.start, row.end, row.samples, row.peak_confidence, JSON.stringify(row.box), recorded).id);
      return { id: ids[0], sessionId: session_id, ids };
    },

    review(reviewer, { session_id, observation_id, status, comment }) {
      if (!id(session_id) || !id(observation_id) || !decisions.has(status) ||
          typeof comment !== 'string' || !comment.trim() || comment.length > 500) {
        throw new PublicHttpError(400, 'Observation, décision ou commentaire invalide.');
      }
      if (!find.get(observation_id, session_id)) throw new PublicHttpError(404, 'Observation introuvable.');
      saveReview.run(observation_id, reviewer, new Date().toISOString(), status, comment.trim());
      update.run(status, observation_id);
      return { id: observation_id, sessionId: session_id };
    },
  };
}
module.exports = { createCvReview, validateCapture };
