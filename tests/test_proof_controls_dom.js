const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const TOKEN = 'a'.repeat(64);
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const tick = () => new Promise((resolve) => setImmediate(resolve));

function fetchFixture(url) {
  const pathname = new URL(String(url), 'https://trilhas.example/gestor/').pathname.replace(/^\/gestor\//, '');
  const file = path.join(ROOT, pathname);
  return Promise.resolve({
    ok: fs.existsSync(file),
    status: fs.existsSync(file) ? 200 : 404,
    json: async () => JSON.parse(fs.readFileSync(file, 'utf8'))
  });
}

async function setup(assessment, submissionResult = { submitted: true, score: 20, passed: false }) {
  const dom = new JSDOM('<!doctype html><p id="save-status"></p><button id="export-backup" hidden></button><button id="clear-data" hidden></button><section id="euplus-sync-root"></section><section id="euplus-legacy-recovery" hidden></section><main id="app" tabindex="-1"></main>', { url: 'https://trilhas.example/gestor/', runScripts: 'outside-only' });
  const win = dom.window;
  win.fetch = fetchFixture;
  win.scrollTo = () => {};
  win.HTMLElement.prototype.scrollIntoView = () => {};
  let sessionToken = 'session-token';
  const calls = [];
	win.EUPlusAssessmentClient = {
	  hasSession: () => Boolean(sessionToken),
	  getSessionToken: () => sessionToken,
	  getFinalAvailabilityReadOnly: async () => ({ available: true }),
	  getFinalAssessment: async () => assessment,
    startFinalAssessment: async () => ({ started: true, attemptToken: TOKEN, expiresAt: '2099-01-01T00:00:00Z' }),
    submitFinalAssessment: async (courseId, attemptToken, fields) => { calls.push({ courseId, attemptToken, fields }); return submissionResult; }
  };
  win.eval(read('progress.js'));
  win.eval(read('integrada/euplus-course-progress.js'));
  win.eval(read('app.js'));
  for (let i = 0; i < 50 && win.EUPlusFrontStagingBridge.getCourses().length !== 10; i += 1) await tick();
  win.location.hash = '#prova/curso-01';
  win.dispatchEvent(new win.HashChangeEvent('hashchange'));
  for (let i = 0; i < 4; i += 1) await tick();
  return { dom, win, calls, expire: () => { sessionToken = ''; } };
}

function fillText(win, value = 'x'.repeat(150), justification = 'y'.repeat(80)) {
  const areas = win.document.querySelectorAll('textarea');
  areas[0].value = value; areas[0].dispatchEvent(new win.Event('input', { bubbles: true }));
  areas[1].value = justification; areas[1].dispatchEvent(new win.Event('input', { bubbles: true }));
}

async function start(win) {
  const button = [...win.document.querySelectorAll('button')].find((item) => item.textContent.includes('Iniciar tentativa'));
  button.click();
  await tick();
  return win.document.querySelector('button.button-primary');
}

test('prova booleana aceita avaliação parcial, mas bloqueia autoavaliação vazia', async () => {
  const { dom, win, calls } = await setup({ available: true, mode: 'boolean', title: 'Teste', rubric: ['A', 'B', 'C'], minTextChars: 150, minJustificationChars: 80 });
  const finish = await start(win);
  assert.equal(finish.disabled, true);
  fillText(win);
  assert.equal(finish.disabled, true);
  const criteria = win.document.querySelectorAll('.rubric input[type="checkbox"]');
  criteria[0].click();
  assert.equal(finish.disabled, false);
  win.document.querySelectorAll('textarea')[0].value = 'curto';
  win.document.querySelectorAll('textarea')[0].dispatchEvent(new win.Event('input', { bubbles: true }));
  assert.equal(finish.disabled, true);
  fillText(win);
  assert.equal(finish.disabled, false);
  finish.click();
  await tick();
  assert.equal(calls.length, 1);
  assert.deepEqual(Array.from(calls[0].fields.rubricSelections), [true, false, false]);
  dom.window.close();
});

test('prova booleana não permite envio sem nenhum critério marcado', async () => {
  const { dom, win, calls } = await setup({ available: true, mode: 'boolean', title: 'Teste', rubric: ['A', 'B', 'C'], minTextChars: 150, minJustificationChars: 80 });
  const finish = await start(win);
  fillText(win);
  assert.equal(finish.disabled, true);
  finish.click();
  await tick();
  assert.equal(calls.length, 0);
  dom.window.close();
});

test('aprovação oficial exibe convite de contribuição e compartilhamento com CTAs equivalentes', async () => {
  const { dom, win } = await setup({ available: true, mode: 'boolean', title: 'Teste', rubric: ['A'], minTextChars: 150, minJustificationChars: 80 }, { submitted: true, score: 100, passed: true });
  const finish = await start(win);
  fillText(win);
  win.document.querySelector('.rubric input[type="checkbox"]').click();
  finish.click();
  await tick();
  const invitation = win.document.querySelector('.contribution-panel');
  assert.ok(invitation);
  assert.match(invitation.textContent, /Você recebeu aqui conteúdo de qualidade/);
  assert.equal(invitation.querySelector('a').href, 'https://www.asaas.com/000/c/sn1pse2obv3fpi7w');
  assert.equal(invitation.querySelectorAll('.button').length, 2);
  assert.equal(invitation.querySelectorAll('.button.button-primary').length, 2);
  dom.window.close();
});

test('prova numérica aceita 0, 5 e 10, rejeita vazio/fora da faixa e pode reprovar', async () => {
  const { dom, win, calls, expire } = await setup({ available: true, mode: 'numeric', title: 'Teste', rubric: ['A', 'B', 'C'], minTextChars: 150, minJustificationChars: 80 });
  const finish = await start(win);
  fillText(win);
  const scores = win.document.querySelectorAll('input[type="number"]');
  assert.equal(finish.disabled, true);
  scores[0].value = '0'; scores[0].dispatchEvent(new win.Event('input', { bubbles: true }));
  scores[1].value = '5'; scores[1].dispatchEvent(new win.Event('input', { bubbles: true }));
  scores[2].value = '10'; scores[2].dispatchEvent(new win.Event('input', { bubbles: true }));
  assert.equal(finish.disabled, false);
  scores[2].value = '11'; scores[2].dispatchEvent(new win.Event('input', { bubbles: true }));
  assert.equal(finish.disabled, true);
  scores[2].value = '10'; scores[2].dispatchEvent(new win.Event('input', { bubbles: true }));
  expire();
  scores[2].dispatchEvent(new win.Event('input', { bubbles: true }));
  assert.equal(finish.disabled, true);
  finish.click();
  await tick();
  assert.equal(calls.length, 0);
  dom.window.close();
});

test('sincronização após preencher o primeiro campo mantém tentativa, dados e permite reprovação sem novo início', async () => {
  const { dom, win, calls } = await setup({ available: true, mode: 'boolean', title: 'Teste', rubric: ['A', 'B'], minTextChars: 150, minJustificationChars: 80 });
  const finish = await start(win);
  const areas = win.document.querySelectorAll('textarea');
  const firstDraft = 'x'.repeat(195);
  areas[0].value = firstDraft;
  areas[0].dispatchEvent(new win.Event('input', { bubbles: true }));
  win.EUPlusFrontStagingBridge.replaceLearningState({ modules: {}, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} }, () => true);
  assert.equal(win.document.querySelectorAll('textarea')[0].value, firstDraft);
  assert.equal(win.document.querySelectorAll('textarea')[0].disabled, false);
  assert.equal(win.document.querySelectorAll('textarea')[1].disabled, false);
  assert.match(win.document.querySelector('[role="status"]').textContent, /Tentativa iniciada/);
  const currentAreas = win.document.querySelectorAll('textarea');
  currentAreas[1].value = 'y'.repeat(80);
  currentAreas[1].dispatchEvent(new win.Event('input', { bubbles: true }));
  win.document.querySelectorAll('.rubric input')[0].click();
  win.document.querySelectorAll('.rubric input')[1].click();
  assert.equal(finish.disabled, false);
  finish.click();
  await tick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].fields.text, firstDraft);
  assert.deepEqual(Array.from(calls[0].fields.rubricSelections), [true, true]);
  assert.match(win.document.querySelector('[role="status"]').textContent, /Não aprovada pelo servidor/);
  dom.window.close();
});
