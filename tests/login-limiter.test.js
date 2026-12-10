const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { createLoginLimiter } = require('../login-limiter');

test('login budget survives reopening the limiter and per-account delay stays bounded', () => {
  const db = new DatabaseSync(':memory:');
  let now = 100000;
  try {
    const first = createLoginLimiter(db, () => now);
    for (let n = 0; n < 20; n++) {
      const admission = first.take('alice');
      assert.equal(admission.allowed, true);
      assert.ok(admission.delayMs <= 400);
    }
    assert.equal(first.take('bob').delayMs, 0);
    const reopened = createLoginLimiter(db, () => now);
    assert.equal(reopened.take('alice').delayMs, 400);
    for (let n = 0; n < 8; n++) assert.equal(reopened.take('bob').allowed, true);
    assert.equal(reopened.take('alice').allowed, false);
    assert.equal(reopened.take('bob').allowed, false);
    now += 60000;
    assert.deepEqual(reopened.take('alice'), { allowed: true, delayMs: 0 });
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM auth_login_attempts').get().count, 1);
  } finally { db.close(); }
});
