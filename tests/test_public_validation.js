const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

function loadValidation(response) {
  const dom = new JSDOM(`<!doctype html><form id="validation-form"><input id="serial"><button id="validate-button" type="submit"></button></form><p id="validation-status"></p><section id="validation-result" hidden></section>`, {
    url: 'http://localhost/validar-certificado.html',
    runScripts: 'outside-only',
  });
  dom.window.EUPlusMF_BRIDGE_URL = 'https://bridge.example/exec';
  dom.window.EUPlusMF_BRIDGE_ORIGIN = 'https://bridge.example';
  dom.window.EUPlusCourseClient = {
    createTransport() {
      return { enabled: true, request: async () => response };
    },
  };
  dom.window.eval(fs.readFileSync(path.join(ROOT, 'validacao', 'validar-certificado.js'), 'utf8'));
  return dom;
}

async function submit(dom) {
  const { document } = dom.window;
  document.getElementById('serial').value = 'EU-GES01-' + 'A'.repeat(32);
  document.getElementById('validation-form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

test('consulta não solicita consentimento e exibe somente primeiro nome e data ISO válidos', async () => {
  const dom = loadValidation({ valid: true, firstName: 'Ana', date: '2026-12-28', courseName: 'não deve aparecer', serial: 'não deve aparecer' });
  const { document } = dom.window;
  assert.equal(document.querySelector('#public-consent'), null);
  assert.equal(document.querySelector('#revoke-public-consent'), null);
  await submit(dom);
  const result = document.getElementById('validation-result');
  assert.equal(result.hidden, false);
  assert.deepEqual(Array.from(result.querySelectorAll('dt')).map((node) => node.textContent), ['Primeiro nome', 'Data de conclusão']);
  assert.match(result.textContent, /Ana/);
  assert.match(result.textContent, /2026-12-28/);
  assert.doesNotMatch(result.textContent, /não deve aparecer/);
  dom.window.close();
});

test('consulta rejeita nome ou data fora do contrato mínimo', async () => {
  for (const response of [
    { valid: true, firstName: 'Ana Maria', date: '2026-12-28' },
    { valid: true, firstName: 'Ana', date: '2026-02-30' },
    { valid: true, firstName: 'Ana', date: '28/12/2026' },
    { valid: true, firstName: 'Ana' },
  ]) {
    const dom = loadValidation(response);
    await submit(dom);
    assert.equal(dom.window.document.getElementById('validation-result').hidden, true);
    assert.match(dom.window.document.getElementById('validation-status').textContent, /Nenhum registro ativo/);
    dom.window.close();
  }
});
