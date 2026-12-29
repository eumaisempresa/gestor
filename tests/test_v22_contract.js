const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'integrada', 'euplus-course-client.js'), 'utf8');

test('cliente usa as rotas V22 confirmadas para cadastro e preferências', () => {
  assert.match(source, /requestEmailCode: 'mfRequestRegistrationCode'/);
  assert.match(source, /transport\.request\('mfRegisterAccount', \{ email: cleanEmail, code: cleanCode, profile: clean, saveProgressConsent: true, newsConsent: newsConsent === true \}\)/);
  assert.match(source, /call\('mfSetConsentPreferences', \{ sessionToken, saveProgressConsent, newsConsent \}\)/);
  assert.doesNotMatch(source, /mfRequestEmailCode|mfSetContactMaterialsConsent|mfGetContactMaterialsConsent/);
});

test('payloads de progresso V22 não incluem consentimento extra', () => {
  assert.match(source, /Object\.assign\(base, \{ progress: whitelistProgress\(progress\) \}\)/);
  assert.match(source, /\{ sessionToken, frontId: settings\.frontId, expectedRevision: expectedRevision == null \? 0 : expectedRevision, state \}/);
  assert.doesNotMatch(source, /mfSaveCourseProgress',[^\n]*consent/);
  assert.doesNotMatch(source, /mfSaveLearningState',[^\n]*consent/);
});

test('cadastro rejeita código que não tenha exatamente seis dígitos', () => {
  assert.match(source, /!\/\^\\d\{6\}\$\/.test\(cleanCode\)/);
});
