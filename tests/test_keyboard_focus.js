const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

 function createApp(url = 'http://localhost/gestor/', { includeAccessPanel = true } = {}) {
  const dom = new JSDOM(HTML, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  if (!includeAccessPanel) window.document.getElementById('euplus-sync-root')?.remove();
  window.scrollTo = () => {};
  window.HTMLElement.prototype.scrollIntoView = () => {};
  const focusCalls = [];
  window.__focusCalls = focusCalls;
  const nativeFocus = window.HTMLElement.prototype.focus;
  window.HTMLElement.prototype.focus = function (...args) {
    if (this.id === 'app' || this.id === 'euplus-sync-root') focusCalls.push(this);
    return nativeFocus.apply(this, args);
  };
  window.fetch = async (requestedUrl) => {
    const pathname = new URL(String(requestedUrl), window.location.href).pathname;
    const relativePath = pathname.replace(/^\/gestor\//, '');
    const filePath = path.join(ROOT, relativePath);
    try {
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return { ok: true, json: async () => data };
    } catch {
      return { ok: false, json: async () => ({}) };
    }
  };
  window.eval(fs.readFileSync(path.join(ROOT, 'progress.js'), 'utf8'));
  window.eval(fs.readFileSync(path.join(ROOT, 'integrada', 'euplus-course-progress.js'), 'utf8'));
  window.eval(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'));
  return dom;
}

async function waitForCatalog(window) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (window.document.querySelectorAll('#app .course-card').length === 10) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail('O catálogo real não terminou de renderizar dentro do limite do teste.');
}

async function waitForCourseRoute(window) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (window.document.querySelector('#app .page-heading')) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail('A rota de curso não terminou de renderizar dentro do limite do teste.');
}

function firstSequentialTabStop(document) {
  return [...document.querySelectorAll(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )].find((element) => !element.closest('[hidden]'));
}

function navigateHash(window, hash) {
  window.history.replaceState(null, '', hash);
  window.dispatchEvent(new window.HashChangeEvent('hashchange'));
}

test('catálogo inicial sem hash ou com #trilha mantém o primeiro Tab no skip-link e rerenders não roubam foco', async () => {
  for (const url of ['http://localhost/gestor/', 'http://localhost/gestor/#trilha']) {
    const dom = createApp(url);
    const { window } = dom;
    try {
      await waitForCatalog(window);
      const main = window.document.getElementById('app');
      const skipLink = window.document.querySelector('.skip-link');
      assert.equal(window.document.activeElement, window.document.body, `não focar main no carregamento inicial (${url})`);
      assert.equal(firstSequentialTabStop(window.document), skipLink, 'skip-link deve ser o primeiro ponto de tabulação');

      firstSequentialTabStop(window.document).focus();
      assert.equal(window.document.activeElement, skipLink, 'a primeira posição Tab deve ser o skip-link');
      window.EUPlusFrontStagingBridge.clearLearningState();
      assert.equal(window.document.activeElement, skipLink, 'limpeza/rerender do mesmo catálogo não deve focar main');
      window.dispatchEvent(new window.CustomEvent('euplus:access-mode-changed', {
        detail: { frontId: 'gestor', mode: 'temporary' }
      }));
      assert.equal(window.document.activeElement, skipLink, 'rerender automático de acesso no mesmo catálogo não deve focar main');
      assert.notEqual(window.document.activeElement, main);
    } finally {
      dom.window.close();
    }
  }
});

test('hashes #acesso e #euplus-sync-root continuam focando o destino dedicado após carregamento e rerender', async () => {
  for (const hash of ['#acesso', '#euplus-sync-root']) {
    const dom = createApp(`http://localhost/gestor/${hash}`);
    const { window } = dom;
    try {
      await waitForCatalog(window);
      const accessRoot = window.document.getElementById('euplus-sync-root');
      assert.equal(window.document.activeElement, accessRoot, `${hash} deve focar o painel de acesso`);
      assert.equal(accessRoot.getAttribute('tabindex'), '-1');
      window.EUPlusFrontStagingBridge.clearLearningState();
      assert.equal(window.document.activeElement, accessRoot, `${hash} deve preservar o foco após rerender automático`);
    } finally {
      dom.window.close();
    }
  }
});

test('transições reais para curso, volume e #trilha continuam focando main', async () => {
  const dom = createApp();
  const { window } = dom;
  try {
    await waitForCatalog(window);
    const main = window.document.getElementById('app');
    for (const [hash, expectedText] of [
      ['#curso/curso-01', 'Papel e Mandato do Gestor'],
      ['#volume', 'Meu volume de gestão'],
      ['#trilha', 'Mais direção. Melhor execução. Resultados sustentáveis.']
    ]) {
      navigateHash(window, hash);
      assert.equal(window.document.activeElement, main, `transição real ${hash} mantém o foco programático em main`);
      assert.ok(main.textContent.includes(expectedText), `destino ${hash} deve renderizar seu conteúdo`);
    }
  } finally {
    dom.window.close();
  }
});

test('deep link inicial e transição durante loading só focam main após currículo final', async () => {
  const direct = createApp('http://localhost/gestor/#curso/curso-01');
  const directWindow = direct.window;
  const directMain = directWindow.document.getElementById('app');
  assert.equal(directWindow.__focusCalls.includes(directMain), false, 'não consumir foco na tela inicial de loading');
  await waitForCourseRoute(directWindow);
  assert.equal(directWindow.document.activeElement, directMain, 'deep link direto foca main ao terminar de carregar');
  assert.ok(directMain.querySelector('.page-heading'));
  direct.window.close();

  const transitioning = createApp();
  const { window } = transitioning;
  const main = window.document.getElementById('app');
  navigateHash(window, '#curso/curso-01');
  assert.notEqual(window.document.activeElement, main, 'transição pendente não foca o loading');
  await waitForCourseRoute(window);
  assert.equal(window.document.activeElement, main, 'a transição mantém o pedido até a rota final');
  transitioning.window.close();
});

test('hashes de acesso usam fallback main quando o painel está ausente no início e em transições', async () => {
  for (const hash of ['#acesso', '#euplus-sync-root']) {
    const initial = createApp(`http://localhost/gestor/${hash}`, { includeAccessPanel: false });
    await waitForCatalog(initial.window);
    assert.equal(initial.window.document.activeElement, initial.window.document.getElementById('app'), `${hash}: fallback inicial`);
    initial.window.close();

    const changed = createApp();
    await waitForCatalog(changed.window);
    changed.window.document.getElementById('euplus-sync-root').remove();
    navigateHash(changed.window, hash);
    assert.equal(changed.window.document.activeElement, changed.window.document.getElementById('app'), `${hash}: fallback após hashchange`);
    changed.window.close();
  }
});

test('regra global de foco usa dourado escuro sem mudar largura nem offset', () => {
  const styles = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  assert.match(styles, /a:focus-visible,button:focus-visible,input:focus-visible,textarea:focus-visible\{outline:3px solid #8A672D;outline-offset:3px\}/);
});


test('transições para ambos hashes de acesso focam painel quando presente', async () => {
  const dom = createApp();
  const { window } = dom;
  await waitForCatalog(window);
  const root = window.document.getElementById('euplus-sync-root');
  for (const hash of ['#acesso', '#euplus-sync-root']) {
    navigateHash(window, hash);
    assert.equal(window.document.activeElement, root, `${hash} deve focar painel na transição`);
  }
  dom.window.close();
});
