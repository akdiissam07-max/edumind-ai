const { randomBytes, createHash, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');

const derive = promisify(scrypt);
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const dummySalt = Buffer.alloc(16);
const lifetime = 8 * 3600;
const role = {
  superadmin: 'superadmin', admin: 'admin', exam_manager: 'exam_manager',
  proctor: 'proctor', auditor: 'auditor',
};
const managers = [role.superadmin, role.admin, role.exam_manager];
const admins = [role.superadmin, role.admin];
const reviewers = [...admins, role.proctor];
const all = Object.values(role);
const routes = new Map([
  ['GET /api/state', all],
  ['GET /api/auth/me', all],
  ['POST /api/auth/logout', all],
  ['POST /api/auth/accounts', [role.superadmin]],
  ['POST /api/auth/assign', managers],
  ['GET /api/ml/status', [...admins, role.proctor]],
  ['POST /api/ml/sample', admins],
  ['POST /api/ml/train', admins],
  ['POST /api/ml/predict', reviewers],
  ['POST /api/rooms', managers],
  ['POST /api/rooms/delete', admins],
  ['POST /api/sessions', managers],
  ['POST /api/allocate', managers],
  ['POST /api/simulate', reviewers],
  ['POST /api/review', reviewers],
]);

function knownRoute(method, pathname) {
  return routes.has(method + ' ' + pathname);
}

function permits(accountRole, method, pathname) {
  return routes.get(method + ' ' + pathname)?.includes(accountRole) ?? false;
}

function digest(token) {
  return createHash('sha256').update(token).digest('hex');
}

function sessionDigest(req) {
  const token = /(?:^|;\s*)edumind_session=([0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  return token && digest(token);
}

function createAuth(db, now = Date.now) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS auth_accounts(
      id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL CHECK(role IN ('superadmin','admin','exam_manager','proctor','auditor')),
      salt TEXT NOT NULL, password_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS auth_sessions(
      digest TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES auth_accounts(id),
      expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS auth_sessions_expiry ON auth_sessions(expires);
    CREATE TABLE IF NOT EXISTS auth_audit(
      id INTEGER PRIMARY KEY, timestamp INTEGER NOT NULL,
      account_id INTEGER REFERENCES auth_accounts(id), action TEXT NOT NULL
    );
  `);

  function audit(accountId, action) {
    db.prepare('INSERT INTO auth_audit(timestamp,account_id,action) VALUES(?,?,?)')
      .run(now(), accountId ?? null, action);
  }

  async function createAccount(username, accountRole, password, actor, initial = false) {
    if (typeof username !== 'string' || !/^[a-z][a-z0-9_.-]{2,39}$/.test(username) ||
        !Object.hasOwn(role, accountRole) || typeof password !== 'string' ||
        Buffer.byteLength(password) < 14 || Buffer.byteLength(password) > 256) {
      throw Error('Nom de compte, rôle ou longueur du mot de passe invalide.');
    }
    const salt = randomBytes(16);
    const hash = await derive(password, salt, 32, options);
    db.exec('BEGIN IMMEDIATE');
    try {
      if (initial && db.prepare('SELECT 1 FROM auth_accounts LIMIT 1').get()) {
        throw Error('Un compte existe déjà. Utilisez la gestion des comptes.');
      }
      const record = db.prepare('INSERT INTO auth_accounts(username,role,salt,password_hash) VALUES(?,?,?,?)')
        .run(username, accountRole, salt.toString('hex'), hash.toString('hex'));
      audit(actor, 'account.created:' + record.lastInsertRowid);
      db.exec('COMMIT');
      return { id: Number(record.lastInsertRowid), username, role: accountRole };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  async function login(username, password) {
    if (typeof username !== 'string' || username.length > 40 ||
        typeof password !== 'string' || Buffer.byteLength(password) > 256) return null;
    const account = db.prepare('SELECT * FROM auth_accounts WHERE username=?').get(username);
    const salt = account ? Buffer.from(account.salt, 'hex') : dummySalt;
    const calculated = await derive(password, salt, 32, options);
    if (!account || !timingSafeEqual(calculated, Buffer.from(account.password_hash, 'hex'))) {
      audit(null, 'session.refused');
      return null;
    }
    const token = randomBytes(32).toString('hex');
    db.prepare('DELETE FROM auth_sessions WHERE expires<=?').run(now());
    db.prepare('INSERT INTO auth_sessions(digest,account_id,expires) VALUES(?,?,?)')
      .run(digest(token), account.id, now() + lifetime * 1000);
    audit(account.id, 'session.created');
    return { token, account: { id: account.id, username: account.username, role: account.role } };
  }

  function current(req) {
    const key = sessionDigest(req);
    if (key) return db.prepare(`
      SELECT a.id,a.username,a.role FROM auth_sessions s
      JOIN auth_accounts a ON a.id=s.account_id WHERE s.digest=? AND s.expires>?
    `).get(key, now());
  }

  function logout(req, account = current(req)) {
    const key = sessionDigest(req);
    if (key) {
      db.prepare('DELETE FROM auth_sessions WHERE digest=?').run(key);
      if (account) audit(account.id, 'session.revoked');
    }
  }
  return { createAccount, login, current, logout, audit };
}

function cookie(value, maxAge = lifetime) {
  return 'edumind_session=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + maxAge;
}

module.exports = { createAuth, knownRoute, permits, cookie };
