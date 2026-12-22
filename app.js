(() => {
  'use strict';

  const STORAGE_KEY = 'euplus.gestor.progress.v1';
  const app = document.getElementById('app');
  const saveStatus = document.getElementById('save-status');
  let courses = [];
  // Conteúdo aberto: cadastro e sincronização são opcionais e não controlam a navegação.
  let accessMode = 'temporary';
  let accountIdentity = null;
  let state = emptyState();

  const CONTRIBUTION_MESSAGE = 'Você recebeu aqui conteúdo de qualidade, do tipo que normalmente custaria alto. Nós disponibilizamos para você crescer, com o EU+ ao seu lado, sem colocar preço no valor do seu desenvolvimento. Se a gratidão pelo que aprendeu te move, faça uma contribuição voluntária pelo link. E compartilhe e divulgue nossas trilhas de formação, para que outras pessoas também recebam.';

  function emptyState() {
    return { modules: {}, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} };
  }

  function persist(message) {
    if (typeof recordCompletionDates === 'function') recordCompletionDates();
    if (accessMode === 'account') {
      // Progresso de conta só é persistido pelo servidor após consentimento e confirmação.
      // A chave histórica local não é associada a uma identidade verificada: não ler nem gravar nela.
      saveStatus.textContent = message || 'Andamento atualizado neste navegador; aguardando confirmação da conta.';
    } else {
      saveStatus.textContent = accessMode === 'temporary' ? 'Conteúdo aberto. Nesta versão, o andamento, as respostas e os Books ficam somente na memória desta página: não são gravados em localStorage, não sincronizam com servidor e podem desaparecer ao recarregar ou fechar. Também não acompanham troca de navegador, perfil, dispositivo ou navegação privada. Use “Baixar cópia” quando disponível ou imprima/salve em PDF antes de sair.' : 'Valide seu e-mail para acessar a trilha.';
    }
    dispatchLearningChange('persist');
  }


  const LEARNING_SECTIONS = ['modules', 'books', 'assessments', 'certificates', 'profile', 'journey'];

  function cloneLearningState(value) { return JSON.parse(JSON.stringify(value)); }
  function isLearningSection(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
  function validateLearningState(snapshot) {
    return snapshot !== null && typeof snapshot === 'object' && !Array.isArray(snapshot)
      && LEARNING_SECTIONS.every((section) => Object.prototype.hasOwnProperty.call(snapshot, section) && isLearningSection(snapshot[section]));
  }
  // Shared/legacy localStorage copies are never attributable to a verified identity.

  function dispatchLearningChange(source, requiresConsent = false) {
    window.dispatchEvent(new CustomEvent('euplus:learning-change', {
      detail: { source, requiresConsent }
    }));
  }

  function getLearningState() {
    const snapshot = {};
    LEARNING_SECTIONS.forEach((section) => { snapshot[section] = cloneLearningState(state[section] || {}); });
    return snapshot;
  }

  function replaceLearningState(snapshot, isCurrent) {
    if (typeof isCurrent === 'function' && !isCurrent()) return false;
    if (!validateLearningState(snapshot)) return false;
    let nextState;
    try {
      nextState = { ...emptyState(), ...cloneLearningState(snapshot) };
    } catch (error) {
      saveStatus.textContent = 'O navegador não conseguiu restaurar os dados. O estado atual foi preservado.';
      return false;
    }
    if (typeof isCurrent === 'function' && !isCurrent()) return false;
    state = nextState;
    render();
    return true;
  }

  function el(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined && text !== null) element.textContent = String(text);
    return element;
  }

  function link(label, href, className = 'button button-secondary') {
    const a = el('a', className, label);
    a.href = href;
    return a;
  }

  function actionButton(label, className, callback) {
    const button = el('button', className, label);
    button.type = 'button';
    button.addEventListener('click', callback);
    return button;
  }

  function contributionInvitation() {
    const section = el('section', 'contribution-panel no-print');
    section.setAttribute('aria-label', 'Contribuição voluntária e compartilhamento');
    section.appendChild(el('p', 'contribution-message', CONTRIBUTION_MESSAGE));
    const actions = el('div', 'contribution-actions');
    const contribute = link('Contribuição voluntária', 'https://www.asaas.com/000/c/sn1pse2obv3fpi7w', 'button button-primary');
    const note = el('p', 'contribution-link-note', 'A contribuição é opcional e não condiciona acesso, andamento ou certificado.');
    note.id = 'contribution-link-note';
    contribute.setAttribute('aria-describedby', note.id);
    const status = el('p', 'status-line');
    status.setAttribute('role', 'status');
    const share = actionButton('Compartilhar esta trilha', 'button button-primary', async () => {
      const url = `${window.location.origin}${window.location.pathname}`;
      try {
        if (window.navigator.share) {
          await window.navigator.share({ title: document.title, text: CONTRIBUTION_MESSAGE, url });
          status.textContent = 'Obrigado por compartilhar as trilhas EU+.';
          return;
        }
        if (window.navigator.clipboard?.writeText) {
          await window.navigator.clipboard.writeText(url);
          status.textContent = 'Link da trilha copiado; compartilhe com quem possa se interessar.';
          return;
        }
        window.prompt('Copie o link da trilha para compartilhar:', url);
        status.textContent = 'Link da trilha pronto para copiar.';
      } catch (error) {
        status.textContent = error?.name === 'AbortError'
          ? 'Compartilhamento cancelado.'
          : 'Não foi possível compartilhar agora. Tente copiar o endereço da página.';
      }
    });
    actions.append(contribute, share);
    section.append(actions, note, status);
    return section;
  }

  function sectionHeading(eyebrow, title, copy) {
    const header = el('div', 'section-head');
    const lead = document.createElement('div');
    lead.append(el('p', 'eyebrow', eyebrow), el('h2', '', title));
    header.appendChild(lead);
    if (copy) header.appendChild(el('p', '', copy));
    return header;
  }

  function courseById(id) {
    return courses.find((course) => course.course_id === id);
  }

  function formatMinutes(minutes) {
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    return hours ? `${hours}h${String(remainder).padStart(2, '0')}` : `${remainder} min`;
  }

  function workloadLabel(workload) {
    if (!workload) return 'estimativa em atualização';
    const low = formatMinutes(workload.min_minutes);
    const high = formatMinutes(workload.max_minutes);
    return `≈${low}${workload.min_minutes === workload.max_minutes ? '' : `–${high}`}`;
  }

  function moduleState(courseId, moduleNumber) {
    return state.modules[courseId]?.[String(moduleNumber)] || {};
  }

  function ensureObject(parent, key, childKey) {
    if (!parent[key] || typeof parent[key] !== 'object') parent[key] = {};
    if (childKey && (!parent[key][childKey] || typeof parent[key][childKey] !== 'object')) parent[key][childKey] = {};
    return childKey ? parent[key][childKey] : parent[key];
  }

  function bookValue(courseId, moduleNumber) {
    return state.books[courseId]?.[String(moduleNumber)] || '';
  }

  function courseProgress(course) {
    return EUPlusProgress.courseProgress(course, state);
  }

  function progressBar(value, label) {
    const wrapper = el('div', 'progress-wrap');
    const track = el('div', 'progress-track');
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-label', label);
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '100');
    track.setAttribute('aria-valuenow', String(value));
    const fill = el('div', 'progress-fill');
    fill.style.width = `${value}%`;
    track.appendChild(fill);
    wrapper.appendChild(track);
    return wrapper;
  }

  function setMain(content) {
    app.replaceChildren(content);
    if (location.hash && location.hash !== '#trilha') app.scrollIntoView({ block: 'start', behavior: 'smooth' });
    else window.scrollTo({ top: 0, behavior: 'smooth' });
    app.focus({ preventScroll: true });
  }

  function renderHome() {
    const page = document.createElement('div');
    const hero = el('section', 'hero');
    const inner = el('div', 'hero-inner');
    const heroCopy = document.createElement('div');
    heroCopy.append(
      el('p', 'eyebrow', 'EU+ GESTOR · TRILHA DE GESTÃO'),
      el('h1', '', 'Mais direção. Melhor execução. Resultados sustentáveis.'),
      el('p', 'hero-intro', 'Uma trilha prática para quem lidera equipes, áreas ou iniciativas: clarifique a direção, alinhe prioridades, conduza a execução, desenvolva pessoas e acompanhe resultados com responsabilidade.'),
    );
    const actions = el('div', 'hero-actions');
    const nextStep = EUPlusProgress.nextPendingStep(courses, state);
    if (nextStep) actions.appendChild(link('Continuar de onde parei →', nextStep.href, 'button button-primary'));
    actions.append(link('Começar pelo Curso 1 →', `#curso/${courses[0].course_id}`, 'button button-secondary'), actionButton('Ver os 10 cursos', 'button button-dark', () => document.getElementById('lista-cursos')?.scrollIntoView({ behavior: 'smooth' })));
    heroCopy.appendChild(actions);
    if (nextStep) heroCopy.appendChild(el('p', 'continuation-note', `Próximo passo: ${nextStep.title}`));
    const totalPassed = courses.reduce((sum, course) => sum + courseProgress(course).modules, 0);
    const totalModules = courses.reduce((sum, course) => sum + course.modules.length, 0);
    const finishedCourses = courses.filter((course) => courseProgress(course).complete).length;
    const stat = el('aside', 'hero-stat');
    stat.setAttribute('aria-label', 'Resumo da jornada');
    stat.append(el('strong', '', '10'), el('span', '', 'cursos para desenvolver direção, execução e resultados no papel gerencial'), el('small', '', `${finishedCourses} de 10 cursos com requisitos do certificado concluídos · ${totalPassed} de ${totalModules} testes aprovados`));
    inner.append(heroCopy, stat);
    hero.appendChild(inner);
    page.appendChild(hero);

    const summary = el('section', 'overview-panel');
    const overviewTop = el('div', 'overview-top');
    const totalText = el('strong', '', `${totalPassed} de ${totalModules} testes de módulo aprovados`);
    const percent = totalModules ? Math.round((totalPassed / totalModules) * 100) : 0;
    overviewTop.append(totalText, el('span', '', `${percent}% da trilha`));
    summary.append(overviewTop, progressBar(percent, 'Progresso total dos testes de módulo'), el('p', 'progress-label', 'Cada curso também inclui uma mini-prova aplicada e um certificado próprio.'));
    page.appendChild(summary);

    const content = el('div', 'content-wrap');
    content.id = 'lista-cursos';
    content.appendChild(sectionHeading('O PERCURSO', 'Da direção à entrega sustentável', 'A trilha percorre o mandato do gestor, a tradução de prioridades, a execução, o desempenho, as decisões, a liderança, a delegação, a mudança, a governança e a integração de resultados.'));
    const grid = el('div', 'course-grid');
    courses.forEach((course, index) => {
      const progress = courseProgress(course);
      const card = el('article', 'course-card');
      const top = el('div', 'course-card-top');
      top.append(el('span', 'course-number', `CURSO ${String(index + 1).padStart(2, '0')} · ${course.modules.length} MÓDULOS`), el('span', 'pill', progress.complete ? 'Concluído' : `${progress.modules}/${progress.total} testes`));
      card.append(top, el('h3', '', course.title), el('p', '', course.summary), el('p', 'course-workload', `Dedicação estimada: ${workloadLabel(course.workload)}`));
      const mini = el('div', 'progress-mini');
      const profileStatus = progress.profileToolsTotal ? ` · ${progress.profileTools}/${progress.profileToolsTotal} perfil` : '';
      const activityStatus = progress.complete ? 'Atividades concluídas. O certificado ainda não está disponível para emissão.' : `${progress.books}/7 atividades do Book${profileStatus} · mini-prova ${progress.assessment ? 'concluída' : 'pendente'}`;
      mini.append(progressBar(Math.round(progress.modules / progress.total * 100), `Progresso em ${course.title}`), el('p', 'progress-label', activityStatus));
      card.append(mini, link(progress.complete ? 'Revisar curso' : 'Abrir curso →', `#curso/${course.course_id}`, 'button button-secondary'));
      grid.appendChild(card);
    });
    content.appendChild(grid);

    const steps = el('section', 'learning-steps');
    [['01 · Dê direção','Torne claros o mandato, os resultados esperados e as prioridades.'],['02 · Conduza a execução','Alinhe responsabilidades, apoie a equipe e resolva impedimentos.'],['03 · Aprenda com resultados','Acompanhe evidências, ajuste decisões e sustente melhorias.']].forEach(([title, copy]) => {
      const card = el('article', 'step-card');
      card.append(el('strong', '', title), el('p', '', copy));
      steps.appendChild(card);
    });
    content.appendChild(steps);
    page.appendChild(content);
    setMain(page);
  }

  function renderCourse(course) {
    const progress = courseProgress(course);
    const page = document.createElement('div');
    const heading = el('section', 'page-heading');
    heading.append(el('p', 'eyebrow', `EU+ GESTOR · ${course.course_id.replace('curso-', 'CURSO ')}`), el('h1', '', course.title), el('p', '', course.summary), el('p', '', course.objective));
    const meta = el('div', 'course-meta');
    meta.append(el('span', 'pill', '7 módulos'), el('span', 'pill', '1 teste por módulo'), el('span', 'pill', 'Book preenchível'), el('span', 'pill', 'Mini-prova aplicada'), el('span', 'pill', `Dedicação estimada ${workloadLabel(course.workload)}`));
    heading.appendChild(meta);
    const actions = el('div', 'heading-actions no-print');
    actions.append(link('Abrir o Book do curso', `#book/${course.course_id}`), link(progress.complete ? 'Ver certificado' : 'Requisitos do certificado', `#certificado/${course.course_id}`), link('Voltar à trilha', '#trilha'));
    heading.appendChild(actions);
    page.appendChild(heading);

    const wrap = el('div', 'content-wrap narrow');
    const percent = Math.round(progress.modules / progress.total * 100);
    const summary = el('section', 'panel');
    summary.append(el('div', 'overview-top'), progressBar(percent, `Progresso em ${course.title}`), el('p', 'progress-label', `${progress.modules} de 7 testes aprovados · ${progress.books} de 7 atividades do Book preenchidas${progress.profileToolsTotal ? ` · ${progress.profileTools} de ${progress.profileToolsTotal} autoavaliação de perfil` : ''} · mini-prova ${progress.assessment ? 'concluída' : 'pendente'}`), el('p', 'field-help', 'Estimativa calculada pelas atividades guiadas, cerca de 5 minutos por microaula e teste e 45 minutos para a mini-prova. O tempo real varia com a aplicação ao contexto de trabalho.'));
    wrap.appendChild(summary);
    wrap.appendChild(sectionHeading('SETE PASSOS', 'Escolha um módulo e aplique à sua gestão', 'Leia a microaula, experimente a atividade e responda ao teste. Suas anotações ficam no Book deste curso.'));
    const list = el('div', 'module-list');
    course.modules.forEach((module) => {
      const savedModule = moduleState(course.course_id, module.number);
      const passed = savedModule.passed && (!module.leadership_profile_tool || savedModule.profile_complete);
      const card = el('article', `module-card${passed ? ' is-done' : ''}`);
      card.append(el('span', 'module-index', passed ? '✓' : String(module.number)));
      const info = document.createElement('div');
      info.append(el('h3', '', module.title), el('p', '', module.outcome));
      card.append(info, link(passed ? 'Revisar módulo' : 'Abrir módulo →', `#curso/${course.course_id}/modulo/${module.number}`, 'button button-secondary'));
      list.appendChild(card);
    });
    wrap.appendChild(list);
    const assessment = el('section', 'assessment-card');
    assessment.append(el('p', 'eyebrow', 'FECHAMENTO DO CURSO'), el('h2', '', course.final_assessment.title), el('p', '', course.final_assessment.challenge), el('p', '', 'A mini-prova integra os aprendizados à gestão de uma equipe, área ou iniciativa existente: registre uma entrega concreta e faça uma autoavaliação pelos critérios apresentados.'), el('p', 'field-help', `Dedicação estimada para a mini-prova: ${course.final_assessment.estimated_minutes} minutos.`));
    assessment.appendChild(link(progress.assessment ? 'Revisar mini-prova' : 'Fazer mini-prova aplicada →', `#prova/${course.course_id}`, 'button button-secondary'));
    wrap.appendChild(assessment);
    page.appendChild(wrap);
    setMain(page);
  }


  function renderLeadershipProfile(course, module) {
    const tool = module.leadership_profile_tool;
    const section = el('section', 'leadership-profile');
    const labels = (tool.scale_labels || tool.scales || []).map((item) => typeof item === 'string' ? item : item.label).filter(Boolean);
    section.append(el('p', 'eyebrow', 'AUTOAVALIAÇÃO EDUCATIVA'), el('h2', '', tool.title || 'Meu mapa de preferências de liderança'), el('p', '', tool.intro || 'Responda pensando em situações reais de trabalho. Esta é uma reflexão educativa inspirada no DISC, não uma avaliação psicométrica.'));
    const saved = moduleState(course.course_id, module.number);
    const responses = { ...(saved.profile_answers || {}) };
    const form = document.createElement('form');
    const result = el('div', 'profile-results');
    const status = el('p', 'status-line');
    status.setAttribute('role', 'status');
    const styleFor = (option) => option.style || option.tendency || option.dimension || option.label || '';
    const textFor = (option) => option.text || option.label || String(option);
    tool.questions.forEach((question, questionIndex) => {
      const fieldset = document.createElement('fieldset');
      fieldset.className = 'profile-question';
      fieldset.appendChild(el('legend', '', question.prompt));
      question.options.forEach((option, optionIndex) => {
        const label = el('label', 'quiz-option');
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = `profile-${course.course_id}-${questionIndex}`;
        input.value = String(optionIndex);
        input.checked = Number(responses[String(questionIndex)]) === optionIndex;
        input.addEventListener('change', () => {
          responses[String(questionIndex)] = optionIndex;
          const records = ensureObject(state, 'modules');
          const courseRecords = ensureObject(records, course.course_id);
          const prior = courseRecords[String(module.number)] || {};
          courseRecords[String(module.number)] = { ...prior, profile_answers: { ...responses }, profile_complete: false };
          persist('Autoavaliação salva neste navegador.');
          status.textContent = 'Resposta registrada. Finalize todas as perguntas para ver seu mapa de preferências.';
          const moduleStatus = document.querySelector('.module-status');
          if (moduleStatus && prior.passed) moduleStatus.textContent = 'Autoavaliação de perfil pendente';
        });
        label.append(input, el('span', '', textFor(option)));
        fieldset.appendChild(label);
      });
      form.appendChild(fieldset);
    });
    const showResults = () => {
      const counts = Object.fromEntries(labels.map((label) => [label, 0]));
      Object.entries(responses).forEach(([questionIndex, optionIndex]) => {
        const option = tool.questions[Number(questionIndex)]?.options?.[Number(optionIndex)];
        const style = option ? styleFor(option) : '';
        if (Object.prototype.hasOwnProperty.call(counts, style)) counts[style] += 1;
      });
      const highest = Math.max(0, ...Object.values(counts));
      const leaders = labels.filter((label) => counts[label] === highest && highest > 0);
      result.replaceChildren(el('h3', '', leaders.length ? `Preferências mais frequentes nesta reflexão: ${leaders.join(' e ')}` : 'Seu mapa de preferências'));
      const interpretations = tool.interpretations || tool.four_interpretations || [];
      labels.forEach((label) => {
        const interpretation = Array.isArray(interpretations)
          ? interpretations.find((item) => (item.style || item.label || item.tendency) === label)
          : interpretations?.[label];
        const card = el('article', 'profile-result-card');
        card.append(el('h4', '', `${label} · ${counts[label] || 0}`));
        if (interpretation?.strengths) card.append(el('p', '', `Contribuições possíveis: ${interpretation.strengths}`));
        if (interpretation?.watch_out) card.append(el('p', '', `Ponto de atenção: ${interpretation.watch_out}`));
        if (interpretation?.growth_question) card.append(el('p', '', `Pergunta para desenvolvimento: ${interpretation.growth_question}`));
        result.appendChild(card);
      });
      result.append(el('p', 'field-help', tool.result_note || 'Use o resultado como hipótese para reflexão e conversa, não como rótulo, diagnóstico ou medida de competência.'));
    };
    const submit = actionButton(saved.profile_complete ? 'Atualizar meu mapa' : 'Ver meu mapa de preferências', 'button button-secondary', () => {});
    submit.type = 'submit';
    form.append(status, submit);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (tool.questions.some((_, index) => responses[String(index)] === undefined)) {
        status.textContent = 'Responda a todas as perguntas antes de ver o resultado.';
        return;
      }
      const records = ensureObject(state, 'modules');
      const courseRecords = ensureObject(records, course.course_id);
      const prior = courseRecords[String(module.number)] || {};
      courseRecords[String(module.number)] = { ...prior, profile_answers: { ...responses }, profile_complete: true };
      persist('Autoavaliação concluída e salva neste navegador.');
      status.textContent = 'Reflexão concluída. Registre no Book o que reconhece e o que quer experimentar.';
      submit.textContent = 'Atualizar meu mapa';
      showResults();
      const moduleStatus = document.querySelector('.module-status');
      if (moduleStatus && prior.passed) moduleStatus.textContent = 'Módulo concluído';
    });
    section.append(form, result);
    if (saved.profile_complete) {
      status.textContent = 'Autoavaliação concluída. Você pode revisar suas respostas e atualizar o mapa.';
      showResults();
    }
    return section;
  }

  function renderModule(course, module) {
    const page = document.createElement('div');
    const heading = el('section', 'page-heading');
    heading.append(el('p', 'eyebrow', `${course.title} · MÓDULO ${module.number} DE 7`), el('h1', '', module.title), el('p', '', module.outcome));
    const actions = el('div', 'heading-actions no-print');
    actions.append(link('← Voltar ao curso', `#curso/${course.course_id}`), link('Abrir Book', `#book/${course.course_id}`));
    heading.appendChild(actions);
    page.appendChild(heading);

    const wrap = el('div', 'content-wrap');
    const layout = el('div', 'module-layout');
    const main = el('article', 'panel lesson-copy');
    main.append(el('p', 'eyebrow', 'MICROAULA'), el('h2', '', 'Uma decisão para levar à gestão'));
    module.lesson.split(/\n\s*\n/).filter(Boolean).forEach((paragraph) => main.appendChild(el('p', '', paragraph)));
    const activity = el('section', 'callout');
    activity.append(el('h3', '', 'Experimente agora'), el('p', '', module.activity));
    main.appendChild(activity);
    appendOfficialSources(main, module.official_sources);
    if (module.leadership_profile_tool) main.appendChild(renderLeadershipProfile(course, module));
    const bookLabel = el('label', 'field-label', 'Registre no Book deste curso');
    const bookHelp = el('p', 'field-help', `Mínimo de ${EUPlusProgress.MIN_BOOK_CHARS} caracteres. Este é um modo temporário: a resposta fica disponível durante este acesso, mas recarregar ou fechar a página pode fazer os dados se perderem. Esta versão não confirma salvamento em conta. Você pode imprimir ou salvar o Book em PDF.`);
    const bookArea = el('textarea', 'text-area');
    bookArea.id = 'book-answer';
    bookArea.value = bookValue(course.course_id, module.number);
    bookLabel.htmlFor = bookArea.id;
    main.append(bookLabel, el('p', 'book-prompt', module.book_prompt), bookArea, bookHelp, characterCounter(bookArea, EUPlusProgress.MIN_BOOK_CHARS, 'Resposta do Book'));
    bookArea.addEventListener('input', () => {
      const book = ensureObject(state, 'books');
      ensureObject(book, course.course_id)[String(module.number)] = bookArea.value;
      persist();
    });

    const side = el('aside', 'panel');
    side.append(el('p', 'eyebrow', 'TESTE DO MÓDULO'), el('h2', '', 'Confira seu entendimento'));
    const form = document.createElement('form');
    const quizId = `quiz-${course.course_id}-${module.number}`;
    const fieldset = document.createElement('fieldset');
    fieldset.className = 'quiz-options';
    const legend = el('legend', '', module.quiz.question);
    fieldset.appendChild(legend);
    const saved = moduleState(course.course_id, module.number);
    const pendingNotice = el('p', 'status-line pending-test-notice', 'Teste do módulo pendente. Você pode avançar sem concluí-lo; os testes dos módulos são exigidos apenas para elegibilidade ao certificado.');
    pendingNotice.setAttribute('role', 'note');
    pendingNotice.hidden = saved.passed === true;
    EUPlusProgress.shuffleQuizOptions(module.quiz.options).forEach(({ text, originalIndex }) => {
      const label = el('label', 'quiz-option');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = quizId;
      input.value = String(originalIndex);
      input.checked = Number(saved.selected) === originalIndex;
      label.append(input, el('span', '', text));
      fieldset.appendChild(label);
    });
    const feedback = el('p', 'status-line');
    feedback.setAttribute('role', 'status');
    const priorFeedback = () => {
      if (saved.passed) {
        feedback.className = 'feedback';
        feedback.textContent = `Teste aprovado. ${module.quiz.explanation}`;
      } else if (saved.selected !== undefined && saved.selected !== null) {
        feedback.className = 'feedback error';
        feedback.textContent = `Resposta registrada. ${module.quiz.explanation} Você pode tentar outra opção após revisar a microaula.`;
      }
    };
    priorFeedback();
    form.append(fieldset, actionButton('Conferir resposta', 'button', () => {}), feedback);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const checked = form.querySelector('input[type="radio"]:checked');
      if (!checked) {
        feedback.className = 'status-line';
        feedback.textContent = 'Escolha uma opção para conferir.';
        return;
      }
      const selected = Number(checked.value);
      const progress = ensureObject(state, 'modules');
      const courseModules = ensureObject(progress, course.course_id);
      const old = courseModules[String(module.number)] || {};
      const correct = selected === module.quiz.answer_index;
      courseModules[String(module.number)] = { ...old, selected, passed: old.passed === true || correct };
      const passed = courseModules[String(module.number)].passed;
      const moduleDone = passed && (!module.leadership_profile_tool || courseModules[String(module.number)].profile_complete);
      persist(correct ? 'Teste aprovado e progresso atualizado neste navegador.' : 'Resposta registrada. Revise e tente novamente.');
      feedback.className = correct ? 'feedback' : 'feedback error';
      feedback.textContent = correct ? `Resposta adequada. ${module.quiz.explanation}` : `Ainda não. ${module.quiz.explanation} Revise a microaula, escolha outra opção e tente novamente.`;
      const index = side.querySelector('.module-status');
      if (index) index.textContent = moduleDone ? 'Módulo concluído' : passed ? 'Autoavaliação de perfil pendente' : 'Teste pendente';
      if (correct) pendingNotice.hidden = true;
      if (correct) checked.focus();
    });
    const submit = form.querySelector('button');
    submit.type = 'submit';
    side.appendChild(form);
    const savedModuleComplete = saved.passed && (!module.leadership_profile_tool || saved.profile_complete);
    const moduleStatusText = savedModuleComplete ? 'Módulo concluído' : saved.passed && module.leadership_profile_tool ? 'Autoavaliação de perfil pendente' : 'Teste pendente';
    const moduleStatus = el('p', 'module-status status-line', moduleStatusText);
    side.appendChild(moduleStatus);
    layout.append(main, side);
    wrap.appendChild(layout);
    wrap.appendChild(pendingNotice);

    const nav = el('div', 'actions-row no-print');
    const prev = course.modules.find((item) => item.number === module.number - 1);
    const next = course.modules.find((item) => item.number === module.number + 1);
    if (prev) nav.appendChild(link('← Módulo anterior', `#curso/${course.course_id}/modulo/${prev.number}`));
    if (next) nav.appendChild(link('Próximo módulo →', `#curso/${course.course_id}/modulo/${next.number}`));
    else nav.appendChild(link('Mini-prova aplicada →', `#prova/${course.course_id}`));
    wrap.appendChild(nav);
    page.appendChild(wrap);
    setMain(page);
  }

  function profileField(labelText, key, placeholder = '') {
    const label = el('label', 'field-label', labelText);
    const input = el('input', 'text-input');
    input.type = 'text';
    input.value = state.profile[key] || '';
    input.placeholder = placeholder;
    input.addEventListener('input', () => {
      state.profile[key] = input.value;
      persist();
    });
    label.htmlFor = `profile-${key}`;
    input.id = `profile-${key}`;
    const group = document.createElement('div');
    group.append(label, input);
    return group;
  }

  function textAreaField(labelText, value, placeholder, onInput, id) {
    const group = document.createElement('div');
    const label = el('label', 'field-label', labelText);
    const area = el('textarea', 'text-area');
    area.id = id;
    area.value = value || '';
    if (placeholder) area.placeholder = placeholder;
    label.htmlFor = id;
    area.addEventListener('input', () => onInput(area.value));
    group.append(label, area);
    return group;
  }

  function characterCounter(area, minimum, label) {
    const counter = el('p', 'field-help');
    const update = () => {
      const count = area.value.trim().length;
      counter.textContent = `${label}: ${count}/${minimum} caracteres${count < minimum ? ` · faltam ${minimum - count}` : ' · mínimo atingido'}`;
    };
    area.addEventListener('input', update);
    update();
    return counter;
  }

  function appendOfficialSources(container, sources) {
    if (!Array.isArray(sources) || !sources.length) return;
    const section = el('section', 'official-sources');
    section.appendChild(el('h3', '', 'Fontes oficiais para aprofundar'));
    const list = document.createElement('ul');
    sources.forEach((source) => {
      const item = document.createElement('li');
      const anchor = el('a', 'official-source-link', source.title);
      anchor.href = source.url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      item.append(anchor, el('span', 'source-institution', source.institution));
      if (source.relevance) item.appendChild(el('p', 'source-relevance', source.relevance));
      list.appendChild(item);
    });
    section.appendChild(list);
    container.appendChild(section);
  }

  function renderBook(course) {
    const page = document.createElement('div');
    const heading = el('section', 'page-heading');
    const bookDescription = course.book_description || 'Este caderno reúne suas respostas dos sete módulos e ajuda a transformar aprendizados em ações de gestão. O modo temporário mantém as respostas disponíveis durante este acesso, mas recarregar ou fechar a página pode fazer os dados se perderem. Esta versão não confirma salvamento em conta. Você pode imprimir ou salvar em PDF pelo botão disponível.';
    heading.classList.add('no-print');
    heading.append(el('p', 'eyebrow', `EU+ GESTOR · BOOK DO CURSO`), el('h1', '', course.title), el('p', '', bookDescription), el('p', 'field-help', `Cada resposta de módulo precisa ter pelo menos ${EUPlusProgress.MIN_BOOK_CHARS} caracteres para contar como atividade concluída.`));
    const actions = el('div', 'heading-actions no-print');
    actions.append(actionButton('Imprimir / salvar em PDF', 'button button-primary', () => window.print()), link('Voltar ao curso', `#curso/${course.course_id}`));
    heading.appendChild(actions);
    page.appendChild(heading);

    const wrap = el('div', 'content-wrap narrow');
    const cover = el('section', 'book-cover print-document');
    cover.append(el('p', 'eyebrow', 'CADERNO DE TRABALHO'), el('h2', '', `Book · ${course.title}`), el('p', '', bookDescription));
    const coverGrid = el('div', 'book-cover-grid');
    const nameGroup = profileField('Nome (opcional)', 'name', 'Como gostaria de identificar este caderno');
    const projectGroup = profileField('Equipe / área (opcional)', 'project', 'Nome da equipe ou área');
    coverGrid.append(nameGroup, projectGroup);
    cover.appendChild(coverGrid);
    wrap.appendChild(cover);
    course.modules.forEach((module) => {
      const section = el('section', 'book-module print-document');
      section.append(el('p', 'eyebrow', `MÓDULO ${String(module.number).padStart(2, '0')}`), el('h3', '', module.title), el('p', 'book-prompt', module.book_prompt));
      const label = el('label', 'field-label', 'Minha resposta / registro');
      const area = el('textarea', 'text-area');
      area.id = `book-${course.course_id}-${module.number}`;
      area.value = bookValue(course.course_id, module.number);
      label.htmlFor = area.id;
      area.addEventListener('input', () => {
        ensureObject(state, 'books', course.course_id)[String(module.number)] = area.value;
        persist();
      });
      section.append(label, area);
      section.appendChild(characterCounter(area, EUPlusProgress.MIN_BOOK_CHARS, 'Resposta do Book'));
      wrap.appendChild(section);
    });
    const closing = el('section', 'book-module print-document');
    closing.append(el('p', 'eyebrow', 'SÍNTESE DO CURSO'), el('h3', '', 'O que mudou no meu entendimento?'));
    closing.appendChild(textAreaField('O que aprendi, o que continua incerto e qual será meu próximo passo?', state.journey[course.course_id] || '', 'Registre sua síntese e uma ação que pretende experimentar.', (value) => { state.journey[course.course_id] = value; persist(); }, `journey-${course.course_id}`));
    wrap.appendChild(closing);
    page.appendChild(wrap);
    setMain(page);
  }

  function renderAssessment(course) {
    const page = document.createElement('div');
    const heading = el('section', 'page-heading');
    heading.append(el('p', 'eyebrow', `EU+ GESTOR · MINI-PROVA APLICADA`), el('h1', '', course.final_assessment.title), el('p', '', course.final_assessment.challenge), el('p', '', `Entregável: ${course.final_assessment.deliverable}`));
    const actions = el('div', 'heading-actions no-print');
    actions.append(link('← Voltar ao curso', `#curso/${course.course_id}`), link('Abrir Book', `#book/${course.course_id}`));
    heading.appendChild(actions);
    page.appendChild(heading);
    const wrap = el('div', 'content-wrap narrow');
    const panel = el('section', 'assessment-card');
    panel.append(el('p', 'eyebrow', 'APLIQUE À GESTÃO'), el('h2', '', 'Prepare uma entrega pequena e concreta'), el('p', '', 'Use uma equipe, área ou iniciativa existente como contexto. A mini-prova é uma atividade de aprendizagem e autoavaliação, não uma nota externa.'));
    const saved = state.assessments[course.course_id] || {};
    const deliverableField = textAreaField('Sua entrega (mínimo de 150 caracteres)', saved.text || '', 'Descreva o artefato, a decisão, o teste ou o plano que produziu. Inclua contexto suficiente para você retomar depois.', (value) => {
      const assessment = ensureObject(state, 'assessments');
      assessment[course.course_id] = { ...assessment[course.course_id], text: value, completed: false };
      persist();
      status.textContent = 'Mini-prova alterada. Revise a entrega e os critérios e conclua novamente.';
      finish.textContent = 'Concluir mini-prova';
    }, `assessment-${course.course_id}`);
    const deliverableArea = deliverableField.querySelector('textarea');
    deliverableField.appendChild(characterCounter(deliverableArea, EUPlusProgress.MIN_ASSESSMENT_CHARS, 'Sua entrega'));
    panel.appendChild(deliverableField);
    const justificationField = textAreaField('Justificativa das escolhas (mínimo de 80 caracteres)', saved.justification || '', 'Explique por que escolheu essa abordagem, quais critérios usou e o que observará para revisar a decisão.', (value) => {
      const assessment = ensureObject(state, 'assessments');
      assessment[course.course_id] = { ...assessment[course.course_id], justification: value, completed: false };
      persist();
      status.textContent = 'Justificativa alterada. Revise a entrega e os critérios e conclua novamente.';
      finish.textContent = 'Concluir mini-prova';
    }, `assessment-justification-${course.course_id}`);
    justificationField.appendChild(characterCounter(justificationField.querySelector('textarea'), EUPlusProgress.MIN_ASSESSMENT_JUSTIFICATION_CHARS, 'Justificativa'));
    panel.appendChild(justificationField);
    panel.appendChild(el('h3', '', 'Revise sua entrega'));
    panel.appendChild(el('p', '', 'Marque os critérios que sua entrega atende. Você pode voltar, editar e revisar a mini-prova.'));
    const rubric = el('div', 'rubric');
    course.final_assessment.rubric.forEach((criterion, index) => {
      const label = el('label', '');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = Boolean(saved.rubric?.[String(index)]);
      input.addEventListener('change', () => {
        const assessment = ensureObject(state, 'assessments');
        if (!assessment[course.course_id]) assessment[course.course_id] = { text: '', rubric: {}, completed: false };
        if (!assessment[course.course_id].rubric) assessment[course.course_id].rubric = {};
        assessment[course.course_id].rubric[String(index)] = input.checked;
        assessment[course.course_id].completed = false;
        persist();
        status.textContent = 'Mini-prova alterada. Revise a entrega e os critérios e conclua novamente.';
        finish.textContent = 'Concluir mini-prova';
      });
      label.append(input, el('span', '', criterion));
      rubric.appendChild(label);
    });
    panel.appendChild(rubric);
    const status = el('p', 'status-line');
    status.setAttribute('role', 'status');
    const savedRubricComplete = course.final_assessment.rubric.every((_, index) => saved.rubric?.[String(index)] === true);
    const savedValid = saved.completed === true
      && EUPlusProgress.hasMinimumText(saved.text, EUPlusProgress.MIN_ASSESSMENT_CHARS)
      && EUPlusProgress.hasMinimumText(saved.justification, EUPlusProgress.MIN_ASSESSMENT_JUSTIFICATION_CHARS)
      && savedRubricComplete;
    status.textContent = savedValid ? 'Mini-prova concluída nesta trilha.' : saved.completed ? 'Suas respostas anteriores foram preservadas; complete novamente os mínimos de texto e a rubrica para validar a conclusão.' : 'Para concluir, escreva a entrega e a justificativa com os mínimos indicados e marque os critérios que atende.';
    const finish = actionButton(savedValid ? 'Atualizar conclusão' : 'Concluir mini-prova', 'button button-primary', () => {
      const text = panel.querySelector(`#assessment-${course.course_id}`).value.trim();
      const justification = panel.querySelector(`#assessment-justification-${course.course_id}`).value.trim();
      const checks = Array.from(rubric.querySelectorAll('input[type="checkbox"]'));
      if (!EUPlusProgress.hasMinimumText(text, EUPlusProgress.MIN_ASSESSMENT_CHARS)) { status.textContent = `A entrega precisa ter pelo menos ${EUPlusProgress.MIN_ASSESSMENT_CHARS} caracteres.`; panel.querySelector(`#assessment-${course.course_id}`).focus(); return; }
      if (!EUPlusProgress.hasMinimumText(justification, EUPlusProgress.MIN_ASSESSMENT_JUSTIFICATION_CHARS)) { status.textContent = `A justificativa precisa ter pelo menos ${EUPlusProgress.MIN_ASSESSMENT_JUSTIFICATION_CHARS} caracteres.`; panel.querySelector(`#assessment-justification-${course.course_id}`).focus(); return; }
      if (checks.some((input) => !input.checked)) { status.textContent = 'Revise os critérios e marque os que sua entrega atende antes de concluir.'; return; }
      const assessment = ensureObject(state, 'assessments');
      assessment[course.course_id] = { ...assessment[course.course_id], text, justification, completed: true };
      persist('Mini-prova concluída e salva neste navegador.');
      status.textContent = 'Mini-prova concluída. Para liberar o certificado, aprove os sete testes, preencha as atividades do Book e conclua as autoavaliações previstas.';
      renderAssessment(course);
    });
    panel.append(status, finish);
    const certificate = link('Ver requisitos do certificado →', `#certificado/${course.course_id}`, 'button button-secondary');
    const actionsRow = el('div', 'actions-row no-print');
    actionsRow.appendChild(certificate);
    panel.appendChild(actionsRow);
    if (courseProgress(course).assessment) {
      const invitation = contributionInvitation();
      panel.appendChild(invitation);
      const hideInvitation = () => {
        invitation.remove();
        panel.removeEventListener('input', hideInvitation);
        panel.removeEventListener('change', hideInvitation);
      };
      panel.addEventListener('input', hideInvitation);
      panel.addEventListener('change', hideInvitation);
    }
    wrap.appendChild(panel);
    page.appendChild(wrap);
    setMain(page);
  }

  function renderCertificate(course) {
    const page = document.createElement('div');
    const wrap = el('div', 'certificate-wrap');
    const progress = courseProgress(course);
    const heading = el('div', 'no-print');
    heading.append(el('p', 'eyebrow', 'EU+ GESTOR · RECONHECIMENTO'), el('h1', '', 'Certificado de conclusão'), el('p', '', `Para liberar o certificado de ${course.title}, aprove os sete testes, preencha as sete atividades do Book, conclua as autoavaliações previstas e a mini-prova aplicada.`));
    const req = el('section', 'panel');
    req.append(el('h2', '', 'Requisitos'), el('p', '', `${progress.modules} de 7 testes de módulo aprovados.`), el('p', '', `${progress.books} de 7 atividades do Book preenchidas.`));
    if (progress.profileToolsTotal) req.append(el('p', '', `${progress.profileTools} de ${progress.profileToolsTotal} autoavaliação de perfil concluída.`));
    req.append(el('p', '', `Mini-prova aplicada: ${progress.assessment ? 'concluída' : 'pendente'}.`));
    const status = el('p', progress.complete ? 'feedback' : 'feedback error', progress.complete ? 'Atividades concluídas. O certificado ainda não está disponível para emissão.' : 'Continue pelo curso: aprove os sete testes, preencha as sete atividades do Book, conclua as autoavaliações previstas e finalize a mini-prova aplicada.');
    req.appendChild(status);
    wrap.append(heading, req);
    if (progress.complete) {
      const form = el('section', 'panel no-print');
      const label = el('label', 'field-label', 'Nome para o certificado');
      label.htmlFor = `certificate-name-${course.course_id}`;
      const input = el('input', 'text-input');
      input.id = label.htmlFor;
      input.type = 'text';
      input.autocomplete = 'name';
      const savedCertificate = state.certificates[course.course_id] || {};
      input.value = savedCertificate.name || '';
      const certStatus = el('p', 'status-line');
      const paper = el('section', 'certificate-paper print-document hidden');
      paper.setAttribute('aria-label', `Certificado EU+ Gestor: ${course.title}`);
      const learning = el('section', 'certificate-learning print-document hidden');
      learning.setAttribute('aria-label', 'Registro de aprendizagem dos sete módulos');
      const print = actionButton('Imprimir / salvar em PDF', 'button button-secondary hidden', () => window.print());
      function updatePaper(certificate) {
        const completedDate = new Date(certificate.prepared_at).toLocaleDateString('pt-BR');
        const signatures = el('div', 'certificate-signatures');
        const authorSignature = el('div', 'certificate-signature');
        const signature = document.createElement('img');
        signature.className = 'certificate-signature-image';
        signature.src = 'assets/bruno-vieira-signature.png';
        signature.alt = 'Assinatura de Bruno Vieira';
        authorSignature.append(signature, el('div', 'signature-rule'), el('strong', '', 'Bruno Vieira'), el('span', '', 'Administrador · CRA-ES 28692 · registro em 22/09/2020'));
        signatures.append(authorSignature);
        const watermark = el('div', 'certificate-watermark');
        watermark.setAttribute('aria-hidden', 'true');
        const wordmark = el('span', 'watermark-eu', 'EU');
        wordmark.appendChild(el('sup', 'watermark-plus', '+'));
        watermark.appendChild(wordmark);
        learning.replaceChildren(el('h2', '', 'Registro de aprendizado · 7 módulos'));
        course.modules.forEach((module) => {
          const row = el('div', 'certificate-learning-row');
          row.append(el('strong', '', `${String(module.number).padStart(2, '0')} · ${module.title}`), el('span', '', module.outcome));
          learning.appendChild(row);
        });
        learning.appendChild(preparedInvitation);
        const verification = el('div', 'certificate-verification');
        verification.append(el('p', '', 'Código de verificação: reservado para Apps Script'), el('p', '', 'Página de validação: reservada para Apps Script'));
        paper.replaceChildren(
          watermark,
          el('div', 'certificate-mark', 'EU+'),
          el('h1', 'certificate-title', 'Certificado de Formação do Gestor'),
          el('p', 'certificate-slogan', 'Registro de conclusão · trilha de formação'),
          el('p', 'certificate-track', 'Trilha de formação: EU+ Gestor · Papel e Mandato do Gestor'),
          el('p', '', 'Certificamos que'),
          el('p', 'certificate-name', input.value.trim()),
          el('p', '', 'concluiu a jornada de aprendizagem do curso'),
          el('p', 'certificate-course', course.title),
          el('p', 'certificate-workload', `Carga horária estimada: ${workloadLabel(course.workload)}`),
          el('p', 'certificate-note', 'Concluiu os sete módulos, testes formativos, atividades de Book e a mini-prova aplicada à gestão.'),
          el('p', 'certificate-date', `Data de conclusão registrada: ${completedDate}`),
          signatures,
          verification,
          el('p', 'certificate-legal', 'Certificado emitido nos termos do art. 42 da Lei nº 9.394/1996 (LDB).'),
          el('p', 'certificate-footnote', 'Este é um registro de conclusão de curso, não uma credencial acadêmica oficial. Não equivale a diploma, não implica credenciamento pelo MEC e não habilita ao exercício profissional.')
        );
      }
      const consentLabel = el('label', 'euplus-consent-check');
      const consent = document.createElement('input');
      consent.type = 'checkbox';
      consent.id = `certificate-consent-${course.course_id}`;
      consent.checked = false;
      const consentText = el('span', '', 'Li e concordo com o registro permanente do meu nome completo impresso, curso, data, código de verificação e status, e autorizo a emissão quando o serviço de validação estiver ativo.');
      consentLabel.append(consent, consentText);
      const show = actionButton('Emitir certificado', 'button button-primary', () => {
        const name = input.value.trim();
        if (name.length < 3 || name.split(/\s+/).filter(Boolean).length < 2) { certStatus.textContent = 'Informe o nome completo para solicitar o certificado.'; input.focus(); return; }
        if (!consent.checked) { certStatus.textContent = 'Marque o consentimento explícito antes de emitir, imprimir ou exportar.'; return; }
        certStatus.textContent = 'Emissão bloqueada: o serviço de validação precisa ser ativado antes de gerar, imprimir ou exportar um certificado.';
        paper.classList.add('hidden'); learning.classList.add('hidden'); print.classList.add('hidden');
      });
      input.addEventListener('input', () => {
        paper.classList.add('hidden');
        learning.classList.add('hidden');
        preparedInvitation.classList.add('hidden');
        print.classList.add('hidden');
        certStatus.textContent = '';
        persist();
      });
      form.append(label, input, el('p', 'field-help', 'O cadastro é necessário para solicitar certificado, mas a emissão está bloqueada até o serviço de validação ser ativado.'), consentLabel, el('div', 'actions-row no-print'));
      form.querySelector('.actions-row').append(show, print);
      form.appendChild(certStatus);
      const preparedInvitation = contributionInvitation();
      preparedInvitation.classList.add('hidden');
      preparedInvitation.classList.remove('no-print');
      wrap.append(form, paper, learning);
      if (savedCertificate.prepared && savedCertificate.name && savedCertificate.prepared_at && false) {
        updatePaper(savedCertificate);
        paper.classList.remove('hidden');
        learning.classList.remove('hidden');
        preparedInvitation.classList.remove('hidden');
        print.classList.remove('hidden');
        certStatus.textContent = 'Certificado preparado. Você pode imprimir ou salvar em PDF.';
      }
    }
    const nav = el('div', 'actions-row no-print');
    nav.append(link('Voltar ao curso', `#curso/${course.course_id}`), link('Voltar à trilha', '#trilha'));
    wrap.appendChild(nav);
    page.appendChild(wrap);
    setMain(page);
  }

  function renderVolume() {
    const page = document.createElement('div');
    const heading = el('section', 'page-heading');
    heading.append(el('p', 'eyebrow', 'EU+ GESTOR · VOLUME FINAL'), el('h1', '', 'Meu volume de gestão'), el('p', '', 'Os dez Books reunidos em um volume. Acrescente uma síntese final para registrar como sua direção, execução e liderança evoluíram.'));
    const actions = el('div', 'heading-actions no-print');
    actions.append(actionButton('Imprimir / salvar volume em PDF', 'button button-primary', () => window.print()), link('Voltar à trilha', '#trilha'));
    heading.appendChild(actions);
    page.appendChild(heading);
    const wrap = el('div', 'content-wrap');
    const cover = el('section', 'book-cover print-document');
    cover.append(el('p', 'eyebrow', 'EU+ GESTOR'), el('h2', '', 'Volume da jornada'), el('p', '', 'Um registro de perguntas, evidências, experiências e decisões reunido ao longo dos dez cursos.'));
    const grid = el('div', 'book-cover-grid');
    grid.append(profileField('Nome (opcional)', 'name', 'Como gostaria de identificar seu volume'), profileField('Equipe / área', 'project', 'Nome da equipe ou área'));
    cover.appendChild(grid);
    wrap.appendChild(cover);
    courses.forEach((course, index) => {
      const chapter = el('section', 'volume-chapter print-document');
      chapter.append(el('p', 'eyebrow', `CURSO ${String(index + 1).padStart(2, '0')}`), el('h2', '', course.title), el('p', '', course.summary));
      course.modules.forEach((module) => {
        const entry = el('div', 'book-module');
        entry.append(el('h3', '', `M${module.number} · ${module.title}`), el('p', 'book-prompt', module.book_prompt), el('p', '', bookValue(course.course_id, module.number) || 'Resposta ainda não registrada.'));
        chapter.appendChild(entry);
      });
      const synthesisLabel = el('label', 'field-label', 'Síntese deste curso');
      const synthesisArea = el('textarea', 'text-area');
      synthesisArea.id = `synthesis-${course.course_id}`;
      synthesisArea.value = state.journey[course.course_id] || '';
      synthesisLabel.htmlFor = synthesisArea.id;
      synthesisArea.addEventListener('input', () => { state.journey[course.course_id] = synthesisArea.value; persist(); });
      chapter.append(synthesisLabel, synthesisArea);
      wrap.appendChild(chapter);
    });
    const final = el('section', 'volume-chapter print-document');
    final.append(el('p', 'eyebrow', 'SÍNTESE DA JORNADA'), el('h2', '', 'O que vou levar para os próximos 90 dias?'));
    const prompts = [
      ['A equipe, área ou iniciativa que conduzo', 'journeyIdea'],
      ['As evidências mais importantes sobre desempenho e resultados', 'journeyEvidence'],
      ['O que ajustei na direção ou execução — e por quê', 'journeyLearning'],
      ['Três próximos passos, com datas ou sinais de conclusão', 'journeyNext']
    ];
    prompts.forEach(([label, key]) => final.appendChild(textAreaField(label, state.journey[key] || '', 'Escreva sua síntese.', (value) => { state.journey[key] = value; persist(); }, `journey-${key}`)));
    wrap.appendChild(final);
    page.appendChild(wrap);
    setMain(page);
  }

  function render() {
    if (!courses.length) {
      const page = el('section', 'loading-panel');
      page.append(el('p', 'eyebrow', 'EU+'), el('h1', '', 'Preparando sua trilha'), el('p', '', 'Os cursos e materiais estão sendo carregados.'));
      setMain(page);
      return;
    }
    document.querySelectorAll('[data-nav]').forEach((item) => {
      const current = item.dataset.nav === (location.hash.startsWith('#volume') ? 'volume' : 'trilha');
      if (current) item.setAttribute('aria-current', 'page'); else item.removeAttribute('aria-current');
    });
    const parts = decodeURIComponent(location.hash.replace(/^#/, '')).split('/');
    if (parts[0] === 'volume') { renderVolume(); return; }
    if (parts[0] === 'curso' && parts[1]) {
      const course = courseById(parts[1]);
      if (!course) { renderHome(); return; }
      if (parts[2] === 'modulo' && parts[3]) {
        const module = course.modules.find((item) => item.number === Number(parts[3]));
        if (module) { renderModule(course, module); return; }
      }
      renderCourse(course);
      return;
    }
    if (parts[0] === 'book' && parts[1]) {
      const course = courseById(parts[1]);
      if (course) { renderBook(course); return; }
    }
    if (parts[0] === 'prova' && parts[1]) {
      const course = courseById(parts[1]);
      if (course) { renderAssessment(course); return; }
    }
    if (parts[0] === 'certificado' && parts[1]) {
      const course = courseById(parts[1]);
      if (course) { renderCertificate(course); return; }
    }
    renderHome();
  }

  const exportButton = document.getElementById('export-backup');
  const clearButton = document.getElementById('clear-data');
  function clearLearningState(reason) {
    state = emptyState();
    if (reason) saveStatus.textContent = reason;
    render();
    dispatchLearningChange('identity-clear', true);
    return true;
  }
  function updateAccountControls() {
    exportButton.hidden = accessMode !== 'account';
    clearButton.hidden = accessMode !== 'account';
    saveStatus.textContent = accessMode === 'account' ? 'Cadastro ativo somente quando a sincronização for confirmada pelo serviço.' : 'Conteúdo aberto. Nesta versão, o andamento, as respostas e os Books ficam somente na memória desta página: não são gravados em localStorage, não sincronizam com servidor e podem desaparecer ao recarregar ou fechar. Também não acompanham troca de navegador, perfil, dispositivo ou navegação privada. Use “Baixar cópia” quando disponível ou imprima/salve em PDF antes de sair.';
  }
  exportButton.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), app: 'EU+ Gestor', state: getLearningState() }, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'euplus-gestor-meu-progresso.json';
    a.click();
    URL.revokeObjectURL(url);
    saveStatus.textContent = 'Cópia do progresso baixada para este dispositivo.';
  });
  clearButton.addEventListener('click', () => {
    if (!window.confirm('Apagar o andamento desta sessão? Isso não apaga os dados da sua conta EU+ nem cópias legadas deste navegador.')) return;
    state = emptyState();
    saveStatus.textContent = 'A cópia local foi apagada; o progresso da conta permanece.';
    render();
    dispatchLearningChange('clear-data', true);
  });
  window.addEventListener('beforeprint', () => {
    document.querySelectorAll('#app textarea, #app input[type="text"]').forEach((field) => {
      const mirror = el('div', 'print-value', field.value || ' ');
      field.insertAdjacentElement('afterend', mirror);
      field.classList.add('print-value-source');
    });
  });
  window.addEventListener('afterprint', () => {
    document.querySelectorAll('.print-value').forEach((element) => element.remove());
    document.querySelectorAll('.print-value-source').forEach((field) => field.classList.remove('print-value-source'));
  });
  window.addEventListener('hashchange', () => {
    if (saveStatus.textContent.includes('Teste aprovado')) saveStatus.textContent = accessMode === 'account' ? 'Seu andamento está associado à sua conta.' : 'Conteúdo aberto. Nesta versão, o andamento, as respostas e os Books ficam somente na memória desta página: não são gravados em localStorage, não sincronizam com servidor e podem desaparecer ao recarregar ou fechar. Também não acompanham troca de navegador, perfil, dispositivo ou navegação privada. Use “Baixar cópia” quando disponível ou imprima/salve em PDF antes de sair.';
    render();
  });
  let curriculumLoading = false;
  let curriculumLoaded = false;
  function syncCourseList() {
    return courses.map((course) => ({
      course_id: course.course_id,
      modules: (Array.isArray(course.modules) ? course.modules : []).map((module) => ({ number: module.number, leadership_profile_tool: module.leadership_profile_tool === true })),
      final_assessment: { rubric: Array.isArray(course.final_assessment && course.final_assessment.rubric) ? course.final_assessment.rubric.map(() => true) : [] }
    }));
  }
  function normalizeLegacyState(legacy) {
    const normalized = {};
    LEARNING_SECTIONS.forEach((section) => { normalized[section] = cloneLearningState(legacy[section] || {}); });
    return normalized;
  }
  window.EUPlusFrontStagingBridge = {
    getCourses: function () { return syncCourseList(); },
    getProgress: function (course) { return window.EUPlusCourseSyncProgress.deriveCourseMarkers(course, state, 'gestor'); },
    getLearningState: getLearningState,
    clearLearningState: clearLearningState,
    replaceLearningState: replaceLearningState,
    getMode: function () { return accessMode; },
    normalizeLegacy: normalizeLegacyState
  };
  function loadCurriculum() {
    if (accessMode === 'locked' || curriculumLoading) return;
    if (curriculumLoaded) { render(); return; }
    curriculumLoading = true;
    fetch('./data/cursos.json')
      .then((response) => { if (!response.ok) throw new Error('Não foi possível carregar o manifesto dos cursos.'); return response.json(); })
      .then(async (manifest) => {
        if (!Array.isArray(manifest) || manifest.length !== 10) throw new Error('A trilha precisa conter os 10 cursos previstos.');
        courses = await Promise.all(manifest.map(async (course) => {
          if (!Array.isArray(course.module_files) || course.module_files.length !== 7) throw new Error(`${course.course_id} precisa apontar para os sete arquivos de módulo.`);
          const modules = await Promise.all(course.module_files.map(async (file, index) => {
            const response = await fetch(`./data/${file}`);
            if (!response.ok) throw new Error(`Não foi possível carregar ${course.course_id}, módulo ${index + 1}.`);
            const module = await response.json();
            if (module.number !== index + 1) throw new Error(`A ordem dos arquivos de ${course.course_id} está inconsistente.`);
            return module;
          }));
          return { ...course, modules };
        }));
        curriculumLoaded = true;
        curriculumLoading = false;
        render();
      })
      .catch((error) => {
        curriculumLoading = false;
        const panel = el('section', 'loading-panel');
        panel.append(el('p', 'eyebrow', 'EU+ GESTOR'), el('h1', '', 'Não foi possível abrir os cursos'), el('p', '', `${error.message} Se você abriu o arquivo diretamente, inicie um servidor local conforme as instruções do README.`), link('Recarregar', '#trilha'));
        setMain(panel);
      });
  }
  window.addEventListener('euplus:access-mode-changed', (event) => {
    const detail = event.detail || {};
    if (detail.frontId && detail.frontId !== 'gestor') return;
    // Eventos de expiração/bloqueio nunca fecham conteúdo público nem rotas diretas.
    const nextMode = detail.mode === 'account' ? 'account' : 'temporary';
    const nextIdentity = typeof detail.identityKey === 'string' ? detail.identityKey : '';
    if (accessMode === 'account' && nextMode !== 'account') {
      clearLearningState('A sessão da conta foi encerrada; o estado local foi limpo.');
      accountIdentity = null;
    } else if (nextMode === 'account' && accountIdentity && nextIdentity && accountIdentity !== nextIdentity) {
      clearLearningState('A conta ativa mudou; o estado anterior foi removido.');
    }
    if (nextMode === 'account') accountIdentity = nextIdentity || accountIdentity;
    accessMode = nextMode;
    updateAccountControls();
    // clearLearningState() may render while the previous mode is still active.
    // Render again after committing the new mode so logout/expiration cannot leave
    // a previously visible Book (or any other learning screen) in the main area.
    render();
    if (accessMode === 'account' && detail.isNewAccount === true) saveStatus.textContent = 'Andamento local pronto; confirmação do salvamento em conta pendente.';
    if (accessMode === 'temporary') saveStatus.textContent = 'Conteúdo aberto. Nesta versão, o andamento, as respostas e os Books ficam somente na memória desta página: não são gravados em localStorage, não sincronizam com servidor e podem desaparecer ao recarregar ou fechar. Também não acompanham troca de navegador, perfil, dispositivo ou navegação privada. Use “Baixar cópia” quando disponível ou imprima/salve em PDF antes de sair.';
    loadCurriculum();
  });
  updateAccountControls();
  render();
  loadCurriculum();
  window.dispatchEvent(new CustomEvent('euplus:front-ready'));
})();
