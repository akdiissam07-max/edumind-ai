'use strict';

function textCell(value) {
  // Spreadsheet programs may interpret a name as a formula.
  const literal = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + literal.replaceAll('"', '""') + '"';
}

function attendanceCsv(assignments) {
  const rows = ['Place;Nom;Prénom;Présence'];
  for (const { seat, first_name, last_name } of assignments) {
    rows.push([seat, textCell(last_name), textCell(first_name), ''].join(';'));
  }
  return '\uFEFF' + rows.join('\r\n') + '\r\n';
}

module.exports = { attendanceCsv };
