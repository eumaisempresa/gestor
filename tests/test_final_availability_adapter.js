const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const ADAPTER_SOURCE = fs.readFileSync(path.join(ROOT, 'euplus-sync-adapter.js'), 'utf8');

function loadRealAdapter({ availabilityMethod = true } = {}) {
  const dom = new JSDOM('<!doctype html><div id="euplus-sync-root"></div>', {
    url: 'https://trilhas.eumaisempresa.com.br/gestor/',
    runScripts: 'outside-only',
  });
  const win = dom.window;
  const script = win.document.createElement('script');
  script.dataset.frontId = 'gestor';
  Object.defineProperty(win.document, 'currentScript', { configurable: true, get: () => script });

  const calls = [];
  const client = {
    getSessionToken: () => '',
    dispose() {},
  };
  if (availabilityMethod) {
    client.getFinalAvailabilityReadOnly = (courseId) => {
      calls.push(courseId);
      return Promise.resolve({ available: true, courseId });
    };
  }

  win.EUPlusMF_PUBLIC_ENABLED = true;
  win.EUPlusMF_SITE_ORIGIN = 'https://trilhas.eumaisempresa.com.br';
  win.EUPlusMF_BRIDGE_URL = 'https://script.google.com/macros/s/read-only-test/exec';
  win.EUPlusMF_BRIDGE_ORIGIN = 'https://script.google.com';
  win.EUPlusCourseClient = { createClient: () => client };
  win.EUPlusSyncUI = { mount: () => ({ panel: win.document.createElement('section') }) };
  win.EUPlusFrontStagingBridge = {
    getCourses: () => [],
    getLearningState: () => ({}),
    getProgress: () => ({}),
    replaceLearningState: () => true,
  };

  win.eval(ADAPTER_SOURCE);
  return { dom, win, calls };
}

test('adapter real expõe disponibilidade read-only no objeto EUPlusAssessmentClient usado por app.js', async () => {
  const { dom, win, calls } = loadRealAdapter();
  try {
    assert.equal(typeof win.EUPlusAssessmentClient.getFinalAvailabilityReadOnly, 'function');
    const result = await win.EUPlusAssessmentClient.getFinalAvailabilityReadOnly('curso-01');
    assert.deepEqual(JSON.parse(JSON.stringify(result)), { available: true, courseId: 'curso-01' });
    assert.deepEqual(calls, ['curso-01']);
  } finally {
    dom.window.close();
  }
});

test('adapter real falha fechado quando cliente não fornece a consulta read-only', async () => {
  const { dom, win, calls } = loadRealAdapter({ availabilityMethod: false });
  try {
    assert.equal(typeof win.EUPlusAssessmentClient.getFinalAvailabilityReadOnly, 'function');
    await assert.rejects(win.EUPlusAssessmentClient.getFinalAvailabilityReadOnly('curso-01'), /indisponível/);
    assert.deepEqual(calls, []);
  } finally {
    dom.window.close();
  }
});
