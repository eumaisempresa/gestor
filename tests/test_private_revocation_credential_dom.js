const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { createClient } = require('../integrada/euplus-course-client.js');
const ROOT = path.join(__dirname, '..');
const TOKEN = 'a'.repeat(64);

function read(file) { return fs.readFileSync(path.join(ROOT, file), 'utf8'); }
function tick() { return new Promise((resolve) => setImmediate(resolve)); }

async function load() {
  const dom = new JSDOM('<!doctype html><p id="save-status"></p><button id="export-backup" hidden></button><button id="clear-data" hidden></button><section id="euplus-sync-root"></section><section id="euplus-legacy-recovery" hidden></section><main id="app" tabindex="-1"></main>', { url: 'https://trilhas.example/gestor/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  window.fetch = (url) => {
    const file = path.join(ROOT, String(url).replace('./', ''));
    return Promise.resolve({ ok: fs.existsSync(file), json: () => Promise.resolve(JSON.parse(fs.readFileSync(file, 'utf8'))) });
  };
  window.scrollTo = () => {};
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.EUPlusMF_CERTIFICATE_ENABLED = false;
  window.eval(read('progress.js'));
  window.eval(read('integrada/euplus-course-progress.js'));
  window.eval(read('app.js'));
  for (let i = 0; i < 30 && window.EUPlusFrontStagingBridge.getCourses().length !== 10; i += 1) await tick();
  window.location.hash = '#certificado/curso-01';
  window.dispatchEvent(new window.HashChangeEvent('hashchange'));
  await tick();
  return dom;
}

test('entrega privada fica fora do estado e pode ser usada no painel sem sessão', async () => {
  const dom = await load();
  try {
    const { window } = dom;
    assert.equal(window.EUPlusCertificateDelivery.receiveIssueResult({ issued: true, displayRevocationToken: TOKEN }), true);
    assert.match(window.document.body.textContent, /Revogar exibição pública/);
    assert.match(window.document.body.textContent, new RegExp(TOKEN));
    assert.equal(JSON.stringify(window.EUPlusFrontStagingBridge.getLearningState()).includes(TOKEN), false);
    let received = '';
    window.EUPlusCertificateRevocationClient = { revokeCertificateDisplayByToken: (value) => { received = value; return Promise.resolve({ revoked: true }); } };
    const input = window.document.getElementById('revocation-credential-input');
    input.value = TOKEN;
    [...window.document.querySelectorAll('button')].find((button) => button.textContent === 'Revogar exibição pública').click();
    await tick();
    assert.equal(received, TOKEN);
    assert.match(window.document.body.textContent, /Exibição pública revogada/);
  } finally { dom.window.close(); }
});

test('resposta sem credencial válida não é entregue nem exibida', async () => {
  const dom = await load();
  try {
    assert.equal(dom.window.EUPlusCertificateDelivery.receiveIssueResult({ issued: true, verificationCode: 'nao-segredo' }), false);
    assert.doesNotMatch(dom.window.document.body.textContent, /nao-segredo/);
  } finally { dom.window.close(); }
});

test('cliente real oferece revogação sem sessão e falha fechado com ponte desabilitada', async () => {
  const client = createClient({ frontId: 'gestor', enabled: false, consent: false });
  assert.equal(typeof client.revokeCertificateDisplayByToken, 'function');
  assert.equal(client.getSessionToken(), '');
  await assert.rejects(() => client.revokeCertificateDisplayByToken(TOKEN), /Sincronização desabilitada/);
  assert.equal(client.getSessionToken(), '');
});

test('contrato preserva gate explícito e não inclui credencial em exportação', () => {
  const config = read('euplus-mf-config.js');
  const app = read('app.js');
  assert.match(config, /EUPlusMF_CERTIFICATE_ENABLED\s*=\s*true/);
  assert.match(app, /getLearningState\(\)/);
  assert.match(app, /delete certificate\.displayRevocationToken/);
  assert.match(app, /EUPlusCertificateDelivery/);
  assert.doesNotMatch(app, /state\.certificates\[[^\]]+\]\s*=\s*[^;]*displayRevocationToken/);
});

test('emissão atrasada após troca de identidade não entrega credencial nem certificado', async () => {
  let releaseIssue;
  const dom = new JSDOM('<!doctype html><p id="save-status"></p><button id="export-backup" hidden></button><button id="clear-data" hidden></button><section id="euplus-sync-root"></section><section id="euplus-legacy-recovery" hidden></section><main id="app" tabindex="-1"></main>', { url: 'https://trilhas.example/gestor/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  window.fetch = (url) => {
    const file = path.join(ROOT, String(url).replace('./', ''));
    return Promise.resolve({ ok: fs.existsSync(file), json: () => Promise.resolve(JSON.parse(fs.readFileSync(file, 'utf8'))) });
  };
  window.scrollTo = () => {};
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.EUPlusMF_CERTIFICATE_ENABLED = true;
  window.EUPlusCertificateClient = {
    hasSession: () => true,
    setCertificateConsent: async (value) => ({ saved: true, certificateConsent: value, certificateIssueConsent: value }),
    setCertificateDisplayConsent: async (value) => ({ saved: true, certificateDisplayConsent: value, revocationTokens: [] }),
    getCourseCertificationStatus: async () => ({ courseId: 'curso-01', eligible: true, certificateConsent: true, finalAssessment: { submitted: true, complete: true, passed: true, score: 90 } }),
    issueCourseCertificate: async () => new Promise((resolve) => { releaseIssue = resolve; })
  };
  window.eval(read('progress.js'));
  window.eval(read('integrada/euplus-course-progress.js'));
  window.eval(read('app.js'));
  for (let i = 0; i < 30 && window.EUPlusFrontStagingBridge.getCourses().length !== 10; i += 1) await tick();
  try {
    window.dispatchEvent(new window.CustomEvent('euplus:access-mode-changed', { detail: { mode: 'account', frontId: 'gestor', identityKey: 'account-a' } }));
    window.location.hash = '#certificado/curso-01';
    window.dispatchEvent(new window.HashChangeEvent('hashchange'));
    await tick();
    const name = window.document.querySelector('input.text-input');
    name.value = 'Ana Silva';
    const consent = window.document.querySelector('input[type="checkbox"]');
    consent.checked = true;
    consent.dispatchEvent(new window.Event('change', { bubbles: true }));
    await tick();
    const issue = [...window.document.querySelectorAll('button')].find((button) => button.textContent === 'Emitir certificado');
    issue.click();
    await tick();
    assert.equal(typeof releaseIssue, 'function');
    window.dispatchEvent(new window.CustomEvent('euplus:access-mode-changed', { detail: { mode: 'account', frontId: 'gestor', identityKey: 'account-b' } }));
    releaseIssue({ issued: true, printedName: 'Ana Silva', verificationCode: 'stale', issuedAt: '2099-01-01T00:00:00Z', displayRevocationToken: TOKEN });
    await tick(); await tick();
    assert.equal(JSON.stringify(window.EUPlusFrontStagingBridge.getLearningState()).includes('stale'), false);
    assert.doesNotMatch(window.document.body.textContent, new RegExp(TOKEN));
    assert.equal(window.EUPlusCertificateDelivery.receiveIssueResult({ issued: true, displayRevocationToken: TOKEN }), false);
    window.dispatchEvent(new window.CustomEvent('euplus:access-mode-changed', { detail: { mode: 'temporary', frontId: 'gestor' } }));
    window.location.hash = '#certificado/curso-01';
    window.dispatchEvent(new window.HashChangeEvent('hashchange'));
    await tick();
    let received = '';
    window.EUPlusCertificateRevocationClient = { revokeCertificateDisplayByToken: (value) => { received = value; return Promise.resolve({ revoked: true }); } };
    const input = window.document.getElementById('revocation-credential-input');
    input.value = TOKEN;
    [...window.document.querySelectorAll('button')].find((button) => button.textContent === 'Revogar exibição pública').click();
    await tick();
    assert.equal(received, TOKEN);
  } finally { dom.window.close(); }
});
