const assert = require('node:assert/strict');
const test = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { PublicHttpError, classifyError } = require('../http-errors');
const { createMlQuota, validateMlInput } = require('../ml-policy');

test('only explicit public messages are forwarded; internal details stay private', () => {
  assert.deepEqual(classifyError(new PublicHttpError(413, 'Corps trop volumineux')), {
    status: 413, message: 'Corps trop volumineux',
  });
  assert.deepEqual(classifyError(Error('C:\\secret\\config.txt')), {
    status: 500, message: 'Erreur interne du serveur',
  });
});

test('ML quotas are per account and operation and survive reinitialization', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE auth_accounts(id INTEGER PRIMARY KEY); INSERT INTO auth_accounts VALUES (1),(2)');
  let now = 1000;
  try {
    const quota = createMlQuota(db, () => now);
    for (let n=0;n<3;n++) assert.equal(quota.take(1,'train'), 0);
    const reopened = createMlQuota(db, () => now);
    assert.ok(reopened.take(1,'train') > 0);
    assert.equal(reopened.take(2,'train'), 0);
    assert.equal(reopened.take(1,'predict'), 0);
    now += 900000;
    assert.equal(reopened.take(1,'train'), 0);
  } finally {db.close();}
});

test('a prediction batch is rejected before invoking the worker', () => {
  assert.throws(() => validateMlInput('predict',{model:'cnn',frames:Array(31).fill({time:0,image:'aaaa'})}), PublicHttpError);
  assert.throws(() => validateMlInput('predict',{model:'cnn',frames:[{time:-1,image:'aaaa'}]}), PublicHttpError);
  assert.doesNotThrow(() => validateMlInput('predict',{model:'cnn',frames:[{time:0,image:'aaaa'}]}));
});
