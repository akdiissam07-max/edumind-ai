'use strict';
const { randomUUID } = require('node:crypto');
const { PublicHttpError } = require('./http-errors');

function createCvQueue(run, now = Date.now) {
  const active = new Map();
  const history = new Map();
  const ready = [];
  let running;

  function prune() {
    for (const [id, job] of history) {
      if (job.expires <= now() || history.size > 32) history.delete(id);
    }
  }

  function view(job) {
    const { id, session_id, status, result, observation_ids, error } = job;
    return { id, session_id, status, result, observation_ids, error };
  }

  function finish(job, status) {
    job.status = status;
    job.frames = job.persist = undefined;
    active.delete(job.id);
    job.expires = now() + 300000;
    history.set(job.id, job);
    prune();
  }

  async function advance() {
    if (running || !ready.length) return;
    const job = ready.shift();
    running = job;
    job.status = 'running';
    const frames = job.frames;
    job.frames = undefined;
    try {
      const result = await run(frames, job.signal.signal);
      if (job.signal.signal.aborted) {
        finish(job, 'cancelled');
      } else {
        job.observation_ids = job.persist(job.id, result);
        job.result = result;
        finish(job, 'completed');
      }
    } catch (error) {
      if (job.signal.signal.aborted) {
        finish(job, 'cancelled');
      } else {
        job.error = error instanceof PublicHttpError ? error.message : 'Analyse vidéo indisponible.';
        finish(job, 'failed');
      }
    } finally {
      running = undefined;
      void advance();
    }
  }

  function find(owner, id) {
    prune();
    const job = active.get(id) ?? history.get(id);
    return job?.owner === owner ? job : null;
  }

  return {
    add(owner, session_id, frames, persist) {
      if (active.size >= 4 || [...active.values()].some(job => job.owner === owner)) {
        throw new PublicHttpError(429, 'File vidéo occupée. Réessayez après la fin du lot.');
      }
      const job = { id: randomUUID(), owner, session_id, frames, persist,
        status: 'queued', signal: new AbortController() };
      active.set(job.id, job);
      ready.push(job);
      void advance();
      return view(job);
    },
    get(owner, id) {
      const job = find(owner, id);
      return job && view(job);
    },
    cancel(owner, id) {
      const job = find(owner, id);
      if (!job) return null;
      if (job.status === 'queued') {
        ready.splice(ready.indexOf(job), 1);
        finish(job, 'cancelled');
      } else if (job.status === 'running') {
        job.status = 'cancelling';
        job.signal.abort();
      }
      return view(job);
    },
  };
}

module.exports = { createCvQueue };
