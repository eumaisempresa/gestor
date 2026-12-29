const assert = require('node:assert/strict');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const ui = require('../integrada/euplus-sync-ui.js');

const empty = () => ({ modules: {}, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} });
const tick = () => new Promise((resolve) => setImmediate(resolve));
function strictBridge(log, remote = { found: false }) {
  let opted = false;
  return {
    isEnabled: true,
    setOptIn(value) { opted = value === true; log.optIns.push(opted); },
    isOptedIn() { return opted; },
    setSessionToken(token, state) { log.sessionTokens.push([token, state]); },
    clearSession() { log.clear += 1; opted = false; },
    requestRegistrationCode(email) { log.registrationRequests.push(email); return Promise.resolve({ sent: true }); },
    registerAccount(email, code, profile, saveProgressConsent, newsConsent) {
      log.registers.push({ email, code, profile, saveProgressConsent, newsConsent });
      return Promise.resolve({ sessionToken: 'session-' + email, state: { email, emailVerified: true, saveProgressConsent, newsConsent } });
    },
    requestEmailCode(email) { log.loginRequests.push(email); return Promise.resolve({ sent: true }); },
    confirmEmailCode(email, code) { log.confirms.push([email, code]); return Promise.resolve({ signedIn: true, sessionToken: 'session-' + email, state: { email, emailVerified: true, saveProgressConsent: true, newsConsent: false }, expiresAt: new Date(Date.now() + 3600000).toISOString() }); },
    setConsentPreferences(saveProgressConsent, newsConsent) { log.consents.push([saveProgressConsent, newsConsent]); return Promise.resolve({ saved: true }); },
    getAccountState() { return { email: log.activeEmail || '' }; },
    getLearningState() { log.loads += 1; return Promise.resolve(remote); },
    saveLearningState(state, expectedRevision) { log.saves.push({ state, expectedRevision }); return Promise.resolve({ saved: true, revision: expectedRevision + 1 }); },
    dispose() {}
  };
}
function mount(client, state, extra = {}) {
  const dom = new JSDOM('<section id="root"></section>');
  const mounted = ui.mount({ root: dom.window.document.querySelector('#root'), client, frontId: 'gestor', getState: () => state, replaceState: (next) => { Object.keys(state).forEach((k) => delete state[k]); Object.assign(state, next); return true; }, debounceMs: 1, ...extra });
  return { dom, mounted, panel: mounted.panel };
}
async function requestCode(panel, mode, email, code) {
  panel.querySelector(`[data-action="${mode}-start"]`).click();
  const form = panel.querySelector('[data-code]');
  form.elements.email.value = email;
  form.dispatchEvent(new panel.ownerDocument.defaultView.Event('submit', { bubbles: true, cancelable: true }));
  await tick();
  if (code) { form.elements.code.value = code; form.dispatchEvent(new panel.ownerDocument.defaultView.Event('submit', { bubbles: true, cancelable: true })); await tick(); }
}

test('cadastro explícito envia booleans true e não chama consentimento automático', async () => {
  const log = { optIns: [], sessionTokens: [], registrationRequests: [], registers: [], loginRequests: [], confirms: [], consents: [], loads: 0, saves: [], clear: 0 };
  const state = empty(); const { dom, mounted, panel } = mount(strictBridge(log), state);
  try {
    await requestCode(panel, 'register', 'ana@example.com', '123456');
    const register = panel.querySelector('[data-register]');
    register.elements.firstName.value = 'Ana'; register.elements.currentRole.value = 'Analista'; register.elements.desiredRole.value = 'Gestora'; register.elements.email.value = 'ana@example.com'; register.elements.saveProgress.checked = true; register.elements.newsConsent.checked = true;
    register.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); await tick(); await tick();
    assert.deepEqual(log.registers[0].saveProgressConsent, true);
    assert.deepEqual(log.registers[0].newsConsent, true);
    assert.equal(log.consents.length, 0);
    assert.equal(log.loads, 1);
    panel.querySelector('[data-action="logout"]').click();
    assert.equal(log.clear, 1);
  } finally { mounted.destroy(); dom.window.close(); }
});

test('cadastro sem progresso permanece público, login restaura e preferência separada', async () => {
  const log = { optIns: [], sessionTokens: [], registrationRequests: [], registers: [], loginRequests: [], confirms: [], consents: [], loads: 0, saves: [], clear: 0 };
  const state = empty(); const remote = { found: true, revision: 4, state: { modules: { '1': { concluida: true } }, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} } };
  const { dom, mounted, panel } = mount(strictBridge(log, remote), state);
  try {
    await requestCode(panel, 'register', 'sem@example.com', '123456');
    const register = panel.querySelector('[data-register]');
    register.elements.firstName.value = 'Bia'; register.elements.currentRole.value = 'Analista'; register.elements.desiredRole.value = 'Gestora'; register.elements.email.value = 'sem@example.com';
    register.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); await tick();
    assert.equal(log.registers[0].saveProgressConsent, false);
    assert.equal(log.loads, 0);
    panel.querySelector('[data-action="logout"]').click();
    await requestCode(panel, 'login', 'sem@example.com');
    panel.querySelector('[data-code] input[name=code]').value = '654321'; panel.querySelector('[data-code]').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); await tick(); await tick();
    assert.equal(log.confirms.length, 1); assert.equal(log.loads, 1); assert.equal(state.modules['1'].concluida, true);
    panel.querySelector('[data-save]').checked = false; panel.querySelector('[data-news]').checked = true; panel.querySelector('[data-action="save-consents"]').click(); await tick();
    assert.deepEqual(log.consents.at(-1), [false, true]);
  } finally { mounted.destroy(); dom.window.close(); }
});

test('coordenador usa autosave, conflito e estado sem RPC real', async () => {
  let state = { modules: { local: { concluida: true } }, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} };
  const calls = []; let conflict = true;
  const c = ui.createCoordinator({ client: { setOptIn() {}, getLearningState: async () => ({ found: true, revision: 2, state: { modules: { remote: { concluida: true } } } }), saveLearningState: async (s, r) => { calls.push([s, r]); return conflict ? { conflict: true, revision: 2, state: {} } : { saved: true, revision: 3 }; } }, getState: () => state, replaceState: (next) => { state = next; return true; }, debounceMs: 1 });
  c.setIdentity('account-a'); await assert.rejects(c.syncAll(), (e) => e.conflict === true); conflict = false; await c.resolveConflict('local'); assert.equal(calls.length, 1); c.optOut(); c.close();
});

test('cliente rejeita estado acima de 18000 caracteres e montagem começa aberta sem RPC', async () => {
  const clientApi = require('../integrada/euplus-course-client.js').createClient({ enabled: false, frontId: 'gestor' });
  clientApi.setOptIn(true); clientApi.setSessionToken('local-session', { email: 'x@example.com' });
  await assert.rejects(clientApi.saveLearningState({ huge: 'x'.repeat(18001) }, 0), /18000/);
  const log = { optIns: [], sessionTokens: [], registrationRequests: [], registers: [], loginRequests: [], confirms: [], consents: [], loads: 0, saves: [], clear: 0 };
  const state = empty(); const { dom, mounted, panel } = mount(strictBridge(log), state);
  try { assert.equal(panel.querySelector('[data-public]').hidden, false); assert.equal(log.loads, 0); assert.equal(log.saves.length, 0); }
  finally { mounted.destroy(); dom.window.close(); }
});
