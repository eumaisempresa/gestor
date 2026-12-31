const assert = require('node:assert/strict');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const { mount } = require('../integrada/euplus-sync-ui.js');

const tick = () => new Promise((resolve) => setImmediate(resolve));

function setup() {
  const dom = new JSDOM('<!doctype html><section id="root"></section>', { url: 'https://trilhas.example/gestor/' });
  const calls = [];
  let displayAttempts = 0;
  const client = {
    requestRegistrationCode: async (email) => calls.push(['otp', email]),
    registerAccount: async (...args) => { calls.push(['register', ...args]); return { sessionToken: 'session-token', state: { email: 'pessoa@example.com', emailVerified: true } }; },
    setOptIn: () => true,
    isOptedIn: () => true,
    setSessionToken: () => 'session-token',
    setCertificateConsent: async (choice) => { calls.push(['issue', choice]); return { saved: true, certificateConsent: choice, certificateIssueConsent: choice }; },
    setCertificateDisplayConsent: async (choice) => {
      displayAttempts += 1;
      calls.push(['display', choice]);
      if (displayAttempts === 1) return { saved: false, certificateDisplayConsent: choice, revocationTokens: [] };
      return { saved: true, certificateDisplayConsent: choice, revocationTokens: [] };
    },
    setConsentPreferences: async () => ({ saved: true }),
  };
  const mounted = mount({ root: dom.window.document.querySelector('#root'), client, getState: () => ({ modules: {}, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} }) });
  return { dom, mounted, calls };
}

test('cadastro separa visualmente envio do código e confirmação do código', async () => {
  const { dom, mounted, calls } = setup();
  const panel = mounted.panel;
  panel.querySelector('[data-action="register-start"]').click();
  const codeForm = panel.querySelector('[data-code]');
  assert.equal(codeForm.querySelector('[data-code-submit]').textContent, 'Enviar código');
  assert.match(codeForm.querySelector('[data-code-step]').textContent, /Etapa 1.*envie/i);
  codeForm.elements.email.value = 'Pessoa@Example.com';
  codeForm.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await tick();
  assert.equal(calls[0][0], 'otp');
  assert.equal(codeForm.querySelector('[data-code-submit]').textContent, 'Confirmar código');
  assert.match(codeForm.querySelector('[data-code-step]').textContent, /Etapa 2.*confirme/i);
  dom.window.close();
});

test('cadastro mostra quatro opt-ins desmarcados, não bloqueia recusa e confirma emissão/display separadamente', async () => {
  const { dom, mounted, calls } = setup();
  const panel = mounted.panel;
  panel.querySelector('[data-action="register-start"]').click();
  const codeForm = panel.querySelector('[data-code]');
  codeForm.elements.email.value = 'Pessoa@Example.com';
  codeForm.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await tick();
  codeForm.elements.code.value = '123456';
  codeForm.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  const register = panel.querySelector('[data-register]');
  assert.equal(register.elements.saveProgress.checked, false);
  assert.equal(register.elements.newsConsent.checked, false);
  assert.equal(register.elements.certificateIssueConsent.checked, false);
  assert.equal(register.elements.certificateDisplayConsent.checked, false);
  register.elements.firstName.value = 'Pessoa';
  register.elements.currentRole.value = 'Analista';
  register.elements.desiredRole.value = 'Gestora';
  register.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await tick(); await tick(); await tick();
  const registration = calls.find((call) => call[0] === 'register');
  assert.equal(registration[3].email, 'pessoa@example.com');
  assert.equal(registration[4], false);
  assert.equal(registration[5], false);
  assert.equal(calls.filter((call) => call[0] === 'issue').length, 1);
  assert.equal(calls.filter((call) => call[0] === 'display').length, 1);
  assert.equal(panel.querySelector('[data-action="retry-certificate-consents"]').hidden, false);
  assert.match(panel.querySelector('[data-certificate-consent-status]').textContent, /emissão confirmado/);
  panel.querySelector('[data-action="retry-certificate-consents"]').click();
  await tick(); await tick();
  assert.equal(calls.filter((call) => call[0] === 'issue').length, 1);
  assert.equal(calls.filter((call) => call[0] === 'display').length, 2);
  assert.equal(panel.querySelector('[data-action="retry-certificate-consents"]').hidden, true);
  assert.match(panel.querySelector('[data-certificate-consent-status]').textContent, /dois consentimentos.*confirmados pelo servidor/i);
  assert.equal(calls.filter((call) => call[0] === 'register').length, 1);
  dom.window.close();
});
