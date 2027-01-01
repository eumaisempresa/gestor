const assert = require('node:assert/strict');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const { mount } = require('../integrada/euplus-sync-ui.js');

const tick = () => new Promise((resolve) => setImmediate(resolve));
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
};
const emptyState = () => ({ modules: {}, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} });

function setup() {
  const dom = new JSDOM('<!doctype html><section id="root"></section>');
  const confirmations = [];
  const preferences = [];
  let account = null;
  const events = [];
  const client = {
    requestEmailCode: async () => {},
    confirmEmailCode: (email) => {
      const pending = deferred();
      confirmations.push({ email, pending });
      return pending.promise;
    },
    setSessionToken: (_token, state) => { account = state; },
    clearSession: () => { account = null; },
    setOptIn: () => true,
    isOptedIn: () => true,
    getSessionToken: () => account ? `token-${account.email}` : '',
    getAccountState: () => account,
    setConsentPreferences: (saveProgressConsent, newsConsent) => {
      const pending = deferred();
      preferences.push({ saveProgressConsent, newsConsent, pending });
      return pending.promise;
    },
    getLearningState: async () => ({ found: false }),
    saveLearningState: async () => ({ saved: true })
  };
  const mounted = mount({
    root: dom.window.document.querySelector('#root'),
    client,
    frontId: 'gestor',
    getState: emptyState,
    onAccessModeChanged: (event) => events.push(event)
  });
  return { dom, mounted, panel: mounted.panel, client, confirmations, preferences, events };
}

async function startLogin(ctx, email) {
  const { panel, dom, confirmations } = ctx;
  panel.querySelector('[data-action="login-start"]').click();
  const form = panel.querySelector('[data-code]');
  form.elements.email.value = email;
  form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await tick();
  form.elements.code.value = '123456';
  form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await tick();
  return confirmations.at(-1).pending;
}

function resolveLogin(ctx, pending, email) {
  pending.resolve({ sessionToken: `token-${email}`, state: { email, emailVerified: true, saveProgressConsent: false, newsConsent: false } });
}

async function finishLogin(ctx, email) {
  const pending = await startLogin(ctx, email);
  resolveLogin(ctx, pending, email);
  await tick();
  return pending;
}

test('resposta de consentimento após logout não reativa coordinator, checkbox, optIn nem evento', async () => {
  const ctx = setup();
  try {
    await finishLogin(ctx, 'a@example.com');
    const before = ctx.events.length;
    ctx.panel.querySelector('[data-save]').checked = true;
    ctx.panel.querySelector('[data-action="save-consents"]').click();
    await tick();
    const old = ctx.preferences[0].pending;
    ctx.panel.querySelector('[data-action="logout"]').click();
    old.resolve({ saved: true, saveProgressConsent: true, newsConsent: false, state: { email: 'a@example.com', saveProgressConsent: true, newsConsent: false } });
    await tick();
    assert.equal(ctx.mounted.coordinator.isOptedIn(), false);
    assert.equal(ctx.panel.querySelector('[data-save]').checked, false);
    assert.equal(ctx.events.length, before + 1, 'somente o evento de logout deve existir');
    assert.match(ctx.panel.querySelector('[data-status]').textContent, /saiu da conta/i);
  } finally { ctx.mounted.destroy(); ctx.dom.window.close(); }
});

test('resposta da identidade antiga não altera a conta nova', async () => {
  const ctx = setup();
  try {
    await finishLogin(ctx, 'old@example.com');
    ctx.panel.querySelector('[data-save]').checked = true;
    ctx.panel.querySelector('[data-action="save-consents"]').click();
    await tick();
    const oldPreference = ctx.preferences[0].pending;
    ctx.panel.querySelector('[data-action="logout"]').click();
    await finishLogin(ctx, 'new@example.com');
    oldPreference.resolve({ saved: true, saveProgressConsent: true, newsConsent: true, state: { email: 'old@example.com', saveProgressConsent: true, newsConsent: true } });
    await tick();
    assert.equal(ctx.client.getAccountState().email, 'new@example.com');
    assert.equal(ctx.panel.querySelector('[data-save]').checked, false);
    assert.equal(ctx.mounted.coordinator.isOptedIn(), false);
  } finally { ctx.mounted.destroy(); ctx.dom.window.close(); }
});

test('escolhas concorrentes aplicam somente a última operação explícita', async () => {
  const ctx = setup();
  try {
    await finishLogin(ctx, 'same@example.com');
    ctx.panel.querySelector('[data-save]').checked = true;
    ctx.panel.querySelector('[data-news]').checked = false;
    ctx.panel.querySelector('[data-action="save-consents"]').click();
    await tick();
    ctx.panel.querySelector('[data-save]').checked = false;
    ctx.panel.querySelector('[data-news]').checked = true;
    ctx.panel.querySelector('[data-action="save-consents"]').click();
    await tick();
    assert.equal(ctx.preferences.length, 2);
    ctx.preferences[0].pending.resolve({ saved: true, saveProgressConsent: true, newsConsent: false, state: { email: 'same@example.com', saveProgressConsent: true, newsConsent: false } });
    await tick();
    assert.equal(ctx.mounted.coordinator.isOptedIn(), false);
    ctx.preferences[1].pending.resolve({ saved: true, saveProgressConsent: false, newsConsent: true, state: { email: 'same@example.com', saveProgressConsent: false, newsConsent: true } });
    await tick();
    assert.equal(ctx.panel.querySelector('[data-save]').checked, false);
    assert.equal(ctx.panel.querySelector('[data-news]').checked, true);
    assert.equal(ctx.mounted.coordinator.isOptedIn(), false);
  } finally { ctx.mounted.destroy(); ctx.dom.window.close(); }
});
