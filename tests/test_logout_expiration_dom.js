const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const ui = require('../integrada/euplus-sync-ui.js');
const clientApi = require('../integrada/euplus-course-client.js');
const ROOT = path.join(__dirname, '..');
function loadApp() {
  const dom = new JSDOM('<!doctype html><main id="app"></main><p id="save-status"></p><button id="export-backup"></button><button id="clear-data"></button>', { url: 'http://localhost/gestor/', runScripts: 'outside-only' });
  dom.window.scrollTo = () => {}; dom.window.HTMLElement.prototype.scrollIntoView = () => {}; dom.window.fetch = () => new Promise(() => {});
  dom.window.eval(fs.readFileSync(path.join(ROOT, 'progress.js'), 'utf8'));
  dom.window.eval(fs.readFileSync(path.join(ROOT, 'integrada/euplus-course-progress.js'), 'utf8'));
  dom.window.eval(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'));
  return dom;
}
const empty = () => ({ modules: {}, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} });

test('logout público não desativa conteúdo nem chama fluxo de passe', () => {
  const dom = loadApp();
  assert.equal(dom.window.EUPlusFrontStagingBridge.getMode(), 'temporary');
  assert.doesNotMatch(dom.window.document.getElementById('app').textContent, /código de acesso|passe de 60 dias/i);
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'), /requestCourseAccessCode/);
  dom.window.close();
});

test('sessão V22 encerrada retorna à UI aberta e não restaura identidade anterior', () => {
  const dom = loadApp(); const bridge = dom.window.EUPlusFrontStagingBridge;
  dom.window.dispatchEvent(new dom.window.CustomEvent('euplus:access-mode-changed', { detail: { mode: 'account', frontId: 'gestor', identityKey: 'account-a' } }));
  assert.equal(bridge.replaceLearningState({ ...empty(), modules: { aula: { concluida: true } } }), true);
  dom.window.dispatchEvent(new dom.window.CustomEvent('euplus:access-mode-changed', { detail: { mode: 'temporary', frontId: 'gestor' } }));
  assert.equal(JSON.stringify(bridge.getLearningState()), JSON.stringify(empty()));
  assert.match(dom.window.document.getElementById('save-status').textContent, /podem se perder/);
  dom.window.close();
});

test('expiração/stale de modo não reativa acesso após retorno público', () => {
  const dom = loadApp(); const bridge = dom.window.EUPlusFrontStagingBridge;
  dom.window.dispatchEvent(new dom.window.CustomEvent('euplus:access-mode-changed', { detail: { mode: 'account', frontId: 'gestor', identityKey: 'a' } }));
  dom.window.dispatchEvent(new dom.window.CustomEvent('euplus:access-mode-changed', { detail: { mode: 'temporary', frontId: 'gestor' } }));
  dom.window.dispatchEvent(new dom.window.CustomEvent('euplus:access-mode-changed', { detail: { mode: 'locked', frontId: 'gestor', expiresAt: 'expired' } }));
  assert.equal(bridge.getMode(), 'temporary');
  assert.match(dom.window.document.getElementById('save-status').textContent, /não está sendo salvo/);
  dom.window.close();
});

test('destroy da ponte de UI não cria persistência nem altera modo temporário', () => {
  const dom = loadApp(); const bridge = dom.window.EUPlusFrontStagingBridge;
  bridge.replaceLearningState({ ...empty(), books: { curso: { '1': 'rascunho' } } });
  dom.window.close();
  const second = loadApp();
  assert.equal(second.window.EUPlusFrontStagingBridge.getMode(), 'temporary');
  assert.equal(JSON.stringify(second.window.EUPlusFrontStagingBridge.getLearningState()), JSON.stringify(empty()));
  second.window.close();
});

test('resposta stale do coordinator após opt-out não confirma salvamento', async () => {
  let release;
  const c = ui.createCoordinator({ client: { getLearningState: async () => ({ found: false }), saveLearningState: () => new Promise((r) => { release = r; }) }, getState: empty });
  c.optIn(); const pending = c.syncAll(); await new Promise((r) => setImmediate(r)); c.optOut(); release({ saved: true, revision: 1 });
  assert.deepEqual(await pending, { stale: true }); c.close();
});

test('resposta stale de restauração não muta estado após logout', async () => {
  let state = empty(); let release;
  const c = ui.createCoordinator({ client: { getLearningState: async () => ({ found: true, revision: 2, state: { ...empty(), modules: { remoto: { ok: true } } } }), saveLearningState: async () => ({ saved: true }) }, getState: () => state, replaceState: (next, current) => new Promise((resolve) => { release = () => { if (current()) state = next; resolve(true); }; }) });
  c.optIn(); const pending = c.syncAll(); await new Promise((r) => setImmediate(r)); c.optOut(); release();
  assert.deepEqual(await pending, { stale: true }); assert.deepEqual(state, empty()); c.close();
});

test('cliente V22 inicia sem opt-in e bloqueia qualquer sincronização automática', async () => {
  const client = clientApi.createClient({ enabled: false, frontId: 'gestor' });
  assert.equal(client.isOptedIn(), false);
  assert.throws(() => client.getLearningState(), /Opt-in explícito/);
});
