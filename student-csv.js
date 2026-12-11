'use strict';

const { parse } = require('csv-parse/sync');
const { PublicHttpError } = require('./http-errors');

function parseStudentCsv(csv) {
  if (typeof csv !== 'string') throw new PublicHttpError(400, 'Un fichier CSV est requis.');
  if (Buffer.byteLength(csv) > 131072) throw new PublicHttpError(413, 'Le fichier CSV dépasse 128 Kio.');
  const firstLine = csv.split(/\r\n|\r|\n/).find(line => line.trim()) ?? '';
  const delimiter = firstLine.includes(';') ? ';' : ',';
  let records;
  try {
    records = parse(csv, { bom: true, delimiter, skip_empty_lines: true, trim: true });
  } catch {
    throw new PublicHttpError(400, 'Le CSV est mal formé. Vérifiez le séparateur et les guillemets.');
  }
  const [header = [], ...students] = records;
  const fields = header.map(value => value.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase());
  const firstName = fields.indexOf('prenom');
  const lastName = fields.indexOf('nom');
  const optional = { student_code: 'matricule', group_name: 'groupe', cohort: 'promotion' };
  const allowed = ['prenom', 'nom', ...Object.values(optional)];
  if (new Set(fields).size !== fields.length || fields.some(field => !allowed.includes(field)) ||
      firstName === -1 || lastName === -1) {
    throw new PublicHttpError(400, 'Le CSV doit contenir Prénom et Nom. Matricule, Groupe et Promotion sont facultatifs.');
  }
  if (students.length < 1 || students.length > 500) {
    throw new PublicHttpError(400, 'Le CSV doit contenir de 1 à 500 étudiants.');
  }
  return students.map(row => ({
    first_name: row[firstName],
    last_name: row[lastName],
    ...Object.fromEntries(Object.entries(optional)
      .filter(([, label]) => fields.includes(label))
      .map(([key, label]) => [key, row[fields.indexOf(label)]])),
  }));
}

module.exports = { parseStudentCsv };
