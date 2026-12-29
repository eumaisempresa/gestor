const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(ROOT, 'integrada', 'euplus-course-client.js'), 'utf8');
const config = fs.readFileSync(path.join(ROOT, 'euplus-mf-config.js'), 'utf8');
const adapter = fs.readFileSync(path.join(ROOT, 'euplus-sync-adapter.js'), 'utf8');
const clientApi = require('../integrada/euplus-course-client.js');

function client(options = {}) {
  return clientApi.createClient({ enabled: false, frontId: 'gestor', ...options });
}

async function rejected(promise, message) {
  await assert.rejects(promise, new RegExp(message));
}

test('configuração real mantém certificado explicitamente desabilitado e adapter não ativa por ausência', () => {
  assert.match(config, /EUPlusMF_CERTIFICATE_ENABLED\s*=\s*false/);
  assert.match(adapter, /certificateEnabled:\s*root\.EUPlusMF_CERTIFICATE_ENABLED\s*===\s*true/);
  assert.match(source, /certificateEnabled:\s*false/);
});

test('flag falsa ou ausente rejeita antes de qualquer RPC', async () => {
  const disabled = client();
  disabled.setOptIn(true);
  await rejected(disabled.issueCourseCertificate('curso-01', 'Ana Silva', true), 'indisponível');
  const explicitlyFalse = client({ certificateEnabled: false });
  explicitlyFalse.setOptIn(true);
  await rejected(explicitlyFalse.issueCourseCertificate('curso-01', 'Ana Silva', true), 'indisponível');
});

test('convidado, sessão não registrada e consentimento ausente permanecem bloqueados sem emissão', () => {
  assert.match(source, /function issueGuestCourseCertificate\(\) \{[\s\S]*Cadastro autenticado necessário/);
  assert.match(source, /if \(!sessionToken \|\| !accountState \|\| accountState\.emailVerified !== true\)/);
  assert.match(source, /if \(certificateConsent !== true\)/);
});

test('emissão habilitada envia somente identidade, curso e consentimento, sem progresso ou nota', () => {
  assert.match(source, /settings\.certificateEnabled !== true/);
  assert.match(source, /Object\.assign\(coursePayload\(courseId\), \{ printedName: fullName \}\)/);
  assert.doesNotMatch(source, /printedName: fullName, certificateConsent/);
  assert.doesNotMatch(source, /saveCourseProgress\(courseId, clean\)/);
  assert.doesNotMatch(source, /progress: clean/);
  assert.doesNotMatch(source, /certificateEvidenceComplete/);
});

test('curso inválido, nome incompleto e consentimento explícito são precondições independentes', async () => {
  const c = client({ certificateEnabled: true });
  c.setOptIn(true);
  c.setSessionToken('session', { emailVerified: true });
  await rejected(c.issueCourseCertificate('', 'Ana Silva', true), 'courseId');
  await rejected(c.issueCourseCertificate('curso-01', 'Ana', true), 'nome completo');
  await rejected(c.issueCourseCertificate('curso-01', 'Ana Silva', false), 'Consentimento explícito');
});

test('interface separa aceite dos termos de exibição pública e não simula persistência V23', () => {
  const app = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  assert.match(app, /data-certificate-terms-consent/);
  assert.match(app, /data-certificate-display-consent/);
  assert.match(app, /opcional para exibição pública/);
  assert.match(app, /displayRevocationToken/);
  assert.match(app, /avaliação final oficial/);
  assert.match(app, /issued\.issued !== true/);
  assert.match(app, /issued\.verificationCode/);
  assert.doesNotMatch(app, /issued\.serial/);
  assert.match(source, /startFinalAssessment|submitFinalAssessment|setCertificateConsent|setCertificateDisplayConsent|getCourseCertificationStatus/);
});

test('recusa, falha de persistência e ausência de V23 não são convertidas em sucesso local', async () => {
  const app = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  const disabled = client();
  disabled.setOptIn(true);
  await rejected(disabled.issueCourseCertificate('curso-01', 'Ana Silva', true), 'indisponível');
  assert.match(app, /paper\.classList\.add\('hidden'\)/);
  assert.match(app, /Nada foi emitido|nada foi emitido/);
  assert.match(app, /submitted !== true|submitted\.submitted !== true/);
  assert.doesNotMatch(app, /preparedInvitation/);
  assert.match(source, /mfSetCertificateConsent|mfSetCertificateDisplayConsent|mfGetCourseCertificationStatus|mfStartFinalAssessment|mfSubmitFinalAssessment/);
});

test('consentimento público começa desmarcado, é separado e não é pré-requisito oculto de emissão', () => {
  const app = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  assert.match(app, /consent\.checked = false/);
  assert.match(app, /displayConsent\.checked = false/);
  assert.match(app, /data-certificate-terms-consent/);
  assert.match(app, /data-certificate-display-consent/);
  assert.match(app, /if \(!consent\.checked\)/);
  assert.doesNotMatch(app, /if \(!consent\.checked \|\| !displayConsent\.checked\)/);
});

test('elegibilidade exige cadastro autenticado e aceite explícito, sem confiar no estado local', async () => {
  const missingAccount = client({ certificateEnabled: true });
  missingAccount.setOptIn(true);
  await rejected(missingAccount.issueCourseCertificate('curso-01', 'Ana Silva', true), 'Cadastro autenticado');
  const unverified = client({ certificateEnabled: true });
  unverified.setOptIn(true);
  unverified.setSessionToken('session', { emailVerified: false });
  await rejected(unverified.issueCourseCertificate('curso-01', 'Ana Silva', true), 'Cadastro autenticado');
  const missingConsent = client({ certificateEnabled: true });
  missingConsent.setOptIn(true);
  missingConsent.setSessionToken('session', { emailVerified: true });
  await rejected(missingConsent.issueCourseCertificate('curso-01', 'Ana Silva', false), 'Consentimento explícito');
});

test('resposta manipulada ou genérica da ponte não é aceita como resposta positiva', () => {
  assert.match(source, /if \(data\.ok === true\) item\.resolve\(data\.result\)/);
  assert.match(source, /else item\.reject\(new Error\(cleanString\(data\.error && data\.error\.message \|\| data\.error/);
  assert.doesNotMatch(source, /item\.resolve\(data\.result \|\| \{\}/);
  assert.doesNotMatch(source, /item\.resolve\(\{\s*success:\s*true/);
});
