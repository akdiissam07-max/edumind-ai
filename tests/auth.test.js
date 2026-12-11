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

test('a collaborator chooses a password through an expiring invitation usable once', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    let now = 1000;
    const auth = createAuth(db, () => now, () => Buffer.alloc(32, 9));
    const owner = await auth.createAccount('owner', 'superadmin', password);
    const mfa = require('../mfa');
    const secret = Buffer.alloc(20, 1);
    auth.enrollMfa('owner', secret);
    const login = await auth.login('owner', password, mfa.totp(secret, Math.floor(now / 30000)));
    const req = { headers: { cookie: 'edumind_session=' + login.token } };
    assert.throws(() => auth.createInvitation(req, { username: 'new-admin', role: 'admin' }), { status: 400 });
    const details = { username: 'repo-member', role: 'proctor' };
    const original = auth.createInvitation(req, details);
    const invitation = auth.createInvitation(req, details);
    assert.notEqual(invitation.code, original.code);
    assert.equal(db.prepare('SELECT code_digest FROM auth_invitations').get().code_digest.includes(invitation.code), false);
    await assert.rejects(auth.acceptInvitation({ code: original.code, password }), { status: 400 });
    await assert.rejects(auth.acceptInvitation({ code: invitation.code, password: 'short' }), { status: 400 });
    const member = await auth.acceptInvitation({ code: invitation.code, password, role: 'superadmin' });
    assert.equal(member.username, details.username);
    assert.equal(member.role, 'proctor');
    assert.equal((await auth.login(member.username, password)).account.id, member.id);
    await assert.rejects(auth.acceptInvitation({ code: invitation.code, password }), { status: 400 });
    const expired = auth.createInvitation(req, { username: 'another-member', role: 'auditor' });
    now = expired.expires;
    await assert.rejects(auth.acceptInvitation({ code: expired.code, password }), { status: 400 });
    assert.notEqual(member.id, owner.id);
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

test('MFA is mandatory for privileged accounts, and a TOTP interval is consumed once', async () => {
  const { totp } = require('../mfa');
  const db = new DatabaseSync(':memory:');
  const time = 59_000;
  const seed = Buffer.from('12345678901234567890');
  assert.equal(totp(seed, 1, 8), '94287082');
  const auth = createAuth(db, () => time, () => Buffer.alloc(32, 7));
  try {
    const account = await auth.createAccount('rootuser', 'superadmin', password);
    const oldToken = 'a'.repeat(64);
    const oldDigest = require('node:crypto').createHash('sha256').update(oldToken).digest('hex');
    db.prepare('INSERT INTO auth_sessions VALUES(?,?,?)').run(oldDigest, account.id, time + 1000);
    assert.equal(auth.current({ headers: { cookie: 'edumind_session=' + oldToken } }), undefined);
    assert.equal(await auth.login('rootuser', password, totp(seed, 1)), null);
    auth.enrollMfa(account.username, seed);
    assert.equal(await auth.login('rootuser', password), null);
    assert.equal(await auth.login('rootuser', password, '000000'), null);
    const code = totp(seed, 1);
    const attempts = await Promise.all([auth.login('rootuser', password, code), auth.login('rootuser', password, code)]);
    assert.equal(attempts.filter(Boolean).length, 1);
    assert.notEqual(db.prepare('SELECT sealed_secret FROM auth_mfa').get().sealed_secret, seed.toString('hex'));
    const active = attempts.find(Boolean);
    const enrolled = db.prepare('SELECT sealed_secret FROM auth_mfa').get().sealed_secret;
    await auth.recoverPassword(account.username, password + ' renouvelée');
    assert.equal(db.prepare('SELECT sealed_secret FROM auth_mfa').get().sealed_secret, enrolled);
    assert.equal(await auth.login(account.username, password + ' renouvelée'), null);
    assert.equal(auth.current({ headers: { cookie: 'edumind_session=' + active.token } }), undefined);
    auth.enrollMfa(account.username, Buffer.alloc(20, 17));
    assert.equal(await auth.login(account.username, password + ' renouvelée', code), null);
  } finally { db.close(); }
});

test('password recovery and administrative revocation invalidate existing sessions', async () => {
  const db = new DatabaseSync(':memory:');
  const auth = createAuth(db);
  try {
    const alice = await auth.createAccount('alice', 'auditor', password);
    const bob = await auth.createAccount('bob', 'auditor', password);
    const before = await auth.login('alice', password);
    const request = token => ({ headers: { cookie: 'edumind_session=' + token } });
    assert.equal(auth.revokeSessions(bob, alice.id), false);
    assert.equal(auth.current(request(before.token)).id, alice.id);
    const replacement = password + ' différente';
    await auth.recoverPassword('alice', replacement);
    assert.equal(auth.current(request(before.token)), undefined);
    assert.equal(await auth.login('alice', password), null);
    const first = await auth.login('alice', replacement);
    const second = await auth.login('alice', replacement);
    assert.equal(auth.revokeSessions(alice, alice.id), true);
    assert.equal(auth.current(request(first.token)), undefined);
    assert.equal(auth.current(request(second.token)), undefined);
  } finally { db.close(); }
});
