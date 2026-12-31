const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const client = fs.readFileSync(path.join(root, 'integrada', 'euplus-course-client.js'), 'utf8');
const adapter = fs.readFileSync(path.join(root, 'euplus-sync-adapter.js'), 'utf8');
const progress = fs.readFileSync(path.join(root, 'progress.js'), 'utf8');

test('cliente permite somente as três RPCs oficiais e payloads aceitos', () => {
  assert.match(client, /'mfGetFinalAssessment'/);
  assert.match(client, /function getFinalAssessment\(courseId\)/);
  assert.match(client, /function startFinalAssessment\(courseId\)/);
  assert.match(client, /function submitFinalAssessment\(courseId, attemptToken, fields\)/);
  assert.match(client, /answerOptionIndexes/);
  assert.match(client, /rubricSelections/);
  assert.doesNotMatch(app, /mfCreate|mfRegisterFinal|assessment\/new/);
});

test('prova é vinculada a sessão autenticada e não ao gate de certificado', () => {
  assert.match(adapter, /root\.EUPlusAssessmentClient/);
  assert.match(adapter, /getFinalAssessment/);
  assert.match(adapter, /startFinalAssessment/);
  assert.match(adapter, /submitFinalAssessment/);
  assert.match(app, /client\.hasSession\(\)/);
  assert.match(app, /client\.getSessionToken\(\)/);
  assert.match(app, /attempt\.sessionToken/);
  assert.match(app, /expiresAt: started\.expiresAt/);
  assert.doesNotMatch(app, /EUPlusMF_CERTIFICATE_ENABLED === true && root\.EUPlusCertificateClient/);
});

test('conteúdo, correção e pontuação são oficiais; estado local não aprova', () => {
  assert.match(app, /client\.getFinalAssessment\(course\.course_id\)/);
  assert.match(app, /result\.submitted !== true/);
  assert.match(app, /result\.score/);
  assert.match(app, /result\.passed === true/);
  assert.match(app, /Nenhum novo envio automático/);
  assert.match(progress, /const assessment = false/);
  assert.match(progress, /const rubricScore = 0/);
});

test('controles permanecem desabilitados até início válido', () => {
  assert.match(app, /textArea\.disabled = true/);
  assert.match(app, /justificationArea\.disabled = true/);
  assert.match(app, /finish\.disabled = true/);
  assert.match(app, /started\.started !== true/);
  assert.match(app, /15 minutos/);
});
