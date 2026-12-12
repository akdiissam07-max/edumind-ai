'use strict';

function parseHttpsOrigin(value, setting) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(setting + ' exige une origine HTTPS complète.');
  }
  if (parsed.protocol !== 'https:' || value !== parsed.origin) {
    throw new Error(setting + ' exige une origine HTTPS sans chemin ni barre oblique finale.');
  }
  return parsed;
}

module.exports = { parseHttpsOrigin };
