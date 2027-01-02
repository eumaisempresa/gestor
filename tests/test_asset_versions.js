const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const VERSION = '20270101-p0-findings-1';
const APP_VERSION = '20270101-mobile-focus-1';
const INDEX = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

const UPDATED_SCRIPTS = [
  'progress.js',
  'app.js',
  'euplus-mf-config.js',
  'integrada/euplus-course-client.js',
  'integrada/euplus-course-progress.js',
  'integrada/euplus-sync-ui.js',
  'euplus-sync-adapter.js',
];

test('página principal referencia app.js com a versão nova e os demais JS com suas versões atuais', () => {
  for (const script of UPDATED_SCRIPTS) {
    const escaped = script.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const expectedVersion = script === 'app.js' ? APP_VERSION : VERSION;
    assert.match(INDEX, new RegExp(`src="${escaped}\\?v=${expectedVersion}"`), `referência sem versão atual: ${script}`);
  }
});

test('página principal não conserva versões anteriores nos JS alterados', () => {
  for (const script of UPDATED_SCRIPTS) {
    const escaped = script.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = INDEX.match(new RegExp(`src="${escaped}\\?v=([^"\\s]+)"`));
    assert.ok(match, `script sem query version: ${script}`);
    const expectedVersion = script === 'app.js' ? APP_VERSION : VERSION;
    assert.equal(match[1], expectedVersion, `versão divergente: ${script}`);
  }
});
