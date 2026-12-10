const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { createBusinessAudit } = require('../business-audit');
const { archiveBatch, purgeArchive, readArchive, expiredArchives } = require('../audit-retention');

function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'edumind-retention-'));
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE auth_accounts(id INTEGER PRIMARY KEY); INSERT INTO auth_accounts VALUES (1)');
  const audit = createBusinessAudit(db);
  db.prepare("INSERT INTO business_audit VALUES (1,'2025-01-01T00:00:00.000Z',1,'admin','room.create','room',7,NULL,NULL,NULL)").run();
  const now = new Date('2026-01-01T00:00:00.000Z');
  const key = Buffer.alloc(32, 23);
  const actor = { id: 1, role: 'admin' };
  const dispose = () => {
    db.close();
    const filename = path.relative(fs.realpathSync(os.tmpdir()), fs.realpathSync(directory));
    assert.match(filename, /^edumind-retention-[a-z0-9]+$/i);
    fs.rmSync(directory, { recursive: true });
  };
  return { directory, db, audit, now, key, actor, dispose };
}

test('archives old rows only, then purges after verification and never reuses audit ids', () => {
  const f = fixture();
  try {
    f.audit.record(f.actor, 'room.create', () => ({id: 8}));
    const file = archiveBatch(f.db, f.directory, f.key, f.now);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS count FROM business_audit').get().count, 2);
    assert.equal(fs.readFileSync(file).includes(Buffer.from('room.create')), false);
    assert.deepEqual(readArchive(file, f.key).entries.map(row => row.id), [1]);
    assert.equal(purgeArchive(f.db, file, f.key, f.now), 1);
    assert.equal(purgeArchive(f.db, file, f.key, f.now), 0);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS count FROM business_audit').get().count, 1);
    assert.throws(() => f.db.exec('DELETE FROM business_audit'));
    const later = new Date('2030-01-01T00:00:00.000Z');
    assert.equal(expiredArchives(f.db, later).length, 1);
    const next = archiveBatch(f.db, f.directory, f.key, later);
    assert.equal(purgeArchive(f.db, next, f.key, later), 1);
    f.audit.record(f.actor, 'room.create', () => ({id: 9}));
    assert.equal(f.db.prepare('SELECT id FROM business_audit').get().id, 3);
  } finally { f.dispose(); }
});

test('wrong key, tampering and failures leave live rows and deletion guard intact', () => {
  const f = fixture();
  try {
    const file = archiveBatch(f.db, f.directory, f.key, f.now);
    assert.throws(() => purgeArchive(f.db, file, Buffer.alloc(32), f.now));
    const original = fs.readFileSync(file);
    const bad = Buffer.from(original);
    bad[bad.length - 2] ^= 1;
    fs.writeFileSync(file, bad);
    assert.throws(() => purgeArchive(f.db, file, f.key, f.now));
    fs.writeFileSync(file, original);
    f.db.exec("CREATE TRIGGER reject_manifest BEFORE INSERT ON audit_archives BEGIN SELECT RAISE(ABORT,'test rollback'); END");
    assert.throws(() => purgeArchive(f.db, file, f.key, f.now), /test rollback/);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS count FROM business_audit').get().count, 1);
    assert.throws(() => f.db.exec('DELETE FROM business_audit'));
  } finally { f.dispose(); }
});

test('CLI plans read-only, verifies, archives and purges only with explicit confirmation', () => {
  const { spawnSync } = require('node:child_process');
  const f = fixture();
  try {
    const dbPath = path.join(f.directory, 'examwatch.sqlite');
    const fileDb = new DatabaseSync(dbPath);
    fileDb.exec('CREATE TABLE auth_accounts(id INTEGER PRIMARY KEY); INSERT INTO auth_accounts VALUES (1)');
    createBusinessAudit(fileDb);
    fileDb.exec("INSERT INTO business_audit VALUES(1,'2000-01-01T00:00:00.000Z',1,'admin','room.create','room',7,NULL,NULL,NULL)");
    fileDb.close();
    const archives = path.join(f.directory, 'archives');
    fs.mkdirSync(archives);
    const env = { ...process.env, EXAMWATCH_DATA_DIR: f.directory,
      EXAMWATCH_AUDIT_KEY: path.join(f.directory, 'audit-archive.key') };
    const cli = (...args) => spawnSync(process.execPath, [path.join(__dirname,'..','audit-maintenance.js'), ...args],
      { env, encoding:'utf8' });
    const success = (...args) => {
      const result = cli(...args);
      assert.equal(result.status, 0, result.stderr);
      return JSON.parse(result.stdout);
    };
    assert.deepEqual(success('init-key'), {key_created:true});
    assert.notEqual(cli('init-key').status, 0);
    assert.equal(success('plan').entries, 1);
    const archive = success('archive', archives);
    assert.equal(success('plan').entries, 1);
    assert.equal(success('verify', archive.file).entry_count, 1);
    assert.equal(success('inspect', archive.file).entries[0].resource_id, 7);
    assert.notEqual(cli('purge', archive.file).status, 0);
    assert.equal(success('plan').entries, 1);
    assert.equal(success('purge', archive.file, '--confirm').purged_entries, 1);
    assert.equal(success('plan').entries, 0);
    assert.deepEqual(success('expired').expired, []);
  } finally { f.dispose(); }
});

test('an archive from another journal or past its lifetime cannot purge even matching rows', () => {
  const source = fixture();
  const other = fixture();
  try {
    const file = archiveBatch(source.db, source.directory, source.key, source.now);
    assert.throws(() => purgeArchive(other.db, file, source.key, source.now), /autre journal/);
    assert.throws(() => purgeArchive(source.db, file, source.key, new Date('2028-01-01T00:00:00.000Z')), /expiration/);
    for (const f of [source, other]) {
      assert.equal(f.db.prepare('SELECT COUNT(*) AS count FROM business_audit').get().count, 1);
      assert.equal(f.db.prepare('SELECT COUNT(*) AS count FROM audit_archives').get().count, 0);
    }
  } finally {
    other.dispose();
    source.dispose();
  }
});
