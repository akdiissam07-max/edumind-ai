'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { plan, archiveBatch, readArchive, purgeArchive, expiredArchives } = require('./audit-retention');

function ensureSeparate(keyFile, directory) {
  const relative = path.relative(fs.realpathSync(directory), fs.realpathSync(keyFile));
  if (relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))) {
    throw Error('La clé doit être conservée hors du répertoire des archives.');
  }
}

function summary(archive) {
  return {
    archive_id: archive.archive_id, journal_id: archive.journal_id,
    archived_at: archive.archived_at, digest: archive.digest,
    first_id: archive.entries[0].id, last_id: archive.entries.at(-1).id,
    entry_count: archive.entries.length,
  };
}

function main(args) {
  const [command, target, confirmation, extra] = args;
  const usage = 'Usage : init-key | plan | archive <dossier> | verify <archive> | inspect <archive> | purge <archive> --confirm | expired';
  if (!['init-key','plan','archive','verify','inspect','purge','expired'].includes(command) || extra ||
      (command === 'purge' ? !target || confirmation !== '--confirm'
        : confirmation !== undefined || (['archive','verify','inspect'].includes(command) !== (target !== undefined)))) {
    throw Error(usage);
  }
  const needsKey = !['plan','expired'].includes(command);
  const keyFile = process.env.EXAMWATCH_AUDIT_KEY;
  if (needsKey && (!keyFile || !path.isAbsolute(keyFile) || path.basename(keyFile).toLowerCase() === 'auth-mfa.key')) {
    throw Error('EXAMWATCH_AUDIT_KEY doit désigner le chemin absolu de la clé dédiée au journal.');
  }
  if (command === 'init-key') {
    fs.writeFileSync(keyFile, randomBytes(32), { flag:'wx', mode:0o600 });
    return { key_created: true };
  }
  const key = needsKey ? fs.readFileSync(keyFile) : null;
  if (['verify','inspect','purge'].includes(command)) {
    ensureSeparate(keyFile, path.dirname(path.resolve(target)));
  }
  if (command === 'verify') return summary(readArchive(target,key));
  if (command === 'inspect') return readArchive(target,key);
  const directory = process.env.EXAMWATCH_DATA_DIR || path.join(__dirname, 'data');
  const filename = path.join(directory, 'examwatch.sqlite');
  if (!fs.statSync(filename).isFile()) throw Error('Base SQLite introuvable.');
  const db = new DatabaseSync(filename, { readOnly: command !== 'purge' });
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
    if (command === 'plan') return plan(db);
    if (command === 'expired') return { expired: expiredArchives(db) };
    if (command === 'archive') {
      ensureSeparate(keyFile, target);
      const file = archiveBatch(db, target, key);
      return file ? { file, ...summary(readArchive(file,key)) } : { file: null, entry_count: 0 };
    }
    return { purged_entries: purgeArchive(db,target,key) };
  } finally {
    db.close();
  }
}

try {
  console.log(JSON.stringify(main(process.argv.slice(2)), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
