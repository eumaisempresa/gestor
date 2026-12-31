const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MIN_BOOK_CHARS,
  MIN_ASSESSMENT_CHARS,
  MIN_ASSESSMENT_JUSTIFICATION_CHARS,
  hasMinimumText,
  shuffleQuizOptions,
  courseProgress,
  hasLearnerProgress,
  nextPendingStep,
} = require('../progress.js');

const course = {
  course_id: 'curso-01',
  title: 'Curso para teste',
  modules: Array.from({ length: 7 }, (_, i) => ({ number: i + 1 })),
  final_assessment: { rubric: ['critério 1', 'critério 2', 'critério 3'] },
};

function fullState(courseId = 'curso-01') {
  return {
    modules: { [courseId]: Object.fromEntries(Array.from({ length: 7 }, (_, i) => [String(i + 1), { passed: true }])) },
    books: { [courseId]: Object.fromEntries(Array.from({ length: 7 }, (_, i) => [String(i + 1), `Registro ${i + 1}: ${'x'.repeat(90)}`])) },
    assessments: { [courseId]: {
      completed: true,
      text: 'Entrega aplicada: ' + 'x'.repeat(160),
      justification: 'Justificativa: ' + 'y'.repeat(90),
      rubric: { '0': true, '1': true, '2': true },
      serverSubmitted: true,
    } },
  };
}

function assessmentState(courseId = 'curso-01', checked = 3) {
  return {
    assessments: { [courseId]: {
      completed: true,
      text: 'Entrega aplicada: ' + 'x'.repeat(160),
      justification: 'Justificativa: ' + 'y'.repeat(90),
      rubric: Object.fromEntries(Array.from({ length: 3 }, (_, i) => [String(i), i < checked])),
      serverSubmitted: true,
    } },
  };
}

test('mínimos de texto contam caracteres após remover espaços externos', () => {
  assert.equal(MIN_BOOK_CHARS, 80);
  assert.equal(MIN_ASSESSMENT_CHARS, 150);
  assert.equal(MIN_ASSESSMENT_JUSTIFICATION_CHARS, 80);
  assert.equal(hasMinimumText('x'.repeat(79), 80), false);
  assert.equal(hasMinimumText(`  ${'x'.repeat(80)}  `, 80), true);
  assert.equal(hasMinimumText('   ', 1), false);
});

test('estado local completo não promove certificado sem confirmação do backend', () => {
  const result = courseProgress(course, fullState());
  assert.deepEqual(result, { modules: 7, books: 7, total: 7, assessment: false, assessmentScore: 0, profileTools: 0, profileToolsTotal: 0, complete: false });
  assert.equal(courseProgress(course, assessmentState()).complete, false);
});

test('autoavaliação de perfil é opcional para o certificado do curso de liderança', () => {
  const leadershipCourse = {
    course_id: 'curso-06',
    modules: Array.from({ length: 7 }, (_, i) => ({ number: i + 1, ...(i === 0 ? { leadership_profile_tool: { questions: [] } } : {}) })),
    final_assessment: course.final_assessment,
  };
  const state = fullState('curso-06');
  assert.equal(courseProgress(leadershipCourse, state).complete, false);
  state.modules['curso-06']['1'].profile_complete = true;
  const result = courseProgress(leadershipCourse, state);
  assert.equal(result.profileTools, 1);
  assert.equal(result.profileToolsTotal, 1);
  assert.equal(result.complete, false);
});

test('um teste pendente não altera a autoridade server-side da avaliação final', () => {
  const state = fullState();
  state.modules['curso-01']['7'].passed = false;
  assert.equal(courseProgress(course, state).complete, false);
});

test('Book abaixo de 80 caracteres preserva o texto, sem promover avaliação local', () => {
  const state = fullState();
  state.books['curso-01']['4'] = 'Resposta antiga preservada';
  const result = courseProgress(course, state);
  assert.equal(result.books, 6);
  assert.equal(result.complete, false);
});

test('rascunho de avaliação nunca é comprovação server-side', () => {
  const state = fullState();
  state.assessments['curso-01'].completed = false;
  assert.equal(courseProgress(course, state).complete, false);
  state.assessments['curso-01'].completed = true;
  state.assessments['curso-01'].text = 'x'.repeat(149);
  assert.equal(courseProgress(course, state).complete, false);
  state.assessments['curso-01'].text = 'x'.repeat(150);
  state.assessments['curso-01'].justification = 'y'.repeat(79);
  assert.equal(courseProgress(course, state).complete, false);
  state.assessments['curso-01'].justification = 'y'.repeat(80);
  state.assessments['curso-01'].rubric['1'] = false;
  assert.equal(courseProgress(course, state).complete, false);
});

test('pontuação local abaixo de 70% não libera o certificado', () => {
  const result = courseProgress(course, assessmentState('curso-01', 2));
  assert.equal(result.assessmentScore, 0);
  assert.equal(result.complete, false);
});

test('embaralhar opções mantém texto e índice canônico associados', () => {
  const options = ['distrator A', 'resposta correta', 'distrator B', 'distrator C'];
  const answerIndex = 1;
  const shuffled = shuffleQuizOptions(options, () => 0);
  assert.deepEqual(shuffled.map((option) => option.originalIndex).sort(), [0, 1, 2, 3]);
  assert.notDeepEqual(shuffled.map((option) => option.originalIndex), [0, 1, 2, 3]);
  shuffled.forEach(({ text, originalIndex }) => assert.equal(text, options[originalIndex]));
  assert.equal(shuffled.find((option) => option.originalIndex === answerIndex).text, options[answerIndex]);
});

test('Continuar aponta para a avaliação final pendente ou volume final', () => {
  assert.equal(nextPendingStep([course], {}), null);
  const state = {
    modules: { 'curso-01': { '1': { passed: true } } },
    books: { 'curso-01': { '1': 'x'.repeat(80) } },
  };
  assert.deepEqual(nextPendingStep([course], state), { href: '#prova/curso-01', title: 'Curso para teste · avaliação final (0% · mínimo 70%)' });
  state.modules['curso-01'] = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [String(i + 1), { passed: true }]));
  state.books['curso-01'] = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [String(i + 1), 'x'.repeat(80)]));
  assert.equal(nextPendingStep([course], state).href, '#prova/curso-01');
  const complete = fullState();
  assert.deepEqual(nextPendingStep([course], complete), { href: '#prova/curso-01', title: 'Curso para teste · avaliação final (0% · mínimo 70%)' });
});

test('estado vazio não libera certificado nem mostra continuação; progresso em Books é reconhecido', () => {
  const result = courseProgress(course, {});
  assert.equal(result.complete, false);
  assert.equal(result.modules, 0);
  assert.equal(result.books, 0);
  assert.equal(hasLearnerProgress({}), false);
  assert.equal(nextPendingStep([course], {}), null);
  assert.equal(hasLearnerProgress({ books: { 'curso-01': { '1': 'rascunho' } } }), true);
});
