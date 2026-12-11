'use strict';
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { PublicHttpError } = require('./http-errors');

const unavailable = () => new PublicHttpError(503, 'Détecteur vidéo local indisponible.');
const MAX_OUTPUT = 1000000;

function createCvBridge(env = process.env) {
  const python = env.EXAMWATCH_CV_PYTHON;
  const model = env.EXAMWATCH_CV_MODEL;
  const configured = () => [python, model].every(file => file && path.isAbsolute(file) && fs.existsSync(file));

  function run(frames, signal) {
    if (!configured()) throw unavailable();
    return new Promise((resolve, reject) => {
      const child = spawn(python, [path.join(__dirname, 'cv_worker.py')], {
        cwd: __dirname, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
        env: { ...env, OMP_NUM_THREADS: '2', OPENBLAS_NUM_THREADS: '2', MKL_NUM_THREADS: '2' },
      });
      let bytes = 0;
      let stopping = false;
      const chunks = [];
      function stop() {
        if (stopping) return;
        stopping = true;
        if (process.platform === 'win32' && child.pid && env.SystemRoot) {
          const terminate = spawn(path.join(env.SystemRoot, 'System32', 'taskkill.exe'),
            ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
          terminate.once('error', () => child.kill());
          terminate.once('exit', status => { if (status !== 0) child.kill(); });
        } else {
          child.kill('SIGKILL');
        }
      }
      const deadline = setTimeout(stop, 45000);
      signal.addEventListener('abort', stop, { once: true });
      if (signal.aborted) stop();
      child.stdin.on('error', () => stop());
      child.on('error', () => { stopping = true; });
      child.stdout.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > MAX_OUTPUT) stop();
        else if (!stopping) chunks.push(chunk);
      });
      child.once('close', code => {
        clearTimeout(deadline);
        signal.removeEventListener('abort', stop);
        if (stopping || code !== 0) return reject(unavailable());
        try {
          const response = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (response.ok && response.result?.schema_version === 1) return resolve(response.result);
          if ([400, 413].includes(response.status) && typeof response.error === 'string') {
            return reject(new PublicHttpError(response.status, response.error));
          }
        } catch {
          // The child may have stopped before writing a complete response.
        }
        reject(unavailable());
      });
      child.stdin.end(JSON.stringify({ frames }));
    });
  }

  return { configured, run };
}

module.exports = { createCvBridge };
