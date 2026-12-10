'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } = require('node:crypto');

const DAY = 86_400_000;
const HOT_DAYS = 90;
const ARCHIVE_DAYS = 365;
const BATCH = 1000;
const MAGIC = Buffer.from('EDUAUD1\n');
const MAX_SIZE = 2_000_000;
const DELETE_GUARD = `
  CREATE TRIGGER IF NOT EXISTS business_audit_no_delete
    BEFORE DELETE ON business_audit
    BEGIN SELECT RAISE(ABORT, 'Suppression du journal interdite'); END;
`;

function initializeRetention(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS audit_retention_control (
      id INTEGER PRIMARY KEY CHECK(id=1),
      journal_id TEXT NOT NULL,
      last_archived_id INTEGER NOT NULL
    );
    INSERT OR IGNORE INTO audit_retention_control VALUES (1,lower(hex(randomblob(16))),0);
    CREATE TABLE IF NOT EXISTS audit_archives (
      archive_id TEXT PRIMARY KEY,
      archive_digest TEXT NOT NULL,
      archived_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      purged_at TEXT NOT NULL,
      first_id INTEGER NOT NULL,
      last_id INTEGER NOT NULL,
      entry_count INTEGER NOT NULL
    );
    ${DELETE_GUARD}
  `);
}

function journalId(db) {
  return db.prepare('SELECT journal_id FROM audit_retention_control WHERE id=1').get().journal_id;
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function validateKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw Error('Clé d’archive AES de 32 octets requise.');
}

function cutoff(now) {
  return new Date(now.getTime() - HOT_DAYS * DAY).toISOString();
}

function plan(db, now = new Date()) {
  const before = cutoff(now);
  const { entries } = db.prepare('SELECT COUNT(*) AS entries FROM business_audit WHERE recorded_at < ?').get(before);
  return { before, entries, batch_size: BATCH };
}

function archiveBatch(db, directory, key, now = new Date()) {
  validateKey(key);
  const entries = db.prepare('SELECT * FROM business_audit WHERE recorded_at < ? ORDER BY id LIMIT ?')
    .all(cutoff(now), BATCH);
  if (!entries.length) return null;
  const archiveId = randomUUID();
  const document = { version: 1, journal_id: journalId(db), archive_id: archiveId,
    archived_at: now.toISOString(), entries };
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(MAGIC);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(document), 'utf8'), cipher.final()]);
  const contents = Buffer.concat([MAGIC, nonce, cipher.getAuthTag(), encrypted]);
  if (contents.length > MAX_SIZE) throw Error('Lot trop volumineux pour une archive.');
  const filename = path.join(directory, archiveId + '.eduaudit');
  const descriptor = fs.openSync(filename, 'wx', 0o600);
  try {
    fs.writeFileSync(descriptor, contents);
    fs.fsyncSync(descriptor);
  } finally {
    fs.closeSync(descriptor);
  }
  const verified = readArchive(filename, key);
  if (verified.digest !== sha256(contents)) throw Error('La copie archivée ne correspond pas au lot.');
  return filename;
}

function readArchive(filename, key) {
  validateKey(key);
  const stat = fs.statSync(filename);
  if (!stat.isFile() || stat.size > MAX_SIZE || stat.size <= MAGIC.length + 28) throw Error('Taille d’archive invalide.');
  const contents = fs.readFileSync(filename);
  if (contents.length !== stat.size || !contents.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw Error('Format d’archive invalide.');
  }
  const offset = MAGIC.length;
  const decipher = createDecipheriv('aes-256-gcm', key, contents.subarray(offset, offset + 12));
  decipher.setAAD(MAGIC);
  decipher.setAuthTag(contents.subarray(offset + 12, offset + 28));
  let document;
  try {
    document = JSON.parse(Buffer.concat([
      decipher.update(contents.subarray(offset + 28)), decipher.final()
    ]).toString('utf8'));
  } catch {
    throw Error('Archive altérée ou clé incorrecte.');
  }
  if (!document || document.version !== 1 ||
      !/^[a-f0-9]{32}$/.test(document.journal_id) ||
      !/^[a-f0-9-]{36}$/.test(document.archive_id) ||
      !isoDate(document.archived_at) || !Array.isArray(document.entries) ||
      !document.entries.length || document.entries.length > BATCH ||
      document.entries.some((row, i, rows) => !row || !Number.isSafeInteger(row.id) ||
        row.id <= (i ? rows[i - 1].id : 0) || !isoDate(row.recorded_at))) {
    throw Error('Manifeste d’archive invalide.');
  }
  return { ...document, digest: sha256(contents) };
}

function isoDate(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value;
}

function purgeArchive(db, filename, key, now = new Date()) {
  const archive = readArchive(filename, key);
  const expires = new Date(Date.parse(archive.archived_at) + ARCHIVE_DAYS * DAY).toISOString();
  db.exec('BEGIN IMMEDIATE');
  try {
    if (archive.journal_id !== journalId(db)) throw Error('L’archive appartient à un autre journal.');
    const prior = db.prepare('SELECT archive_digest FROM audit_archives WHERE archive_id=?').get(archive.archive_id);
    if (prior) {
      if (prior.archive_digest !== archive.digest) throw Error('Empreinte d’archive différente.');
      db.exec('COMMIT');
      return 0;
    }
    if (archive.archived_at > now.toISOString() || expires <= now.toISOString()) {
      throw Error('La date de création ou d’expiration de l’archive bloque la purge.');
    }
    const get = db.prepare('SELECT * FROM business_audit WHERE id = ?');
    const before = cutoff(now);
    for (const archived of archive.entries) {
      const row = get.get(archived.id);
      if (!row || row.recorded_at >= before || JSON.stringify(row) !== JSON.stringify(archived)) {
        throw Error('Une entrée diffère de la base ou n’est pas encore éligible à la purge.');
      }
    }
    // The write lock prevents other connections from modifying the table while
    // the guard is replaced. SQLite restores the guard if any step rolls back.
    db.exec('DROP TRIGGER business_audit_no_delete');
    const erase = db.prepare('DELETE FROM business_audit WHERE id=?');
    for (const row of archive.entries) erase.run(row.id);
    db.exec(DELETE_GUARD);
    const lastId = archive.entries.at(-1).id;
    db.prepare('UPDATE audit_retention_control SET last_archived_id=MAX(last_archived_id,?) WHERE id=1').run(lastId);
    db.prepare('INSERT INTO audit_archives VALUES (?,?,?,?,?,?,?,?)').run(
      archive.archive_id, archive.digest, archive.archived_at, expires,
      now.toISOString(), archive.entries[0].id, lastId, archive.entries.length
    );
    db.exec('COMMIT');
    return archive.entries.length;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function expiredArchives(db, now = new Date()) {
  return db.prepare('SELECT * FROM audit_archives WHERE expires_at <= ? ORDER BY expires_at,archive_id')
    .all(now.toISOString());
}

module.exports = { initializeRetention, plan, archiveBatch, readArchive, purgeArchive, expiredArchives };
