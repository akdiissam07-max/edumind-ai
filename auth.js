const {PublicHttpError}=require('./http-errors');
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
const invitedRoles = [role.exam_manager, role.proctor, role.auditor];
const isUsername = value => typeof value === 'string' && /^[a-z][a-z0-9_.-]{2,39}$/.test(value);
const isPassword = value => typeof value === 'string' && Buffer.byteLength(value) >= 14 && Buffer.byteLength(value) <= 256;
const routes = new Map([
  ['GET /api/state', all],
  ['GET /api/audit', [...admins, role.auditor]],
  ['GET /api/auth/me', all],
  ['POST /api/auth/logout', all],
  ['POST /api/auth/revoke-sessions', all],
  ['GET /api/auth/accounts', [role.superadmin]],
  ['POST /api/auth/accounts', [role.superadmin]],
  ['POST /api/auth/accounts/update', [role.superadmin]],
  ['POST /api/auth/invitations', [role.superadmin]],
  ['POST /api/auth/password', all],
  ['POST /api/auth/assign', managers],
  ['GET /api/ml/status', [...admins, role.proctor]],
  ['POST /api/ml/sample', admins],
  ['POST /api/ml/train', admins],
  ['POST /api/ml/predict', reviewers],
  ['GET /api/cv/status', reviewers],
  ['GET /api/cv/jobs', reviewers],
  ['POST /api/cv/jobs', reviewers],
  ['POST /api/cv/cancel', reviewers],
  ['GET /api/cv/observations', reviewers],
  ['POST /api/cv/review', reviewers],
  ['POST /api/rooms', managers],
  ['POST /api/rooms/delete', admins],
  ['GET /api/subjects', managers],
  ['POST /api/subjects', managers],
  ['POST /api/subjects/update', managers],
  ['POST /api/subjects/archive', managers],
  ['POST /api/sessions', managers],
  ['POST /api/exams/update', managers],
  ['POST /api/exams/transition', managers],
  ['POST /api/exams/seat', managers],
  ['GET /api/exams/supervisors', managers],
  ['GET /api/students', managers],
  ['POST /api/students', managers],
  ['POST /api/students/import', managers],
  ['POST /api/students/update', managers],
  ['POST /api/students/delete', managers],
  ['POST /api/students/archive', managers],
  ['POST /api/students/restore', managers],
  ['GET /api/exams/registrations', managers],
  ['POST /api/exams/registrations', managers],
  ['POST /api/allocate', managers],
  ['GET /api/attendance.csv', [...managers, role.proctor]],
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
    CREATE TABLE IF NOT EXISTS auth_invitations(
      username TEXT PRIMARY KEY,
      role TEXT NOT NULL CHECK(role IN ('exam_manager','proctor','auditor')),
      code_digest TEXT NOT NULL UNIQUE,
      expires INTEGER NOT NULL,
      issuer_id INTEGER NOT NULL REFERENCES auth_accounts(id)
    );
    CREATE TABLE IF NOT EXISTS auth_account_state(
      account_id INTEGER PRIMARY KEY REFERENCES auth_accounts(id),
      enabled INTEGER NOT NULL CHECK(enabled IN (0,1))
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

  function insertAccount(username, accountRole, salt, hash, actor) {
    const record = db.prepare('INSERT INTO auth_accounts(username,role,salt,password_hash) VALUES(?,?,?,?)')
      .run(username, accountRole, salt.toString('hex'), hash.toString('hex'));
    const id = Number(record.lastInsertRowid);
    audit(actor, 'account.created:' + id);
    return { id, username, role: accountRole };
  }

  async function createAccount(username, accountRole, password, actor, initial = false, req = null) {
    if (!isUsername(username) || typeof accountRole !== 'string' || !Object.hasOwn(role, accountRole) ||
        !isPassword(password)) {
      throw new PublicHttpError(400,'Nom de compte, rôle ou longueur du mot de passe invalide.');
    }
    const salt = randomBytes(16);
    const hash = await derive(password, salt, 32, options);
    db.exec('BEGIN IMMEDIATE');
    try {
      if (initial && db.prepare('SELECT 1 FROM auth_accounts LIMIT 1').get()) {
        throw Error('Un compte existe déjà. Utilisez la gestion des comptes.');
      }
      if (req && current(req)?.role !== role.superadmin) {
        db.exec('ROLLBACK');
        return null;
      }
      const account = insertAccount(username, accountRole, salt, hash, actor);
      db.exec('COMMIT');
      return account;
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

  function createInvitation(req, { username, role: accountRole }) {
    const actor = current(req);
    if (actor?.role !== role.superadmin) throw new PublicHttpError(403, 'Accès refusé.');
    if (!isUsername(username) || !invitedRoles.includes(accountRole)) {
      throw new PublicHttpError(400, 'Identifiant ou rôle d’invitation invalide.');
    }
    if (db.prepare('SELECT 1 FROM auth_accounts WHERE username=?').get(username)) {
      throw new PublicHttpError(409, 'Un compte utilise déjà cet identifiant.');
    }
    const time = now();
    const expires = time + 24 * 3600 * 1000;
    const code = randomBytes(24).toString('base64url');
    return transaction(() => {
      db.prepare('DELETE FROM auth_invitations WHERE expires<=?').run(time);
      db.prepare(`
        INSERT INTO auth_invitations(username,role,code_digest,expires,issuer_id) VALUES(?,?,?,?,?)
        ON CONFLICT(username) DO UPDATE SET
          role=excluded.role,code_digest=excluded.code_digest,expires=excluded.expires,issuer_id=excluded.issuer_id
      `).run(username, accountRole, digest(code), expires, actor.id);
      audit(actor.id, 'invitation.issued:' + username);
      return { username, code, expires };
    });
  }

  const findInvitation = db.prepare(`
    SELECT i.username,i.role,i.issuer_id FROM auth_invitations i
    JOIN auth_accounts a ON a.id=i.issuer_id
    LEFT JOIN auth_account_state s ON s.account_id=a.id
    WHERE i.code_digest=? AND i.expires>? AND a.role='superadmin' AND COALESCE(s.enabled,1)=1
      AND NOT EXISTS (SELECT 1 FROM auth_accounts u WHERE u.username=i.username)
  `);
  const activating = new Set();
  const expiredInvitation = () => new PublicHttpError(400, 'Invitation invalide, expirée ou déjà utilisée.');

  async function acceptInvitation({ code, password }) {
    if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(code)) throw expiredInvitation();
    if (!isPassword(password)) throw new PublicHttpError(400, 'Choisissez un mot de passe de 14 à 256 octets.');
    const key = digest(code);
    if (activating.has(key) || !findInvitation.get(key, now())) throw expiredInvitation();
    activating.add(key);
    try {
      const salt = randomBytes(16);
      const hash = await derive(password, salt, 32, options);
      return transaction(() => {
        const invitation = findInvitation.get(key, now());
        if (!invitation) throw expiredInvitation();
        db.prepare('DELETE FROM auth_invitations WHERE code_digest=?').run(key);
        return insertAccount(invitation.username, invitation.role, salt, hash, invitation.issuer_id);
      });
    } finally {
      activating.delete(key);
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

  function listAccounts(after) {
    return db.prepare(`
      SELECT a.id,a.username,a.role,COALESCE(s.enabled,1) AS enabled,
             EXISTS(SELECT 1 FROM auth_mfa m WHERE m.account_id=a.id) AS mfa_enrolled
      FROM auth_accounts a LEFT JOIN auth_account_state s ON s.account_id=a.id
      WHERE a.id>? ORDER BY a.id LIMIT 101
    `).all(after).map(row => ({...row, enabled:Boolean(row.enabled), mfa_enrolled:Boolean(row.mfa_enrolled)}));
  }

  function updateAccount(req, id, changes) {
    if (!Number.isSafeInteger(id) || id <= 0 ||
        (!Object.hasOwn(changes,'role') && !Object.hasOwn(changes,'enabled')) ||
        (Object.hasOwn(changes,'role') && (typeof changes.role !== 'string' || !Object.hasOwn(role,changes.role))) ||
        (Object.hasOwn(changes,'enabled') && typeof changes.enabled !== 'boolean')) {
      return { status:400, error:'Compte, rôle ou état invalide' };
    }
    return transaction(() => {
      const actor = current(req);
      if (actor?.role !== role.superadmin) return { status:403, error:'Accès refusé' };
      const target = db.prepare(`
        SELECT a.role,COALESCE(s.enabled,1) AS enabled FROM auth_accounts a
        LEFT JOIN auth_account_state s ON s.account_id=a.id WHERE a.id=?
      `).get(id);
      if (!target) return {status:404,error:'Compte introuvable'};
      const nextRole = changes.role ?? target.role;
      const enabled = changes.enabled ?? Boolean(target.enabled);
      if (target.role===nextRole && Boolean(target.enabled)===enabled) return {status:200,changed:false};
      if (target.enabled && target.role===role.superadmin && (!enabled || nextRole!==role.superadmin)) {
        const others = db.prepare(`
          SELECT 1 FROM auth_accounts a LEFT JOIN auth_account_state s ON s.account_id=a.id
          WHERE a.role='superadmin' AND COALESCE(s.enabled,1)=1 AND a.id<>?
          AND EXISTS(SELECT 1 FROM auth_mfa m WHERE m.account_id=a.id) LIMIT 1
        `).get(id);
        if (!others) return {status:409,error:'Le dernier super administrateur actif avec MFA doit être conservé'};
      }
      db.prepare('UPDATE auth_accounts SET role=? WHERE id=?').run(nextRole,id);
      db.prepare(`
        INSERT INTO auth_account_state(account_id,enabled) VALUES(?,?)
        ON CONFLICT(account_id) DO UPDATE SET enabled=excluded.enabled
      `).run(id,Number(enabled));
      removeSessions(id);
      audit(actor.id,'account.permissions_changed:'+id+':'+nextRole+':'+Number(enabled));
      return {status:200,changed:true};
    });
  }

  async function changePassword(req, currentPassword, replacement) {
    if (typeof replacement !== 'string' || Buffer.byteLength(replacement)<14 ||
        Buffer.byteLength(replacement)>256 || typeof currentPassword!=='string' ||
        Buffer.byteLength(currentPassword)>256) return {status:400,error:'Mot de passe invalide'};
    const actor = current(req);
    if (!actor) return {status:401,error:'Connexion requise'};
    const previous = db.prepare('SELECT salt,password_hash FROM auth_accounts WHERE id=?').get(actor.id);
    const supplied = await derive(currentPassword,Buffer.from(previous.salt,'hex'),32,options);
    if (!timingSafeEqual(supplied,Buffer.from(previous.password_hash,'hex'))) {
      audit(actor.id,'account.password_change_refused');
      return {status:403,error:'Mot de passe actuel incorrect'};
    }
    if (replacement===currentPassword) return {status:400,error:'Choisissez un nouveau mot de passe'};
    const salt = randomBytes(16);
    const hash = await derive(replacement,salt,32,options);
    return transaction(() => {
      if (current(req)?.id!==actor.id) return {status:401,error:'Connexion requise'};
      const updated = db.prepare(`
        UPDATE auth_accounts SET salt=?,password_hash=? WHERE id=? AND password_hash=?
      `).run(salt.toString('hex'),hash.toString('hex'),actor.id,previous.password_hash);
      if (!updated.changes) return {status:401,error:'Connexion requise'};
      removeSessions(actor.id);
      audit(actor.id,'account.password_changed');
      return {status:200};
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
      if (db.prepare('SELECT enabled FROM auth_account_state WHERE account_id=?').get(account.id)?.enabled === 0) {
        audit(null,'session.refused');
        return null;
      }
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
      AND NOT EXISTS (SELECT 1 FROM auth_account_state state WHERE state.account_id=a.id AND state.enabled=0)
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
  return { createAccount, createInvitation, acceptInvitation, login, current, logout, audit, enrollMfa, recoverPassword, revokeSessions, listAccounts, updateAccount, changePassword };
}

function cookie(value, maxAge = lifetime, secure = false) {
  return 'edumind_session=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + maxAge + (secure ? '; Secure' : '');
}

module.exports = { createAuth, knownRoute, permits, cookie };
