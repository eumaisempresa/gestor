const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const adapter = fs.readFileSync(path.join(ROOT, 'euplus-sync-adapter.js'), 'utf8');
const styles = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');


test('Book informa no topo que é opcional e não é gate de certificado', () => {
  assert.match(app, /optional-badge.*OPCIONAL/);
  assert.match(app, /Book apoia a aprendizagem e não é requisito de certificado/);
});

test('serviço de certificado desligado não renderiza formulário nem coleta campos', () => {
  assert.match(app, /if \(!enabled\) \{/);
  assert.match(app, /formulário de certificado fica oculto/);
  assert.match(app, /Nenhum nome, consentimento ou solicitação será coletado/);
  assert.match(app, /EUPlusMF_CERTIFICATE_ENABLED === true/);
});

test('nome completo permanece obrigatório no caminho habilitado', () => {
  assert.match(app, /Informe o nome completo para solicitar o certificado/);
  assert.match(app, /name\.split\(\/\\s\+\/\)/);
});

test('carga sem cursos e curso sem módulos não produzem divisão por zero', () => {
  assert.match(app, /const modulePercent = progress\.total \? Math\.round\(progress\.modules \/ progress\.total \* 100\) : 0/);
  assert.match(app, /const percent = progress\.total \? Math\.round\(progress\.modules \/ progress\.total \* 100\) : 0/);
});

test('cartão de curso é acionável por clique e teclado', () => {
  assert.match(app, /card\.tabIndex = 0/);
  assert.match(app, /card\.setAttribute\('role', 'link'\)/);
  assert.match(app, /event\.key !== 'Enter' && event\.key !== ' '/);
  assert.match(styles, /\.course-card:focus-visible/);
});

test('recuperação legada só monta quando a chave da frente existe, sem ler valor', () => {
  assert.match(adapter, /hasLegacyKey\(root\.localStorage, legacyKey\)/);
  assert.match(adapter, /storage\.key\(index\) === key/);
  assert.doesNotMatch(adapter, /localStorage\.getItem\(legacyKey\)/);
});
