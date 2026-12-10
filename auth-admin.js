const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { createAuth } = require('./auth');
const { readKey } = require('./mfa');

async function readPassword() {
  if (process.stdin.isTTY) throw Error('Fournissez le mot de passe sur l’entrée standard.');
  let input = '';
  for await (const chunk of process.stdin.setEncoding('utf8')) {
    input += chunk;
    if (Buffer.byteLength(input) > 260) throw Error('Mot de passe trop long.');
  }
  return input.replace(/\r?\n$/, '');
}

async function main() {
  const [action, target, extra] = process.argv.slice(2);
  const enroll = action === '--enroll-mfa';
  const recover = action === '--recover-password';
  const username = enroll || recover ? target : action;
  if (!username || !/^[a-z][a-z0-9_.-]{2,39}$/.test(username) ||
      (enroll || recover ? extra !== undefined : target !== undefined)) {
    throw Error('Usage : node auth-admin.js [--enroll-mfa | --recover-password] nom');
  }
  const password = enroll ? null : await readPassword();
  const directory = process.env.EXAMWATCH_DATA_DIR || path.join(__dirname, 'data');
  fs.mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(path.join(directory, 'examwatch.sqlite'));
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
    const auth = createAuth(db, Date.now, () => readKey(directory, enroll));
    if (enroll) {
      process.stdout.write(auth.enrollMfa(username) + '\n');
    } else if (recover) {
      await auth.recoverPassword(username, password);
      console.log('Mot de passe remplacé et sessions révoquées.');
    } else {
      await auth.createAccount(username, 'superadmin', password, null, true);
      console.log('Premier compte créé. Inscrivez son MFA avant la connexion.');
    }
  } finally {
    db.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
