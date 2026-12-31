const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const VERSION = '20261231-certificate-record-1';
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

test('página principal referencia todos os JS alterados com a versão de sincronização atual', () => {
  for (const script of UPDATED_SCRIPTS) {
    const escaped = script.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(INDEX, new RegExp(`src="${escaped}\\?v=${VERSION}"`), `referência sem versão atual: ${script}`);
  }
});

test('página principal não conserva versões anteriores nos JS alterados', () => {
  for (const script of UPDATED_SCRIPTS) {
    const escaped = script.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = INDEX.match(new RegExp(`src="${escaped}\\?v=([^"\\s]+)"`));
    assert.ok(match, `script sem query version: ${script}`);
    assert.equal(match[1], VERSION, `versão divergente: ${script}`);
  }
});
