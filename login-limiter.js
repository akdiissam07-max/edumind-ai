'use strict';

const { createHash } = require('node:crypto');
const PERIOD_MS = 60_000;
const GLOBAL_LIMIT = 30;

function createLoginLimiter(db, now = Date.now) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS auth_login_attempts (
      bucket INTEGER NOT NULL,
      account_digest TEXT NOT NULL,
      attempts INTEGER NOT NULL,
      PRIMARY KEY(bucket,account_digest)
    )
  `);
  const prune = db.prepare('DELETE FROM auth_login_attempts WHERE bucket<?');
  const total = db.prepare('SELECT COALESCE(SUM(attempts),0) AS count FROM auth_login_attempts WHERE bucket=?');
  const find = db.prepare('SELECT attempts FROM auth_login_attempts WHERE bucket=? AND account_digest=?');
  const increment = db.prepare(`
    INSERT INTO auth_login_attempts(bucket,account_digest,attempts) VALUES(?,?,1)
    ON CONFLICT(bucket,account_digest) DO UPDATE SET attempts=attempts+1
  `);

  function take(username) {
    const label = typeof username==='string' && username.length<=40 ? username.toLowerCase() : '';
    const digest = createHash('sha256').update(label).digest('hex');
    const time = now();
    const bucket = Math.floor(time / PERIOD_MS);
    db.exec('BEGIN IMMEDIATE');
    try {
      prune.run(bucket);
      let result;
      if (total.get(bucket).count >= GLOBAL_LIMIT) {
        result = { allowed:false,retryAfter:Math.ceil(((bucket+1)*PERIOD_MS-time)/1000) };
      } else {
        const previous = find.get(bucket,digest)?.attempts ?? 0;
        increment.run(bucket,digest);
        result = { allowed:true,delayMs:Math.min(400,previous*75) };
      }
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return { take };
}

module.exports = { createLoginLimiter };
