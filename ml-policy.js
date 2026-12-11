'use strict';

const { PublicHttpError } = require('./http-errors');
const limits = {
  status: [60,60000],
  sample: [60,60000],
  train: [3,900000],
  predict: [30,60000],
};
const models = ['knn','svm','arbre','cnn'];
const imageOk = image => typeof image==='string' && image.length>0 && image.length<=2700000;

function validateMlInput(op, body) {
  if (op==='sample' && (!imageOk(body.image) || typeof body.label!=='string' ||
      typeof body.split!=='string' || typeof body.group!=='string' || body.group.length>100 ||
      (body.video_id!==undefined && (typeof body.video_id!=='string' || body.video_id.length>64)))) {
    throw new PublicHttpError(400,'Annotation ML invalide');
  }
  if (op==='predict' && (!models.includes(body.model) || !Array.isArray(body.frames) ||
      body.frames.length<1 || body.frames.length>30 ||
      body.frames.some(f => !f || !Number.isFinite(f.time) || f.time<0 || !imageOk(f.image)))) {
    throw new PublicHttpError(400,'Analyse invalide : modèle et 1 à 30 images horodatées requis');
  }
}

function createMlQuota(db, now = Date.now) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ml_request_quota (
      account_id INTEGER NOT NULL REFERENCES auth_accounts(id),
      operation TEXT NOT NULL, bucket INTEGER NOT NULL, attempts INTEGER NOT NULL,
      PRIMARY KEY(account_id,operation)
    );
  `);
  const query=db.prepare('SELECT bucket,attempts FROM ml_request_quota WHERE account_id=? AND operation=?');
  const save=db.prepare(`
    INSERT INTO ml_request_quota VALUES(?,?,?,?)
    ON CONFLICT(account_id,operation) DO UPDATE SET bucket=excluded.bucket,attempts=excluded.attempts
  `);
  return {
    take(accountId,op) {
      const [limit,period]=limits[op];
      const time=now();
      const bucket=Math.floor(time/period);
      db.exec('BEGIN IMMEDIATE');
      try {
        const existing=query.get(accountId,op);
        const attempts=existing?.bucket===bucket ? existing.attempts : 0;
        const retry=attempts>=limit ? Math.ceil(((bucket+1)*period-time)/1000) : 0;
        if(!retry)save.run(accountId,op,bucket,attempts+1);
        db.exec('COMMIT');
        return retry;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
module.exports = { createMlQuota, validateMlInput };
