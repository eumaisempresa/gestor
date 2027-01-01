const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const app = read('app.js');
const syncUi = read('integrada/euplus-sync-ui.js');
const progress = read('integrada/euplus-course-progress.js');

test('prova oficial permanece fail-closed durante consulta, erro, sessão ausente e serviço desconectado', () => {
  assert.match(app, /Consultando disponibilidade da prova oficial/);
  assert.match(app, /Prova oficial indisponível: o serviço oficial não está conectado/);
  assert.match(app, /Prova oficial indisponível sem sessão autenticada/);
  assert.match(app, /não foi possível carregar o serviço/);
  assert.match(app, /finish\.disabled = true/);
  assert.match(app, /start\.disabled = true/);
  assert.match(app, /Inicie uma tentativa oficial para habilitar respostas e envio/);
});

test('mini-prova aplicada e prova oficial têm nomes e textos distintos', () => {
  assert.match(app, /Fazer mini-prova aplicada/);
  assert.match(app, /PROVA OFICIAL/);
  assert.match(app, /diferente da mini-prova aplicada de estudo/);
  assert.match(app, /Enviar avaliação oficial/);
});

test('emissão exige sessão, consentimento de emissão, nome completo e prova oficial >=70%', () => {
  assert.match(app, /hasFullCertificateName/);
  assert.match(app, /consent\.checked/);
  assert.match(app, /finalAssessment\.score >= 70/);
  assert.match(app, /Emissão bloqueada: entre na conta, aceite a emissão, informe o nome completo/);
  assert.match(app, /Books, quizzes, atividades e autoavaliação não são gates/);
  assert.match(app, /data-certificate-display-consent/);
  assert.match(app, /displayConsent\.checked = false/);
  assert.match(app, /exibição pública continua independente/);
});

test('cadastro mostra termos/privacidade, desabilita OTP sem e-mail válido e separa etapas', () => {
  assert.match(syncUi, /data-legal-links/);
  assert.match(syncUi, /Termos de uso/);
  assert.match(syncUi, /Política de privacidade/);
  assert.match(syncUi, /name="certificateIssueConsent"><span>Quero aceitar[\s\S]*?Consultar os termos \(seção 4\)/);
  assert.match(syncUi, /data-code-submit[^>]*Enviar código/);
  assert.match(syncUi, /disabled>Enviar código/);
  assert.match(syncUi, /validEmail\(email\)/);
  assert.match(syncUi, /Etapa 1: envie o código/);
  assert.match(syncUi, /Etapa 2: confirme o código/);
  assert.match(syncUi, /Concluir cadastro/);
});

test('consentimentos permanecem separados e sem autoaceite; salvamento só é prometido após opt-in', () => {
  assert.match(syncUi, /name="saveProgress"/);
  assert.match(syncUi, /name="newsConsent"/);
  assert.match(syncUi, /name="certificateIssueConsent"/);
  assert.match(syncUi, /name="certificateDisplayConsent"/);
  assert.match(syncUi, /As quatro escolhas começam desmarcadas/);
  assert.match(app, /accountSaveConsent/);
  assert.match(app, /Conta autenticada, mas o salvamento não foi autorizado/);
  assert.match(app, /Andamento salvo na conta somente após confirmação do serviço/);
});

test('progressão sincronizada não exige Book nem quiz para concluir módulos', () => {
  const completion = progress.match(/complete: modules\.length > 0[\s\S]*?assessment/)[0];
  assert.doesNotMatch(completion, /completedBooks/);
  assert.doesNotMatch(completion, /quiz/);
  assert.match(progress, /profileTools === profileModules\.length/);
});
