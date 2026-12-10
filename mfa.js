'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHmac, randomBytes, createCipheriv, createDecipheriv, timingSafeEqual } = require('node:crypto');

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32(bytes) {
  let value = 0, bits = 0, output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      output += alphabet[(value >>> bits) & 31];
    }
  }
  if (bits) output += alphabet[(value << (5 - bits)) & 31];
  return output;
}

function totp(secret, step, digits = 6) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac('sha1', secret).update(counter).digest();
  const offset = hash[hash.length - 1] & 15;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits).padStart(digits, '0');
}

function matchingStep(secret, code, now, lastStep) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return;
  const step = Math.floor(now / 30_000);
  const submitted = Buffer.from(code);
  for (const candidate of [step, step - 1, step + 1]) {
    if (candidate >= 0 && candidate > lastStep &&
        timingSafeEqual(Buffer.from(totp(secret, candidate)), submitted)) return candidate;
  }
}

function readKey(directory, create = false) {
  const filename = path.join(directory, 'auth-mfa.key');
  if (create) {
    try {
      fs.writeFileSync(filename, randomBytes(32), { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  try {
    const key = fs.readFileSync(filename);
    if (key.length !== 32) throw Error('Clé MFA locale de taille invalide.');
    return key;
  } catch (error) {
    if (!create && error.code === 'ENOENT') return null;
    throw error;
  }
}

function seal(key, secret, accountId) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(String(accountId)));
  const ciphertext = Buffer.concat([cipher.update(secret), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString('hex');
}

function unseal(key, stored, accountId) {
  const bytes = Buffer.from(stored, 'hex');
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(String(accountId)));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
}

module.exports = { base32, totp, matchingStep, readKey, seal, unseal };
