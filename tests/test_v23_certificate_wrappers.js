const test = require('node:test');
const assert = require('node:assert/strict');
const { createClient } = require('../integrada/euplus-course-client.js');
const ATTEMPT = 'a'.repeat(64);

function resultFor(action, payload) {
  if (action === 'mfSetCertificateConsent') return { saved: true, certificateConsent: payload.consent, certificateIssueConsent: payload.consent };
  if (action === 'mfSetCertificateDisplayConsent') return { saved: true, certificateDisplayConsent: payload.consent, revocationTokens: payload.consent ? ['revoke-private'] : [] };
  if (action === 'mfGetCourseCertificationStatus') return { courseId: payload.courseId, eligible: true, certificateConsent: true, finalAssessment: { submitted: true, complete: true, passed: true, score: 85 } };
  if (action === 'mfStartFinalAssessment') return { started: true, attemptToken: ATTEMPT, expiresAt: '2099-01-01T00:00:00Z', mode: 'legacy_written', minTextChars: 150, minJustificationChars: 80 };
  if (action === 'mfSubmitFinalAssessment') return { submitted: true, replayed: false, score: 85, passed: true, feedback: 'Aprovada.', status: { submitted: true, complete: true, passed: true, score: 85 } };
  if (action === 'mfIssueCourseCertificate') return { issued: true, replayed: false, printedName: payload.printedName, verificationCode: 'TESTE-GESTOR-123', issuedAt: '2099-01-01T00:00:00Z', displayRevocationToken: 'revoke-private', operationalLink: 'https://private.example/operations' };
  return { error: 'unsupported-action' };
}

function bridge() {
  const messages = []; let listener;
  const response = { length: 0, postMessage(message, origin) { messages.push({ message, origin }); queueMicrotask(() => listener({ origin, source: response, data: { channel: 'euplus-course-v1', type: 'response', requestId: message.requestId, ok: true, result: resultFor(message.action, message.payload) } })); } };
  const hostWindow = { location: { href: 'https://trilhas.eumaisempresa.com.br/gestor/' }, addEventListener(type, fn) { if (type === 'message') listener = fn; }, removeEventListener() {} };
  const document = { createElement() { return { contentWindow: { length: 1, frames: [response] }, style: {}, setAttribute() {}, parentNode: null }; }, body: { appendChild(frame) { frame.parentNode = this; queueMicrotask(() => listener({ origin: 'https://bridge.test', source: response, data: { channel: 'euplus-course-v1', type: 'ready' } })); } }, documentElement: { appendChild() {} } };
  return { messages, hostWindow, document };
}

function make() {
  const b = bridge();
  const c = createClient({ enabled: true, bridgeUrl: 'https://script.google.com/macros/s/test/exec', bridgeOrigin: 'https://bridge.test', frontId: 'gestor', certificateEnabled: true, window: b.hostWindow, document: b.document });
  c.setOptIn(true);
  c.setSessionToken('private-session', { emailVerified: true });
  return { b, c };
}

test('wrappers V23 retornam respostas semânticas e enviam somente payloads de backend confirmados', async () => {
  const { b, c } = make();
  assert.deepEqual(await c.setCertificateConsent(true), { saved: true, certificateConsent: true, certificateIssueConsent: true });
  assert.deepEqual(await c.setCertificateDisplayConsent(true), { saved: true, certificateDisplayConsent: true, revocationTokens: ['revoke-private'] });
  assert.deepEqual(await c.getCourseCertificationStatus('curso-01'), { courseId: 'curso-01', eligible: true, certificateConsent: true, finalAssessment: { submitted: true, complete: true, passed: true, score: 85 } });
  assert.deepEqual(await c.startFinalAssessment('curso-01'), { started: true, attemptToken: ATTEMPT, expiresAt: '2099-01-01T00:00:00Z', mode: 'legacy_written', minTextChars: 150, minJustificationChars: 80 });
  assert.deepEqual(await c.submitFinalAssessment('curso-01', ATTEMPT, { text: 'x'.repeat(160), justification: 'y'.repeat(80), rubricSelections: [true, true, false] }), { submitted: true, replayed: false, score: 85, passed: true, feedback: 'Aprovada.', status: { submitted: true, complete: true, passed: true, score: 85 } });
  assert.deepEqual(await c.issueCourseCertificate('curso-01', 'Ana Silva', true), { issued: true, replayed: false, printedName: 'Ana Silva', verificationCode: 'TESTE-GESTOR-123', issuedAt: '2099-01-01T00:00:00Z', displayRevocationToken: 'revoke-private', operationalLink: 'https://private.example/operations' });
  assert.deepEqual(b.messages.map(({ message }) => ({ action: message.action, payload: message.payload })), [
    { action: 'mfSetCertificateConsent', payload: { sessionToken: 'private-session', consent: true } },
    { action: 'mfSetCertificateDisplayConsent', payload: { sessionToken: 'private-session', consent: true } },
    { action: 'mfGetCourseCertificationStatus', payload: { sessionToken: 'private-session', frontId: 'gestor', courseId: 'curso-01' } },
    { action: 'mfStartFinalAssessment', payload: { sessionToken: 'private-session', frontId: 'gestor', courseId: 'curso-01' } },
    { action: 'mfSubmitFinalAssessment', payload: { sessionToken: 'private-session', frontId: 'gestor', courseId: 'curso-01', attemptToken: ATTEMPT, text: 'x'.repeat(160), justification: 'y'.repeat(80), rubricSelections: [true, true, false] } },
    { action: 'mfIssueCourseCertificate', payload: { sessionToken: 'private-session', frontId: 'gestor', courseId: 'curso-01', printedName: 'Ana Silva' } },
  ]);
  assert.equal(c.getSessionToken(), 'private-session');
});

test('wrappers V23 rejeitam tentativa, campos inventados e seleções não booleanas antes da ponte', async () => {
  const { b, c } = make();
  await assert.rejects(c.submitFinalAssessment('curso-01', 'not-a-token', { text: 'x'.repeat(160) }), /attemptToken inválido/);
  await assert.rejects(c.submitFinalAssessment('curso-01', ATTEMPT, { question: 'inventada' }), /não permitido/);
  await assert.rejects(c.submitFinalAssessment('curso-01', ATTEMPT, { rubricSelections: [true, 1, false] }), /rubricSelections inválido/);
  assert.equal(b.messages.length, 0);
  assert.throws(() => c.getCourseCertificationStatus(''), /courseId obrigatório/);
});

test('wrapper V23 rejeita rubricScores não permitido e mantém token fora da fachada', async () => {
  const { b, c } = make();
  await assert.rejects(c.submitFinalAssessment('curso-01', ATTEMPT, { rubricScores: [7, 7, 7] }), /não permitido/);
  assert.equal(b.messages.length, 0);
  assert.equal(Object.hasOwn(c, 'attemptToken'), false);
  assert.equal(c.getSessionToken(), 'private-session');
});

test('fachada mantém gate de certificado explícito e não expõe sessão privada no adapter', () => {
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'euplus-sync-adapter.js'), 'utf8');
  assert.match(source, /EUPlusCertificateClient/);
  assert.match(source, /EUPlusMF_CERTIFICATE_ENABLED === true/);
  assert.doesNotMatch(source, /sessionToken\s*:/);
  assert.doesNotMatch(source, /getSessionToken\s*:/);
});
