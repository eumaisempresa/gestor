const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const ROOT = path.join(__dirname, '..');
const appSource = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const indexSource = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
function loadApp() { const dom = new JSDOM('<!doctype html><main id="app"></main><p id="save-status"></p><button id="export-backup"></button><button id="clear-data"></button>', { url: 'http://localhost/gestor/', runScripts: 'outside-only' }); dom.window.scrollTo = () => {}; dom.window.fetch = () => new Promise(() => {}); dom.window.eval(fs.readFileSync(path.join(ROOT, 'progress.js'), 'utf8')); dom.window.eval(fs.readFileSync(path.join(ROOT, 'integrada/euplus-course-progress.js'), 'utf8')); dom.window.eval(appSource); return dom; }
test('texto público descreve acesso aberto, perda potencial e PDF sem promessa falsa', () => { assert.match(indexSource, /conteúdo abre diretamente, sem código de e-mail e sem passe de 60 dias/i); assert.match(indexSource, /podem ser perdidos ao recarregar ou fechar/i); assert.match(indexSource, /imprimir ou salvar os Books em PDF/i); assert.match(appSource, /Seu progresso ainda não está sendo salvo na sua conta/); assert.doesNotMatch(appSource, /requestCourseAccessCode/); });
test('opt-ins permanecem desmarcados e não há cópia importável automática', () => { const dom = loadApp(); const bridge = dom.window.EUPlusFrontStagingBridge; assert.equal(bridge.getMode(), 'temporary'); assert.equal(dom.window.document.getElementById('save-status').textContent.includes('podem se perder'), true); assert.equal(JSON.stringify(bridge.getLearningState().books), JSON.stringify({})); dom.window.close(); });
test('modo temporário começa vazio e reload não recupera estado', () => { const first = loadApp(); const bridge = first.window.EUPlusFrontStagingBridge; bridge.replaceLearningState({ modules: {}, books: { curso: { '1': 'rascunho' } }, assessments: {}, certificates: {}, profile: {}, journey: {} }); first.window.close(); const after = loadApp(); assert.equal(after.window.EUPlusFrontStagingBridge.getMode(), 'temporary'); assert.equal(JSON.stringify(after.window.EUPlusFrontStagingBridge.getLearningState().books), JSON.stringify({})); after.window.close(); });
