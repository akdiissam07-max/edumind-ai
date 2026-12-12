'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseHttpsOrigin } = require('./origins');

function main() {
  const [upstream, destination, ...extra] = process.argv.slice(2);
  if (!destination || extra.length) {
    throw new Error('Usage : node deployment/prepare-vercel.js https://serveur.ts.net chemin-sortie');
  }
  const proxy = parseHttpsOrigin(upstream, 'Adresse du tunnel');
  const output = path.resolve(destination);
  if (fs.existsSync(output)) throw new Error('Choisissez un dossier de sortie neuf.');
  const appFiles = path.join(__dirname, '..', 'public');
  const appAssets = fs.readdirSync(appFiles, { withFileTypes: true })
    .filter(file => file.isFile() && /^(index\.html|style\.css|[a-z-]+\.js)$/.test(file.name));
  const publicDirectory = path.join(output, 'public');
  fs.mkdirSync(publicDirectory, { recursive: true });
  for (const asset of appAssets) {
    fs.copyFileSync(path.join(appFiles, asset.name), path.join(publicDirectory, asset.name));
  }
  const configuration = {
    "$schema": "https://openapi.vercel.sh/vercel.json",
    framework: null,
    outputDirectory: 'public',
    rewrites: [{ source: '/api/:path*', destination: proxy.origin + '/api/:path*' }],
    headers: [{ source: '/(.*)', headers: [
      { key: 'Referrer-Policy', value: 'no-referrer' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
      { key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'" },
    ] }],
  };
  fs.writeFileSync(path.join(output, 'vercel.json'), JSON.stringify(configuration, null, 2) + '\n');
  console.log('Fichiers Vercel prêts dans ' + output);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
