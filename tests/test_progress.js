const test = require('node:test');
const assert = require('node:assert/strict');
const { courseProgress } = require('../progress.js');

const course = {
  course_id: 'curso-01',
  modules: Array.from({ length: 7 }, (_, i) => ({ number: i + 1 })),
};

function fullState() {
  return {
    modules: { 'curso-01': Object.fromEntries(Array.from({ length: 7 }, (_, i) => [String(i + 1), { passed: true }])) },
    books: { 'curso-01': Object.fromEntries(Array.from({ length: 7 }, (_, i) => [String(i + 1), `Registro ${i + 1}`])) },
    assessments: { 'curso-01': { completed: true } },
  };
}

test('certificado só é liberado após 7 testes, 7 respostas no Book e mini-prova', () => {
  const result = courseProgress(course, fullState());
  assert.deepEqual(result, { modules: 7, books: 7, total: 7, assessment: true, profileTools: 0, profileToolsTotal: 0, complete: true });
});

test('autoavaliação de perfil pendente impede o certificado do curso de liderança', () => {
  const leadershipCourse = {
    course_id: 'curso-06',
    modules: Array.from({ length: 7 }, (_, i) => ({ number: i + 1, ...(i === 0 ? { leadership_profile_tool: { questions: [] } } : {}) })),
  };
  const state = {
    modules: { 'curso-06': Object.fromEntries(Array.from({ length: 7 }, (_, i) => [String(i + 1), { passed: true }])) },
    books: { 'curso-06': Object.fromEntries(Array.from({ length: 7 }, (_, i) => [String(i + 1), `Registro ${i + 1}`])) },
    assessments: { 'curso-06': { completed: true } },
  };
  assert.equal(courseProgress(leadershipCourse, state).complete, false);
  state.modules['curso-06']['1'].profile_complete = true;
  const result = courseProgress(leadershipCourse, state);
  assert.equal(result.profileTools, 1);
  assert.equal(result.profileToolsTotal, 1);
  assert.equal(result.complete, true);
});

test('um teste pendente impede a conclusão', () => {
  const state = fullState();
  state.modules['curso-01']['7'].passed = false;
  assert.equal(courseProgress(course, state).complete, false);
});

test('uma resposta vazia no Book impede a conclusão', () => {
  const state = fullState();
  state.books['curso-01']['4'] = '   ';
  const result = courseProgress(course, state);
  assert.equal(result.books, 6);
  assert.equal(result.complete, false);
});

test('mini-prova não concluída impede a conclusão', () => {
  const state = fullState();
  state.assessments['curso-01'].completed = false;
  assert.equal(courseProgress(course, state).complete, false);
});

test('estado vazio não libera certificado', () => {
  const result = courseProgress(course, {});
  assert.equal(result.complete, false);
  assert.equal(result.modules, 0);
  assert.equal(result.books, 0);
});
