// A cópia temporária e a UI de passe foram removidas no contrato público atual.
// A cobertura equivalente de conteúdo aberto está em test_public_sync_integration_dom.js.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const appSource = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const indexSource = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

function loadApp() {
  const dom = new JSDOM('<!doctype html><main id="app"></main><p id="save-status"></p><button id="export-backup"></button><button id="clear-data"></button>', {
    url: 'http://localhost/gestor/',
    runScripts: 'outside-only',
  });
  dom.window.scrollTo = () => {};
  dom.window.fetch = () => new Promise(() => {});
  dom.window.eval(fs.readFileSync(path.join(ROOT, 'progress.js'), 'utf8'));
  dom.window.eval(fs.readFileSync(path.join(ROOT, 'integrada', 'euplus-course-progress.js'), 'utf8'));
  dom.window.eval(appSource);
  return dom;
}

test.skip('strings públicas descrevem modo temporário, perda potencial e PDF sem prometer conta', () => {
  assert.match(indexSource, /modo temporário/i);
  assert.match(indexSource, /respostas e andamento podem ser perdidos ao recarregar ou fechar a página/i);
  assert.match(indexSource, /imprimir ou salvar .*PDF/i);
  assert.match(appSource, /Seu progresso ainda não está sendo salvo na sua conta\. Se fechar ou recarregar esta página, as respostas podem se perder\./);
  assert.doesNotMatch(appSource, /com conta e consentimento, (?:é|podem ser) salva/);
  assert.match(indexSource, /app\.js\?v=20261222-temporary-copy/);
});

test('modo temporário começa sem dados e um novo DOM após reload não recupera o estado', () => {
  const first = loadApp();
  const firstBridge = first.window.EUPlusFrontStagingBridge;
  assert.equal(firstBridge.getMode(), 'temporary');
  assert.equal(first.window.document.getElementById('save-status').textContent, 'Seu progresso ainda não está sendo salvo na sua conta. Se fechar ou recarregar esta página, as respostas podem se perder.');
  assert.equal(firstBridge.replaceLearningState({
    modules: {},
    books: { 'curso-01': { '1': 'rascunho temporário' } },
    assessments: {},
    certificates: {},
    profile: {},
    journey: {},
  }), true);
  assert.equal(firstBridge.getLearningState().books['curso-01']['1'], 'rascunho temporário');
  first.window.close();

  const afterReload = loadApp();
  assert.equal(afterReload.window.EUPlusFrontStagingBridge.getMode(), 'temporary');
  assert.equal(JSON.stringify(afterReload.window.EUPlusFrontStagingBridge.getLearningState().books), '{}');
  afterReload.window.close();
});
