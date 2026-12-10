const { randomBytes, createHash, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const { base32, matchingStep, seal, unseal } = require('./mfa');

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
  ['GET /api/audit', [...admins, role.auditor]],
  ['GET /api/auth/me', all],
  ['POST /api/auth/logout', all],
  ['POST /api/auth/revoke-sessions', all],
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

function createAuth(db, now = Date.now, getMfaKey = () => null) {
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
    CREATE TABLE IF NOT EXISTS auth_mfa(
      account_id INTEGER PRIMARY KEY REFERENCES auth_accounts(id),
      sealed_secret TEXT NOT NULL, last_step INTEGER NOT NULL DEFAULT -1
    );
    CREATE TABLE IF NOT EXISTS auth_mfa_sessions(
      digest TEXT PRIMARY KEY REFERENCES auth_sessions(digest) ON DELETE CASCADE
    );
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

  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function removeSessions(id) {
    db.prepare('DELETE FROM auth_sessions WHERE account_id=?').run(id);
  }

  function enrollMfa(username, secret = randomBytes(20)) {
    const key = getMfaKey();
    if (!key || !Buffer.isBuffer(secret) || secret.length !== 20) {
      throw Error('Clé ou secret MFA indisponible.');
    }
    return transaction(() => {
      const account = db.prepare('SELECT id,role FROM auth_accounts WHERE username=?').get(username);
      if (!account || !admins.includes(account.role)) throw Error('Compte administrateur introuvable.');
      db.prepare(`
        INSERT INTO auth_mfa(account_id,sealed_secret,last_step) VALUES(?,?,-1)
        ON CONFLICT(account_id) DO UPDATE SET sealed_secret=excluded.sealed_secret,last_step=-1
      `).run(account.id, seal(key, secret, account.id));
      removeSessions(account.id);
      audit(account.id, 'mfa.enrolled.offline');
      return base32(secret);
    });
  }

  async function recoverPassword(username, password) {
    if (typeof password !== 'string' || Buffer.byteLength(password) < 14 || Buffer.byteLength(password) > 256) {
      throw Error('Le mot de passe doit comporter entre 14 et 256 octets.');
    }
    const salt = randomBytes(16);
    const hash = await derive(password, salt, 32, options);
    return transaction(() => {
      const account = db.prepare('SELECT id FROM auth_accounts WHERE username=?').get(username);
      if (!account) throw Error('Compte introuvable.');
      db.prepare('UPDATE auth_accounts SET salt=?,password_hash=? WHERE id=?')
        .run(salt.toString('hex'), hash.toString('hex'), account.id);
      removeSessions(account.id);
      audit(account.id, 'account.password_recovered.offline');
    });
  }

  function revokeSessions(actor, id, req) {
    if (!actor || !Number.isSafeInteger(id) || id <= 0 ||
        (actor.id !== id && actor.role !== role.superadmin)) return false;
    return transaction(() => {
      // Recheck the caller inside the same transaction for HTTP requests.
      if (req && current(req)?.id !== actor.id) return false;
      if (!db.prepare('SELECT 1 FROM auth_accounts WHERE id=?').get(id)) return false;
      removeSessions(id);
      audit(actor.id, 'sessions.revoked:' + id);
      return true;
    });
  }

  async function login(username, password, otp) {
    if (typeof username !== 'string' || username.length > 40 ||
        typeof password !== 'string' || Buffer.byteLength(password) > 256) return null;
    const account = db.prepare('SELECT * FROM auth_accounts WHERE username=?').get(username);
    const salt = account ? Buffer.from(account.salt, 'hex') : dummySalt;
    const calculated = await derive(password, salt, 32, options);
    if (!account || !timingSafeEqual(calculated, Buffer.from(account.password_hash, 'hex'))) {
      audit(null, 'session.refused');
      return null;
    }
    return transaction(() => {
      const latest = db.prepare('SELECT password_hash,role FROM auth_accounts WHERE id=?').get(account.id);
      if (latest?.password_hash !== account.password_hash || latest.role !== account.role) return null;
      const privileged = admins.includes(account.role);
      const time = now();
      if (privileged) {
        const enrolled = db.prepare('SELECT sealed_secret,last_step FROM auth_mfa WHERE account_id=?').get(account.id);
        let step;
        try {
          const key = enrolled && getMfaKey();
          if (key) step = matchingStep(unseal(key, enrolled.sealed_secret, account.id), otp, time, enrolled.last_step);
        } catch {
          // Invalid or missing local key fails closed with the same response as bad credentials.
        }
        if (step === undefined) {
          audit(account.id, 'session.mfa_refused');
          return null;
        }
        db.prepare('UPDATE auth_mfa SET last_step=? WHERE account_id=?').run(step, account.id);
      }
      const token = randomBytes(32).toString('hex');
      const key = digest(token);
      db.prepare('DELETE FROM auth_sessions WHERE expires<=?').run(time);
      db.prepare('INSERT INTO auth_sessions(digest,account_id,expires) VALUES(?,?,?)')
        .run(key, account.id, time + lifetime * 1000);
      if (privileged) db.prepare('INSERT INTO auth_mfa_sessions(digest) VALUES(?)').run(key);
      audit(account.id, 'session.created');
      return { token, account: { id: account.id, username: account.username, role: account.role } };
    });
  }

  function current(req) {
    const key = sessionDigest(req);
    if (key) return db.prepare(`
      SELECT a.id,a.username,a.role FROM auth_sessions s
      JOIN auth_accounts a ON a.id=s.account_id WHERE s.digest=? AND s.expires>?
      AND (a.role NOT IN ('admin','superadmin') OR EXISTS (
        SELECT 1 FROM auth_mfa_sessions verified WHERE verified.digest=s.digest
      ))
    `).get(key, now());
  }

  function logout(req, account = current(req)) {
    const key = sessionDigest(req);
    if (key) {
      db.prepare('DELETE FROM auth_sessions WHERE digest=?').run(key);
      if (account) audit(account.id, 'session.revoked');
    }
  }
  return { createAccount, login, current, logout, audit, enrollMfa, recoverPassword, revokeSessions };
}

function cookie(value, maxAge = lifetime) {
  return 'edumind_session=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + maxAge;
}

module.exports = { createAuth, knownRoute, permits, cookie };
