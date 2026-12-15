(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.EUPlusProgress = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MIN_BOOK_CHARS = 80;
  const MIN_ASSESSMENT_CHARS = 150;
  const MIN_ASSESSMENT_JUSTIFICATION_CHARS = 80;

  function hasMinimumText(value, minimum) {
    return typeof value === 'string' && value.trim().length >= minimum;
  }

  function shuffleOptionOrder(length, random = Math.random) {
    const order = Array.from({ length: Math.max(0, Number(length) || 0) }, (_, index) => index);
    for (let index = order.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(random() * (index + 1));
      [order[index], order[swapIndex]] = [order[swapIndex], order[index]];
    }
    return order;
  }

  function shuffleQuizOptions(options, random = Math.random) {
    return shuffleOptionOrder(Array.isArray(options) ? options.length : 0, random)
      .map((originalIndex) => ({ text: options[originalIndex], originalIndex }));
  }

  function courseProgress(course, state = {}) {
    const modules = Array.isArray(course.modules) ? course.modules : [];
    const courseId = course.course_id;
    const passedModules = modules.filter((module) => state.modules?.[courseId]?.[String(module.number)]?.passed === true).length;
    const savedBookAnswers = state.books?.[courseId];
    const bookAnswers = savedBookAnswers && typeof savedBookAnswers === 'object' ? savedBookAnswers : {};
    const completedBooks = modules.filter((module) => hasMinimumText(bookAnswers[String(module.number)], MIN_BOOK_CHARS)).length;
    const savedAssessment = state.assessments?.[courseId] || {};
    const criteria = Array.isArray(course.final_assessment?.rubric) ? course.final_assessment.rubric : [];
    const rubricComplete = criteria.length > 0 && criteria.every((_, index) => savedAssessment.rubric?.[String(index)] === true);
    const assessment = savedAssessment.completed === true
      && hasMinimumText(savedAssessment.text, MIN_ASSESSMENT_CHARS)
      && hasMinimumText(savedAssessment.justification, MIN_ASSESSMENT_JUSTIFICATION_CHARS)
      && rubricComplete;
    const profileToolModules = modules.filter((module) => module.leadership_profile_tool);
    const profileToolsTotal = profileToolModules.length;
    const profileTools = profileToolModules.filter((module) => state.modules?.[courseId]?.[String(module.number)]?.profile_complete === true).length;

    return {
      modules: passedModules,
      books: completedBooks,
      total: modules.length,
      assessment,
      profileTools,
      profileToolsTotal,
      complete: modules.length > 0 && passedModules === modules.length && completedBooks === modules.length && profileTools === profileToolsTotal && assessment,
    };
  }

  function hasLearnerProgress(state = {}) {
    return ['modules', 'books', 'assessments'].some((key) => Object.values(state[key] || {}).some((entry) => {
      if (typeof entry === 'string') return entry.trim().length > 0;
      return entry && typeof entry === 'object' && Object.keys(entry).length > 0;
    }));
  }

  function nextPendingStep(courses, state = {}) {
    if (!hasLearnerProgress(state)) return null;
    for (const course of Array.isArray(courses) ? courses : []) {
      const progress = courseProgress(course, state);
      if (progress.complete) continue;
      for (const module of Array.isArray(course.modules) ? course.modules : []) {
        const savedModule = state.modules?.[course.course_id]?.[String(module.number)] || {};
        const bookComplete = hasMinimumText(state.books?.[course.course_id]?.[String(module.number)], MIN_BOOK_CHARS);
        const profileComplete = !module.leadership_profile_tool || savedModule.profile_complete === true;
        if (savedModule.passed !== true || !bookComplete || !profileComplete) {
          const pending = savedModule.passed !== true ? 'teste' : !bookComplete ? 'Book' : 'autoavaliação';
          return { href: `#curso/${course.course_id}/modulo/${module.number}`, title: `${course.title} · módulo ${module.number} (${pending})` };
        }
      }
      return { href: `#prova/${course.course_id}`, title: `${course.title} · mini-prova` };
    }
    return { href: '#volume', title: 'volume final da trilha' };
  }

  return {
    MIN_BOOK_CHARS,
    MIN_ASSESSMENT_CHARS,
    MIN_ASSESSMENT_JUSTIFICATION_CHARS,
    hasMinimumText,
    shuffleOptionOrder,
    shuffleQuizOptions,
    courseProgress,
    hasLearnerProgress,
    nextPendingStep,
  };
});
