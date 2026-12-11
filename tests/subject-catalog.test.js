'use strict';

const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const { createSubjectCatalog } = require('../subject-catalog');

function fixture(context) {
  const db = new DatabaseSync(':memory:');
  context.after(() => db.close());
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE sessions(id INTEGER PRIMARY KEY, subject TEXT NOT NULL);
    INSERT INTO sessions(subject) VALUES('Matière historique');
  `);
  return { db, catalog: createSubjectCatalog(db) };
}

test('additive and repeatable migration preserves free-text exams and enforces the relation', context => {
  const { db } = fixture(context);
  createSubjectCatalog(db);
  assert.deepEqual({ ...db.prepare('SELECT * FROM sessions WHERE id=1').get() },
    { id: 1, subject: 'Matière historique', subject_id: null });
  assert.throws(() => db.prepare('UPDATE sessions SET subject_id=?').run(47), /FOREIGN KEY/i);
});

test('catalog maintains unique labels and filters archived rows', context => {
  const { catalog } = fixture(context);
  const physics = catalog.create({ name: ' Physique ' });
  const math = catalog.create({ name: ' Mathématiques ' });
  assert.deepEqual(catalog.list().map(row => row.name), ['Mathématiques', 'Physique']);
  assert.throws(() => catalog.create({ name: 'mathematiques' }), { status: 409 });
  assert.throws(() => catalog.update({ id: physics.id, name: 'MATHÉMATIQUES' }), { status: 409 });
  assert.equal(catalog.update({ id: math.id, name: ' Mathématiques ' }), null);
  assert.equal(catalog.archive({ id: math.id }).id, math.id);
  assert.equal(catalog.archive({ id: math.id }), null);
  assert.deepEqual(catalog.list().map(row => row.id), [physics.id]);
  assert.deepEqual(catalog.list(new URLSearchParams('status=archived')).map(row => row.id), [math.id]);
  assert.equal(catalog.list(new URLSearchParams('status=all')).length, 2);
  assert.throws(() => catalog.list(new URLSearchParams('status=active&status=all')), { status: 400 });
  assert.throws(() => catalog.update({ id: math.id, name: 'Maths' }), { status: 409 });
});

test('linked exams retain historical labels and archival only prevents new bindings', context => {
  const { db, catalog } = fixture(context);
  const subject = catalog.create({ name: 'Informatique initiale' });
  const bound = catalog.use(subject.id, 'Texte ignoré');
  assert.deepEqual(bound, { subject_id: subject.id, subject: 'Informatique initiale' });
  const row = db.prepare('INSERT INTO sessions(subject,subject_id) VALUES (?,?) RETURNING id')
    .get(bound.subject, bound.subject_id);
  catalog.update({ id: subject.id, name: 'Informatique générale' });
  assert.equal(catalog.use(subject.id).subject, 'Informatique générale');
  catalog.archive({ id: subject.id });
  assert.throws(() => catalog.use(subject.id), { status: 409 });
  assert.deepEqual({ ...db.prepare('SELECT subject,subject_id FROM sessions WHERE id=?').get(row.id) },
    { subject: 'Informatique initiale', subject_id: subject.id });
  assert.deepEqual(catalog.use(null, ' Ancienne voie '), { subject_id: null, subject: 'Ancienne voie' });
  assert.deepEqual(catalog.use(undefined, 'Libre'), { subject_id: null, subject: 'Libre' });
});

test('invalid input and unknown IDs return public errors; caller transaction rolls back', context => {
  const { db, catalog } = fixture(context);
  for (const invalid of ['', 11, 'x'.repeat(121), 'Ligne\nsuivante']) {
    assert.throws(() => catalog.create({ name: invalid }), { status: 400 });
  }
  assert.throws(() => catalog.use('1', 'Texte'), { status: 400 });
  assert.throws(() => catalog.use(777, 'Texte'), { status: 404 });
  assert.throws(() => catalog.use(null), { status: 400 });
  assert.throws(() => catalog.archive({ id: 777 }), { status: 404 });
  db.exec('BEGIN IMMEDIATE');
  catalog.create({ name: 'À annuler' });
  db.exec('ROLLBACK');
  assert.equal(catalog.list().length, 0);
});
