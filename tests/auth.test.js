const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { createAuth, permits } = require('../auth');
const password = 'phrase de test 2026 complète';

test('a session expires and can be revoked, only its digest is persisted', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    let now = 1000;
    const auth = createAuth(db, () => now);
    await auth.createAccount('alice', 'auditor', password);
    assert.equal(await auth.login('alice', 'incorrect'), null);
    const login = await auth.login('alice', password);
    const req = { headers: { cookie: 'edumind_session=' + login.token } };
    assert.equal(auth.current(req).role, 'auditor');
    assert.notEqual(db.prepare('SELECT digest FROM auth_sessions').get().digest, login.token);
    auth.logout(req);
    assert.equal(auth.current(req), undefined);
    const next = await auth.login('alice', password);
    now += 8 * 3600 * 1000;
    assert.equal(auth.current({ headers: { cookie: 'edumind_session=' + next.token } }), undefined);
  } finally {
    db.close();
  }
});

test('all five roles have explicit route rights and unknown routes default to deny', () => {
  for (const role of ['superadmin','admin','exam_manager','proctor','auditor']) {
    assert.equal(permits(role,'GET','/api/state'), true);
    assert.equal(permits(role,'POST','/api/unregistered'), false);
  }
  assert.equal(permits('superadmin','POST','/api/auth/accounts'), true);
  assert.equal(permits('admin','POST','/api/auth/accounts'), false);
  assert.equal(permits('exam_manager','POST','/api/sessions'), true);
  assert.equal(permits('exam_manager','POST','/api/ml/train'), false);
  assert.equal(permits('proctor','POST','/api/review'), true);
  assert.equal(permits('proctor','POST','/api/sessions'), false);
  assert.equal(permits('auditor','POST','/api/review'), false);
});
