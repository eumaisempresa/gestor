const assert = require('node:assert/strict');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const path = require('node:path');
const ui = require('../integrada/euplus-sync-ui.js');

const ROOT = path.join(__dirname, '..');
const empty = () => ({ modules: {}, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} });
const tick = () => new Promise((resolve) => setImmediate(resolve));

function mountAccess(client, onAccessModeChanged) {
  const dom = new JSDOM('<section id="root"></section>');
  const events = [];
  const mounted = ui.mount({
    root: dom.window.document.querySelector('#root'),
    client,
    frontId: 'gestor',
    getState: empty,
    onAccessModeChanged: (detail) => { events.push(detail); if (onAccessModeChanged) onAccessModeChanged(detail); }
  });
  return { dom, mounted, panel: mounted.panel, events };
}

async function openRegistration(panel, dom, email = 'a@example.com') {
  panel.querySelector('[data-action="register-start"]').click();
  const code = panel.querySelector('[data-code]');
  code.elements.email.value = email;
  code.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await tick();
  code.elements.code.value = '123456';
  code.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await tick();
  return panel.querySelector('[data-register]');
}

function registrationClient(calls) {
  return {
    requestRegistrationCode: async (email) => calls.push(['otp', email]),
    registerAccount: async (...args) => { calls.push(['register', ...args]); return { sessionToken: 's', state: { email: args[2].email, emailVerified: true, saveProgressConsent: args[3] } }; },
    setOptIn() {}, isOptedIn: () => true, setSessionToken() {},
    setCertificateConsent: async () => ({ saved: true }),
    setCertificateDisplayConsent: async () => ({ saved: true, revocationTokens: [] })
  };
}

test('A/B: OTP original cadastra; e-mail divergente invalida código e nunca mistura perfil', async () => {
  const calls = [];
  const { dom, mounted, panel } = mountAccess(registrationClient(calls));
  try {
    const register = await openRegistration(panel, dom, 'A@EXAMPLE.COM');
    register.elements.firstName.value = 'A';
    register.elements.currentRole.value = 'Analista';
    register.elements.desiredRole.value = 'Gestora';
    register.elements.email.value = 'a@example.com';
    register.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await tick();
    assert.equal(calls.filter((x) => x[0] === 'register').length, 1);
    assert.equal(calls.find((x) => x[0] === 'register')[3].email, 'a@example.com');

    panel.querySelector('[data-action="logout"]').click();
    const registerB = await openRegistration(panel, dom, 'old@example.com');
    registerB.elements.firstName.value = 'B';
    registerB.elements.currentRole.value = 'Analista';
    registerB.elements.desiredRole.value = 'Gestora';
    registerB.elements.email.value = 'new@example.com';
    registerB.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    registerB.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await tick();
    assert.equal(calls.filter((x) => x[0] === 'register').length, 1);
    assert.match(panel.querySelector('[data-status]').textContent, /código anterior foi invalidado/i);
    assert.equal(panel.querySelector('[data-code]').hidden, false);
  } finally { mounted.destroy(); dom.window.close(); }
});

test('consentimento pós-login emite saveConsent confirmado em true/falso e não em falha', async () => {
  const calls = [], events = [];
  let response = { saved: true, saveProgressConsent: false };
  const client = {
    requestEmailCode: async () => {},
    confirmEmailCode: async () => ({ sessionToken: 's', state: { email: 'a@example.com', emailVerified: true, saveProgressConsent: false } }),
    setOptIn() {}, isOptedIn: () => true, setSessionToken() {},
    setConsentPreferences: async (save, news) => { calls.push([save, news]); if (response instanceof Error) throw response; return response; },
    getAccountState: () => ({ email: 'a@example.com', emailVerified: true })
  };
  const { dom, mounted, panel } = mountAccess(client, (detail) => events.push(detail));
  try {
    panel.querySelector('[data-action="login-start"]').click();
    const code = panel.querySelector('[data-code]'); code.elements.email.value = 'a@example.com';
    code.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); await tick();
    code.elements.code.value = '123456'; code.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); await tick();
    panel.querySelector('[data-save]').checked = true;
    const beforeMissingBoolean = events.length;
    response = { saved: true };
    panel.querySelector('[data-action="save-consents"]').click(); await tick();
    assert.equal(events.length, beforeMissingBoolean);
    assert.equal(panel.querySelector('[data-save]').checked, true);
    assert.match(panel.querySelector('[data-status]').textContent, /não salvas/i);
    response = { saved: true, saveProgressConsent: true, newsConsent: false };
    panel.querySelector('[data-action="save-consents"]').click(); await tick();
    assert.equal(events.at(-1).saveConsent, true);
    panel.querySelector('[data-save]').checked = false;
    response = { saved: true, saveProgressConsent: false, newsConsent: false };
    panel.querySelector('[data-action="save-consents"]').click(); await tick();
    assert.equal(events.at(-1).saveConsent, false);
    const count = events.length;
    response = new Error('falha remota');
    panel.querySelector('[data-save]').checked = true;
    panel.querySelector('[data-action="save-consents"]').click(); await tick();
    assert.equal(events.length, count);
    assert.match(panel.querySelector('[data-status]').textContent, /não salvas/i);
    assert.deepEqual(calls, [[true, false], [true, false], [false, false], [true, false]]);
  } finally { mounted.destroy(); dom.window.close(); }
});

function fetchFixture(url) {
  const pathname = new URL(String(url), 'https://trilhas.example/gestor/').pathname.replace(/^\/gestor\//, '');
  const file = path.join(ROOT, pathname);
  return Promise.resolve({ ok: fs.existsSync(file), json: async () => JSON.parse(fs.readFileSync(file, 'utf8')) });
}

async function assessmentDom(availability) {
  const dom = new JSDOM('<p id="save-status"></p><button id="export-backup"></button><button id="clear-data"></button><main id="app"></main>', { url: 'https://trilhas.example/gestor/', runScripts: 'outside-only' });
  const win = dom.window;
  win.fetch = fetchFixture; win.scrollTo = () => {};
  win.HTMLElement.prototype.scrollIntoView = () => {};
  win.EUPlusAssessmentClient = {
    hasSession: () => false,
    getSessionToken: () => '',
    getFinalAvailabilityReadOnly: async () => availability,
    getFinalAssessment: async () => { throw new Error('não deveria consultar conteúdo'); }
  };
  win.eval(fs.readFileSync(path.join(ROOT, 'progress.js'), 'utf8'));
  win.eval(fs.readFileSync(path.join(ROOT, 'integrada/euplus-course-progress.js'), 'utf8'));
  win.eval(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'));
  for (let i = 0; i < 50 && win.EUPlusFrontStagingBridge.getCourses().length !== 10; i += 1) await tick();
  win.location.hash = '#prova/curso-01'; win.dispatchEvent(new win.HashChangeEvent('hashchange')); await tick(); await tick(); await tick();
  return dom;
}

test('DOM sem sessão consulta disponibilidade e diferencia disponível, indisponível e erro', async () => {
  for (const [availability, expected] of [
    [{ available: true }, /indisponível sem sessão/i],
    [{ available: false }, /não está disponível/i],
    [null, /não foi possível confirmar/i]
  ]) {
    const dom = await assessmentDom(availability);
    try { assert.match(dom.window.document.querySelector('[role="status"]').textContent, expected); }
    finally { dom.window.close(); }
  }
});
