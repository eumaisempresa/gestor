const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'integrada', 'euplus-course-client.js'), 'utf8');

test('cliente usa as rotas V22 confirmadas para cadastro e preferências', () => {
  // O contrato vigente distingue código de cadastro e código de login.
  assert.match(source, /requestRegistrationCode: 'mfRequestRegistrationCode'/);
  assert.match(source, /transport\.request\('mfRegisterAccount', \{ email: cleanEmail, code: cleanCode, profile: clean, saveProgressConsent, newsConsent: newsConsent === true \}\)/);
  assert.match(source, /transport\.request\('mfSetConsentPreferences', \{ sessionToken, saveProgressConsent, newsConsent \}\)/);
  assert.doesNotMatch(source, /mfSetContactMaterialsConsent|mfGetContactMaterialsConsent/);
});

test('payloads de progresso V22 não incluem consentimento extra', () => {
  assert.match(source, /Object\.assign\(base, \{ progress: whitelistProgress\(progress\) \}\)/);
  assert.match(source, /\{ sessionToken, frontId: settings\.frontId, expectedRevision: expectedRevision == null \? 0 : expectedRevision, state: cleanState \}/);
  assert.doesNotMatch(source, /mfSaveCourseProgress',[^\n]*consent/);
  assert.doesNotMatch(source, /mfSaveLearningState',[^\n]*consent/);
});

test('cadastro rejeita código que não tenha exatamente seis dígitos', () => {
  assert.match(source, /!\/\^\\d\{6\}\$\/.test\(cleanCode\)/);
});

test('saveProfile não inventa rota sem consentimento e a validação pública é somente leitura', () => {
  assert.match(source, /function saveProfile\(\) \{\n      return Promise\.reject\(new Error\('Atualização de perfil não está disponível nesta integração V22\.'\)\);\n    \}/);
  assert.doesNotMatch(source, /call\('mfSaveStudentProfile'/);
  const validation = fs.readFileSync(path.join(__dirname, '..', 'validacao', 'euplus-course-client.js'), 'utf8');
  assert.match(validation, /const VALIDATION_ACTION = 'mfValidateCourseCertificate'/);
  assert.match(validation, /if \(action !== VALIDATION_ACTION\)/);
  assert.doesNotMatch(validation, /saveProfile|saveCourseProgress|saveLearningState|issueCourseCertificate|mfConsentLearning|mfSaveStudentProfile|mfSaveCourseProgress|mfSaveLearningState|mfIssueCourseCertificate/);
});
