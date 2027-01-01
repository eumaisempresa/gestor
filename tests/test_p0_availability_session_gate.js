const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const assessment = source.slice(source.indexOf('function renderAssessment'), source.indexOf('function privateCredentialPanel'));

test('Gestor consulta disponibilidade read-only antes do conteúdo e combina disponibilidade com sessão para iniciar', () => {
  assert.match(assessment, /getFinalAvailabilityReadOnly\(course\.course_id\)/);
  assert.ok(assessment.indexOf('getFinalAvailabilityReadOnly(course.course_id)') < assessment.indexOf('getFinalAssessment(course.course_id)'));
  assert.match(assessment, /availabilityConfirmed = true/);
  assert.match(assessment, /!availabilityConfirmed \|\| !hasValidSession\(\)/);
  assert.match(assessment, /if \(!hasValidSession\(\)\) throw new Error\('Prova oficial indisponível sem sessão autenticada/);
});
