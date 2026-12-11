const assert = require('node:assert/strict');
const { chromium } = require(process.env.EXAMWATCH_PLAYWRIGHT || 'playwright-core');
const { execFileSync, spawn } = require('node:child_process');
const { mkdtempSync, rmSync, realpathSync } = require('node:fs');
const { once } = require('node:events');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { totp } = require('../mfa');

const root = path.resolve(__dirname, '..');
const username = 'browser-fixture';
const password = 'temporary browser fixture password only';

function decodeBase32(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let accumulator = 0, bits = 0;
  const bytes = [];
  for (const character of secret) {
    accumulator = (accumulator << 5) | alphabet.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((accumulator >>> bits) & 255);
    }
  }
  return Buffer.from(bytes);
}

async function run() {
  const socket = net.createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const data = mkdtempSync(path.join(os.tmpdir(), 'edumind-browser-'));
  const env = { ...process.env, PORT: String(port), EXAMWATCH_DATA_DIR: data };
  const base = 'http://127.0.0.1:' + port;
  let server, browser;
  try {
    execFileSync(process.execPath, ['auth-admin.js', username], { cwd: root, env, input: password });
    const encoded = execFileSync(process.execPath, ['auth-admin.js', '--enroll-mfa', username],
      { cwd: root, env, encoding: 'utf8' }).trim();
    assert.match(encoded, /^[A-Z2-7]{32}$/);
    const seed = decodeBase32(encoded);
    server = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
    let ready = false;
    for (let attempt = 0; attempt < 100 && !ready; attempt++) {
      if (server.exitCode !== null) throw Error('Le serveur temporaire a quitté.');
      try { ready = (await fetch(base + '/api/auth/me')).status === 401; } catch {}
      if (!ready) await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal(ready, true);
    browser = await chromium.launch({ executablePath: process.env.EXAMWATCH_CHROME,
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base);
    await page.getByRole('heading', { name: 'Connexion à EduMind AI' }).waitFor();
    const otp = page.getByLabel('Code MFA administrateur');
    assert.equal(await otp.getAttribute('autocomplete'), 'one-time-code');
    async function submit(code, submittedPassword = password) {
      await page.getByLabel('Compte', { exact: true }).fill(username);
      await page.getByLabel('Mot de passe', { exact: true }).fill(submittedPassword);
      await otp.fill(code);
      const response = page.waitForResponse(result => result.url() === base + '/api/auth/login');
      await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
      return (await response).status();
    }
    assert.equal(await submit(''), 401, 'le mot de passe seul ne suffit pas');
    await page.getByText('Identifiants invalides').waitFor();
    const step = Math.floor(Date.now() / 30000);
    const validCodes = new Set([step - 1, step, step + 1, step + 2].map(n => totp(seed, n)));
    const invalid = Array.from({length: 5}, (_, n) => String(n).padStart(6, '0')).find(n => !validCodes.has(n));
    assert.equal(await submit(invalid), 401);
    const validStep = Math.floor(Date.now() / 30000);
    const valid = totp(seed, validStep);
    assert.equal(await submit(valid, 'mot de passe fictif incorrect'), 401);
    assert.equal(await submit(valid), 200);
    await page.getByRole('button', { name: 'Salles & réservations' }).waitFor();
    const session = (await context.cookies()).find(item => item.name === 'edumind_session');
    assert.ok(session?.httpOnly && session.sameSite === 'Strict');
    assert.equal((await context.request.get(base + '/api/state')).status(), 200);
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Fermer toutes mes sessions' }).click();
    await page.getByRole('heading', { name: 'Connexion à EduMind AI' }).waitFor();
    assert.equal((await context.request.get(base + '/api/state')).status(), 401);
    assert.equal(await submit(valid), 401, 'un code utilisé ne doit pas être accepté de nouveau');
    const freshStep = Math.max(Math.floor(Date.now() / 30000), validStep + 1);
    const fresh = totp(seed, freshStep);
    assert.equal(await submit(fresh), 200);
    await require('./browser_audit.cjs')(page, base);
    await require('./browser_students.cjs')(page, base);
    await require('./browser_exams.cjs')(page, base);
    await require('./browser_vision.cjs')(page);
    await require('./browser_live_vision.cjs')(page, base, data);
    await page.getByRole('button', { name: 'Tableau de bord', exact: true }).click();
    const dashboard = page.locator('.dashboard');
    const completed = dashboard.locator('dl > div').filter({ hasText: 'Examens terminés' });
    await completed.getByText('1', { exact: true }).waitFor();
    const dark = page.getByRole('button', { name: 'Mode sombre' });
    await dark.click();
    assert.equal(await dark.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === window.innerWidth), true);
    await page.reload();
    await dark.waitFor();
    assert.equal(await dark.getAttribute('aria-pressed'), 'true');
    await dark.click();
    await page.setViewportSize({ width: 1280, height: 720 });
    console.log('PASS Chrome : tableau de bord, indicateur réel, thème persistant et écran étroit.');
    await require('./browser_subjects.cjs')(page, base);
    await require('./browser_accounts.cjs')(page, browser, base, data);
    await page.getByRole('button', { name: 'Se déconnecter', exact: true }).click();
    await page.getByRole('heading', { name: 'Connexion à EduMind AI' }).waitFor();
    assert.equal((await context.request.get(base + '/api/state')).status(), 401);
    assert.deepEqual(errors, []);
    console.log('PASS Chrome : écran MFA, trois refus, connexion, cookie, révocation et rejet du rejeu.');
  } finally {
    if (browser) await browser.close();
    if (server?.exitCode === null) {
      const exit = once(server, 'exit');
      server.kill();
      await exit;
    }
    const temporaryRoot = realpathSync(os.tmpdir());
    const relative = path.relative(temporaryRoot, realpathSync(data));
    assert.match(relative, /^edumind-browser-[a-z0-9]+$/i);
    rmSync(data, { recursive: true });
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
