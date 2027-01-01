const test = require('node:test');
const assert = require('node:assert/strict');
const { createClient } = require('../integrada/euplus-course-client.js');

function bridge() {
  const messages = [];
  let listener;
  const response = {
    length: 0,
    postMessage(message, origin) {
      messages.push({ message, origin });
      queueMicrotask(() => listener({
        origin,
        source: response,
        data: { channel: 'euplus-course-v1', type: 'response', requestId: message.requestId, ok: true, result: { saved: true } },
      }));
    },
  };
  const hostWindow = {
    location: { href: 'https://trilhas.eumaisempresa.com.br/gestor/' },
    addEventListener(type, callback) { if (type === 'message') listener = callback; },
    removeEventListener() {},
  };
  const document = {
    createElement() {
      return { contentWindow: { length: 1, frames: [response] }, style: {}, setAttribute() {}, parentNode: null };
    },
    body: {
      appendChild(frame) {
        frame.parentNode = { removeChild() {} };
        queueMicrotask(() => listener({
          origin: 'https://bridge.test',
          source: response,
          data: { channel: 'euplus-course-v1', type: 'ready' },
        }));
      },
    },
    documentElement: { appendChild() {} },
  };
  return { messages, hostWindow, document };
}

test('saveCourseProgress envia somente campos oficiais e não altera avaliação local', async () => {
  const b = bridge();
  const client = createClient({
    enabled: true,
    bridgeUrl: 'https://script.google.com/macros/s/test/exec',
    bridgeOrigin: 'https://bridge.test',
    frontId: 'gestor',
    window: b.hostWindow,
    document: b.document,
  });
  client.setSessionToken('synthetic-session', { emailVerified: true, saveProgressConsent: true });
  assert.equal(client.isOptedIn(), true);
  const progress = {
    modulos: { '1': { concluido: true, campoIndevido: 'remover' } },
    books: { '1': { concluido: true, text: 'x'.repeat(80) } },
    booksText: 'b'.repeat(80),
    evidences: 'e'.repeat(80),
    gestorProfileComplete: true,
    avaliacoes: { 'mini-prova': { concluida: true, score: 95, answer: 'estado local' } },
    campoIndevido: 'remover',
  };
  const before = JSON.parse(JSON.stringify(progress));

  await client.saveCourseProgress('curso-01', progress);

  assert.equal(b.messages.length, 1);
  const { message } = b.messages[0];
  assert.equal(message.action, 'mfSaveCourseProgress');
  assert.deepEqual(Object.keys(message.payload.progress).sort(), ['books', 'booksText', 'evidences', 'gestorProfileComplete', 'modulos']);
  assert.equal(Object.hasOwn(message.payload.progress, 'avaliacoes'), false);
  assert.equal(Object.hasOwn(message.payload.progress, 'campoIndevido'), false);
  assert.deepEqual(message.payload.progress.booksText, progress.booksText);
  assert.deepEqual(message.payload.progress.evidences, progress.evidences);
  assert.equal(message.payload.progress.gestorProfileComplete, true);
  assert.deepEqual(progress, before);
  assert.deepEqual(progress.avaliacoes, before.avaliacoes);
  client.dispose();
});
