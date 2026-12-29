const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'integrada', 'euplus-sync-ui.js'), 'utf8');
test('fluxo legado V8 não é executável: V22 não expõe passe temporário nem consentimento automático', () => {
  assert.doesNotMatch(source, /requestCourseAccessCode|verifyCourseAccessCode|consentLearning/);
  assert.match(source, /data-action="register-start"/);
  assert.match(source, /data-action="login-start"/);
  assert.match(source, /saveProgress/);
});
test('V22 mantém conflito e troca explícita de identidade sem sobrescrever silenciosamente', async () => {
  const ui = require('../integrada/euplus-sync-ui.js'); let state = { modules: { local: { concluida: true } }, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} };
  const remote = { modules: { remote: { concluida: true } }, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} };
  const c = ui.createCoordinator({ client: { getLearningState: async () => ({ found: true, revision: 4, state: remote }), saveLearningState: async () => ({ saved: true, revision: 5 }) }, getState: () => state, clearState: () => { state = { modules: {}, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} }; }, replaceState: (next) => { state = next; return true; } });
  c.setIdentity('identity-a'); await assert.rejects(c.syncAll(), (e) => e.conflict === true); await c.resolveConflict('remote'); assert.deepEqual(state, remote); c.setIdentity('identity-b'); assert.deepEqual(state.modules, {}); c.close();
});
