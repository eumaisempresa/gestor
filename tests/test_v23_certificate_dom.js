const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const tick = () => new Promise((resolve) => setImmediate(resolve));
const deferred = () => { let resolve; let reject; const promise = new Promise((r, j) => { resolve = r; reject = j; }); return { promise, resolve, reject }; };
const courseId = 'curso-01';
const state = { modules: {}, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} };
const DISPLAY_TOKEN = 'd'.repeat(64);
const issueResponse = { issued: true, replayed: false, printedName: 'Pessoa Exemplo', verificationCode: 'TESTE-GESTOR-123', issuedAt: '2099-01-01T00:00:00Z', displayRevocationToken: DISPLAY_TOKEN, operationalLink: 'https://private.example/operations' };

function fetchFixture(url) {
  const pathName = new URL(String(url), 'https://trilhas.example/gestor/').pathname.replace(/^\/gestor\//, '');
  const file = path.join(ROOT, pathName);
  const exists = fs.existsSync(file);
  return Promise.resolve({ ok: exists, status: exists ? 200 : 404, json: async () => JSON.parse(fs.readFileSync(file, 'utf8')) });
}

function makeClient(calls, overrides = {}) {
  return {
    hasSession: () => true,
    setCertificateConsent: async (value) => { calls.push(['issue-consent', value]); return overrides.issueConsent ? overrides.issueConsent(value) : { saved: true, certificateConsent: value, certificateIssueConsent: value }; },
    setCertificateDisplayConsent: async (value) => { calls.push(['display-consent', value]); return overrides.displayConsent ? overrides.displayConsent(value) : { saved: true, certificateDisplayConsent: value, revocationTokens: value ? [DISPLAY_TOKEN] : [] }; },
    getCourseCertificationStatus: async (id) => { calls.push(['status', id]); return overrides.status || { courseId: id, eligible: true, certificateConsent: true, finalAssessment: { submitted: true, complete: true, passed: true, score: 85 } }; },
    issueCourseCertificate: async (id, name) => { calls.push(['issue', id, name]); return overrides.issue || issueResponse; },
  };
}

async function setup(overrides = {}) {
  const dom = new JSDOM('<!doctype html><p id="save-status"></p><button id="export-backup" hidden></button><button id="clear-data" hidden></button><section id="euplus-sync-root"></section><section id="euplus-legacy-recovery" hidden></section><main id="app" tabindex="-1"></main>', { url: 'https://trilhas.example/gestor/', runScripts: 'outside-only' });
  const win = dom.window;
  win.fetch = fetchFixture;
  win.scrollTo = () => {};
  win.HTMLElement.prototype.scrollIntoView = () => {};
  win.print = () => {};
  win.confirm = () => true;
  win.EUPlusMF_CERTIFICATE_ENABLED = true;
  const calls = [];
  win.EUPlusCertificateClient = makeClient(calls, overrides);
  win.eval(read('progress.js'));
  win.eval(read('integrada/euplus-course-progress.js'));
  win.eval(read('app.js'));
  for (let index = 0; index < 50 && win.EUPlusFrontStagingBridge.getCourses().length !== 10; index += 1) await tick();
  assert.equal(win.EUPlusFrontStagingBridge.getCourses().length, 10);
  assert.equal(win.EUPlusFrontStagingBridge.replaceLearningState(state), true);
  win.location.hash = `#certificado/${courseId}`;
  win.dispatchEvent(new win.HashChangeEvent('hashchange'));
  await tick(); await tick();
  return { dom, win, calls };
}

async function issueWithConsent(win) {
  const name = win.document.querySelector(`#certificate-name-${courseId}`);
  name.value = 'Pessoa Exemplo';
  name.dispatchEvent(new win.Event('input', { bubbles: true }));
  const consent = win.document.querySelector('[data-certificate-terms-consent]');
  consent.checked = true;
  consent.dispatchEvent(new win.Event('change', { bubbles: true }));
  await tick(); await tick();
  win.document.querySelector('.certificate-wrap button.button-primary').click();
  await tick(); await tick(); await tick();
}

test('DOM Gestor mantém Emitir desabilitado até nome completo e aceite explícito confirmado', async () => {
  const { dom, win } = await setup();
  const issue = win.document.querySelector('.certificate-wrap button.button-primary');
  const name = win.document.querySelector(`#certificate-name-${courseId}`);
  const consent = win.document.querySelector('[data-certificate-terms-consent]');
  assert.equal(issue.disabled, true);
  name.value = 'Pessoa';
  name.dispatchEvent(new win.Event('input', { bubbles: true }));
  assert.equal(issue.disabled, true);
  name.value = 'Pessoa Exemplo';
  name.dispatchEvent(new win.Event('input', { bubbles: true }));
  assert.equal(issue.disabled, true);
  consent.checked = true;
  consent.dispatchEvent(new win.Event('change', { bubbles: true }));
  await tick(); await tick();
  assert.equal(issue.disabled, false);
  consent.checked = false;
  consent.dispatchEvent(new win.Event('change', { bubbles: true }));
  await tick(); await tick();
  assert.equal(issue.disabled, true);
  dom.window.close();
});

test('DOM Gestor mantém Emitir desabilitado sem elegibilidade oficial válida', async () => {
  const { dom, win } = await setup({ status: { courseId, eligible: false, certificateConsent: true, finalAssessment: { submitted: true, complete: true, passed: true, score: 85 } } });
  const issue = win.document.querySelector('.certificate-wrap button.button-primary');
  const name = win.document.querySelector(`#certificate-name-${courseId}`);
  const consent = win.document.querySelector('[data-certificate-terms-consent]');
  name.value = 'Pessoa Exemplo';
  name.dispatchEvent(new win.Event('input', { bubbles: true }));
  consent.checked = true;
  consent.dispatchEvent(new win.Event('change', { bubbles: true }));
  await tick(); await tick();
  assert.equal(issue.disabled, true);
  assert.equal(win.document.querySelector('.certificate-paper').classList.contains('hidden'), true);
  dom.window.close();
});

test('DOM Gestor aceita respostas V23 e não renderiza replay token nem operationalLink', async () => {
  const { dom, win, calls } = await setup();
  await issueWithConsent(win);
  assert.ok(calls.some((call) => call[0] === 'issue-consent' && call[1] === true));
  assert.ok(calls.some((call) => call[0] === 'status' && call[1] === courseId));
  assert.ok(calls.some((call) => call[0] === 'issue' && call[1] === courseId));
  const html = win.document.documentElement.outerHTML;
  assert.match(win.document.body.textContent, /TESTE-GESTOR-123/);
  assert.equal(html.includes(DISPLAY_TOKEN), false);
  assert.equal(html.includes('private.example'), false);
  dom.window.close();
});

test('DOM Gestor bloqueia emissão se a avaliação remota não está submetida; display permanece opcional', async () => {
  const { dom, win, calls } = await setup({ status: { courseId, eligible: true, certificateConsent: true, finalAssessment: { complete: true, passed: true, score: 85 } } });
  await issueWithConsent(win);
  assert.ok(calls.some((call) => call[0] === 'status'));
  assert.equal(calls.some((call) => call[0] === 'issue'), false);
  assert.equal(calls.some((call) => call[0] === 'display-consent' && call[1] === true), false);
  assert.equal(win.document.querySelector('.certificate-wrap button.button-primary').disabled, true);
  dom.window.close();
});

test('DOM Gestor emite certificado privado sem consentimento público nem token de display', async () => {
  const privateIssue = { issued: true, printedName: 'Pessoa Exemplo', verificationCode: 'TESTE-GESTOR-PRIVATE', issuedAt: '2099-01-01T00:00:00Z' };
  const { dom, win, calls } = await setup({ issue: privateIssue });
  await issueWithConsent(win);
  assert.ok(calls.some((call) => call[0] === 'issue'));
  assert.match(win.document.querySelector('.certificate-paper').textContent, /TESTE-GESTOR-PRIVATE/);
  assert.equal(calls.some((call) => call[0] === 'display-consent' && call[1] === true), false);
  assert.equal(win.document.documentElement.outerHTML.includes('undefined'), false);
  dom.window.close();
});

test('DOM Gestor bloqueia status remoto com score acima de 100', async () => {
  const { dom, win, calls } = await setup({ status: { courseId, eligible: true, certificateConsent: true, finalAssessment: { submitted: true, complete: true, passed: true, score: 101 } } });
  await issueWithConsent(win);
  assert.ok(calls.some((call) => call[0] === 'status'));
  assert.equal(calls.some((call) => call[0] === 'issue'), false);
  assert.equal(win.document.querySelector('.certificate-paper').textContent.includes('TESTE-GESTOR-123'), false);
  dom.window.close();
});

test('DOM Gestor rejeita token de display malformado e data inválida', async () => {
  for (const issue of [
    { ...issueResponse, displayRevocationToken: 'bad-token' },
    { ...issueResponse, issuedAt: 'data-inválida' }
  ]) {
    const { dom, win } = await setup({ issue });
    await issueWithConsent(win);
    assert.equal(win.document.querySelector('.certificate-paper').textContent.includes(issue.verificationCode), false);
    dom.window.close();
  }
});

test('DOM Gestor preserva emissão quando entrega de credencial ocorre antes do handler terminar', async () => {
  const deliveryToken = 'e'.repeat(64);
  const deliveredIssue = { ...issueResponse, verificationCode: 'TESTE-GESTOR-DELIVERY', displayRevocationToken: deliveryToken };
  const { dom, calls } = await setup({ issue: deliveredIssue });
  const win = dom.window;
  win.EUPlusCertificateClient.issueCourseCertificate = async (id, name) => {
    calls.push(['issue', id, name]);
    win.EUPlusCertificateDelivery.receiveIssueResult(deliveredIssue, id, '', undefined);
    return deliveredIssue;
  };
  await issueWithConsent(win);
  assert.match(win.document.querySelector('.certificate-paper').textContent, /TESTE-GESTOR-DELIVERY/);
  assert.match(win.document.body.textContent, /Certificado emitido/);
  assert.equal(win.document.querySelector('[data-certificate-terms-consent]').checked, true);
  dom.window.close();
});

test('DOM Gestor ignora consentimento de emissão fora de ordem, bloqueia durante chamada e reverte falha', async () => {
  const requests = new Map();
  const { dom, win } = await setup({
    issueConsent: (choice) => {
      const request = deferred();
      requests.set(choice, request);
      return request.promise;
    }
  });
  const consent = win.document.querySelector('[data-certificate-terms-consent]');
  consent.checked = true;
  consent.dispatchEvent(new win.Event('change', { bubbles: true }));
  assert.equal(consent.disabled, true);
  consent.checked = false;
  consent.dispatchEvent(new win.Event('change', { bubbles: true }));
  requests.get(true).resolve({ saved: true, certificateConsent: true, certificateIssueConsent: true });
  await tick();
  assert.equal(consent.checked, false);
  assert.equal(consent.disabled, true);
  requests.get(false).reject(new Error('falha remota'));
  await tick(); await tick();
  assert.equal(consent.checked, false);
  assert.equal(consent.disabled, false);
  assert.match(win.document.querySelector('.certificate-wrap .status-line').textContent, /falha remota/i);
  dom.window.close();
});

test('DOM Gestor bloqueia alterações de consentimento durante emissão pendente', async () => {
  const request = deferred();
  const { dom, win } = await setup({ issue: request.promise });
  await issueWithConsent(win);
  const consent = win.document.querySelector('[data-certificate-terms-consent]');
  const displayConsent = win.document.querySelector('[data-certificate-display-consent]');
  const issue = win.document.querySelector('.certificate-wrap button.button-primary');
  issue.click();
  await tick();
  assert.equal(issue.disabled, true);
  assert.equal(consent.disabled, true);
  assert.equal(displayConsent.disabled, true);
  request.resolve(issueResponse);
  await tick(); await tick();
  assert.equal(consent.disabled, false);
  assert.equal(displayConsent.disabled, false);
  dom.window.close();
});
