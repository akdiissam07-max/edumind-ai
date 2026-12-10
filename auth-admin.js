const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { createAuth } = require('./auth');

async function main() {
  const username = process.argv[2];
  if (!username || process.stdin.isTTY) throw Error('Usage : fournir le mot de passe via stdin et le nom de compte en argument.');
  let input = '';
  for await (const chunk of process.stdin.setEncoding('utf8')) {
    input += chunk;
    if (Buffer.byteLength(input) > 260) throw Error('Mot de passe trop long.');
  }
  const directory = process.env.EXAMWATCH_DATA_DIR || path.join(__dirname, 'data');
  fs.mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(path.join(directory, 'examwatch.sqlite'));
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
    await createAuth(db).createAccount(username, 'superadmin', input.replace(/\r?\n$/, ''), null, true);
    console.log('Premier compte créé : ' + username);
  } finally {
    db.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
