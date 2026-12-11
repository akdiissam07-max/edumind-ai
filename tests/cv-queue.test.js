'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createCvQueue } = require('../cv-queue');

const turn = () => new Promise(resolve => setImmediate(resolve));

test('limits admission, isolates owners and waits for cancellation before advancing', async () => {
  const runs = [];
  const queue = createCvQueue((frames, signal) => new Promise(resolve => {
    runs.push({ frames, signal, resolve });
  }));
  const persist = () => assert.fail('an aborted job must never persist');
  const first = queue.add(1, 10, ['a'], persist);
  const second = queue.add(2, 11, ['b'], () => ['saved']);
  assert.equal(queue.get(2, first.id), null);
  assert.equal(queue.get(1, first.id).status, 'running');
  assert.equal(queue.get(2, second.id).status, 'queued');
  assert.throws(() => queue.add(2, 12, [], persist), { status: 429 });
  queue.cancel(1, first.id);
  assert.equal(runs[0].signal.aborted, true);
  assert.equal(queue.get(1, first.id).status, 'cancelling');
  assert.equal(runs.length, 1);
  runs[0].resolve({ frames: [] });
  await turn();
  assert.equal(queue.get(1, first.id).status, 'cancelled');
  runs[1].resolve({ frames: [] });
  await turn();
  assert.deepEqual(queue.get(2, second.id).observation_ids, ['saved']);
});

test('cancel queued work without running it and evict expired results', async () => {
  let now = 0;
  let finish;
  const queue = createCvQueue(() => new Promise(resolve => { finish = resolve; }), () => now);
  const first = queue.add(1, 10, [], () => []);
  const second = queue.add(2, 11, [], () => assert.fail('cancelled'));
  const saved = queue.cancel(2, second.id);
  assert.equal(saved.status, 'cancelled');
  finish({ frames: [] });
  await turn();
  assert.equal(queue.get(1, first.id).status, 'completed');
  now += 300001;
  assert.equal(queue.get(2, second.id), null);
});
