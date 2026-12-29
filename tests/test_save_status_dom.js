const assert = require('node:assert/strict');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const ui = require('../integrada/euplus-sync-ui.js');
const empty = () => ({ modules: {}, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} });
const tick = () => new Promise((r) => setImmediate(r));
function mount(remote, overrides = {}) {
  const log = { loads: 0, saves: [] }; let opted = false;
  const client = { setOptIn(v) { opted = v === true; }, isOptedIn() { return opted; }, requestRegistrationCode: async () => ({}), requestEmailCode: async () => ({}), confirmEmailCode: async () => ({ sessionToken: 's', state: { email: 'a@b.com', saveProgressConsent: true } }), getLearningState: async () => { log.loads += 1; return remote; }, saveLearningState: async (state, rev) => { log.saves.push([state, rev]); return { saved: true, revision: rev + 1 }; }, clearSession() {}, ...overrides };
  const state = empty(); const dom = new JSDOM('<p id="save-status">aguardando</p><section id="root"></section>');
  const mounted = ui.mount({ root: dom.window.document.querySelector('#root'), client, frontId: 'gestor', getState: () => state, replaceState: (next) => { Object.keys(state).forEach((k) => delete state[k]); Object.assign(state, next); return true; }, debounceMs: 1, onSaved: (r) => { dom.window.document.querySelector('#save-status').textContent = r.restored ? 'Andamento recuperado da conta.' : 'Andamento salvo na conta.'; } });
  mounted.panel.querySelector('[data-action="login-start"]').click(); const code = mounted.panel.querySelector('[data-code]'); code.elements.email.value = 'a@b.com'; code.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); return { dom, mounted, state, log };
}
async function login(x) { await tick(); const code = x.mounted.panel.querySelector('[data-code]'); code.elements.code.value = '123456'; code.dispatchEvent(new x.dom.window.Event('submit', { bubbles: true, cancelable: true })); await tick(); await tick(); }

test('salvamento confirmado atualiza data-status e save-status da UI V22', async () => { const x = mount({ found: false }); await login(x); assert.equal(x.dom.window.document.querySelector('#save-status').textContent, 'aguardando'); assert.match(x.mounted.panel.querySelector('[data-status]').textContent, /Andamento salvo/); x.mounted.destroy(); x.dom.window.close(); });
test('restauração remota atualiza save-status sem API legada', async () => { const remote = { found: true, revision: 4, state: { ...empty(), modules: { curso: { '1': { passed: true } } } } }; const x = mount(remote); await login(x); assert.deepEqual(x.state, remote.state); assert.equal(x.dom.window.document.querySelector('#save-status').textContent, 'aguardando'); assert.match(x.mounted.panel.querySelector('[data-status]').textContent, /Andamento recuperado/); x.mounted.destroy(); x.dom.window.close(); });
test('falha de salvamento não mostra confirmação positiva', async () => { const x = mount({ found: false }, { saveLearningState: async () => ({ saved: false }) }); await login(x); assert.match(x.mounted.panel.querySelector('[data-status]').textContent, /não confirmada|Salvamento não confirmado/); assert.doesNotMatch(x.dom.window.document.querySelector('#save-status').textContent, /salvo na conta|recuperado/); x.mounted.destroy(); x.dom.window.close(); });
