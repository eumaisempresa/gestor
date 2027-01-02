(() => {
  'use strict';

  const STORAGE_KEY = 'euplus.gestor.progress.v1';
  const app = document.getElementById('app');
  const saveStatus = document.getElementById('save-status');
  let courses = [];
  let pendingRouteFocusHash = location.hash && location.hash !== '#trilha' ? location.hash : null;
  // Conteúdo aberto: cadastro e sincronização são opcionais e não controlam a navegação.
  let accessMode = 'temporary';
  let accountIdentity = null;
  let accountSaveConsent = false;
  let state = emptyState();
  // Credenciais privadas de revogação ficam somente em memória nesta aba.
  // Nunca entram no estado de aprendizagem, URL, exportação ou mensagens de log.
  let privateRevocationCredentials = [];
  // Emissões assíncronas ficam vinculadas à identidade que as iniciou. A geração
  // invalida retornos atrasados depois de logout ou troca de conta.
  let identityGeneration = 0;
  let pendingCertificateIssue = null;
  let discardNextCertificateDelivery = false;
  // A tentativa oficial vive no servidor, mas seus controles vivem nesta tela.
  // Uma restauração assíncrona do progresso não pode destruir esse fechamento.
  let activeOfficialAttempt = null;

  const CONTRIBUTION_MESSAGE = 'Você recebeu aqui conteúdo de qualidade, do tipo que normalmente custaria alto. Nós disponibilizamos para você crescer, com o EU+ ao seu lado, sem colocar preço no valor do seu desenvolvimento. Se a gratidão pelo que aprendeu te move, faça uma contribuição voluntária pelo link. E compartilhe e divulgue nossas trilhas de formação, para que outras pessoas também recebam.';

  function emptyState() {
    return { modules: {}, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} };
  }

  function persist(message) {
    if (typeof recordCompletionDates === 'function') recordCompletionDates();
    if (accessMode === 'account' && accountSaveConsent) {
      // Progresso de conta só é persistido pelo servidor após consentimento e confirmação.
      // A chave histórica local não é associada a uma identidade verificada: não ler nem gravar nela.
      saveStatus.textContent = message || 'Andamento salvo na conta somente após confirmação do serviço.';
    } else {
      saveStatus.textContent = accessMode === 'temporary' ? 'Seu progresso ainda não está sendo salvo na sua conta. Se fechar ou recarregar esta página, as respostas podem se perder.' : 'Valide seu e-mail para acessar a trilha.';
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

  function validRevocationCredential(value) { return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value.trim()); }
  function issuedRevocationCredential(result) {
    const source = result && typeof result === 'object' ? result : {};
    const issued = source.issued && typeof source.issued === 'object' ? source.issued : {};
    return [source.displayRevocationToken, issued.displayRevocationToken, source.revocationToken, source.revocationCredential]
      .find(validRevocationCredential) || '';
  }
  function rememberRevocationCredential(result) {
    const token = issuedRevocationCredential(result).trim().toLowerCase();
    if (token && !privateRevocationCredentials.includes(token)) privateRevocationCredentials = [...privateRevocationCredentials, token];
    return Boolean(token);
  }
  function invalidateIdentityScopedCertificateData() {
    privateRevocationCredentials = [];
    if (pendingCertificateIssue) discardNextCertificateDelivery = true;
    pendingCertificateIssue = null;
    identityGeneration += 1;
  }
  function issueContextIsCurrent(context) {
    return Boolean(context)
      && context.generation === identityGeneration
      && context.mode === accessMode
      && context.identity === accountIdentity;
  }
  function sanitizeLearningState(snapshot) {
    const clean = cloneLearningState(snapshot);
    Object.values(clean.certificates || {}).forEach((certificate) => {
      if (certificate && typeof certificate === 'object') {
        delete certificate.displayRevocationToken;
        delete certificate.revocationToken;
        delete certificate.revocationCredential;
      }
    });
    return clean;
  }
  function getLearningState() {
    const snapshot = {};
    LEARNING_SECTIONS.forEach((section) => { snapshot[section] = cloneLearningState(state[section] || {}); });
    return sanitizeLearningState(snapshot);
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
    if (activeOfficialAttempt && location.hash === `#prova/${activeOfficialAttempt.courseId}`) {
      const localAssessment = state.assessments?.[activeOfficialAttempt.courseId];
      state = sanitizeLearningState(nextState);
      if (localAssessment && typeof localAssessment === 'object') {
        state.assessments[activeOfficialAttempt.courseId] = localAssessment;
      }
      // A prova ativa mantém DOM, attemptToken e dados digitados; a sincronização
      // apenas atualiza o estado não relacionado à prova.
      return true;
    }
    state = sanitizeLearningState(nextState);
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

  function renderIssuedCertificate(paper, learning, course, issued) {
    const validationUrl = new URL('validar-certificado.html', window.location.href);
    validationUrl.searchParams.set('serial', issued.verificationCode);
    const codeBox = el('p');
    codeBox.append(el('strong', '', 'Código de validação: '), el('span', '', issued.verificationCode));
    const linkBox = el('p');
    linkBox.append(el('strong', '', 'Validação pública: '), link('Consultar registro', validationUrl.href, 'certificate-validation-link'));
    const verification = el('div', 'certificate-verification');
    verification.append(codeBox, linkBox);
    const signature = el('div', 'certificate-signature');
    const image = document.createElement('img');
    image.className = 'certificate-signature-image';
    image.src = './assets/bruno-vieira-signature.png';
    image.alt = 'Assinatura de Bruno Vieira';
    signature.append(image, el('strong', '', 'Bruno Vieira'), el('span', '', 'Administrador · CRA-ES 28692'), el('span', '', 'Registro profissional em 22/09/2020'));
    paper.replaceChildren(
      el('div', 'certificate-watermark', 'EU+'),
      el('div', 'certificate-mark', 'EU+'),
      el('p', 'certificate-title', 'CERTIFICADO DE FORMAÇÃO DO GESTOR'),
      el('h1', '', 'Certificado de Formação do Gestor'),
      el('p', 'certificate-name', issued.printedName),
      el('p', 'certificate-course', `Curso: ${course.title}`),
      el('p', 'certificate-slogan', 'Formação EU+ Gestor · frente de desenvolvimento gerencial'),
      el('p', 'certificate-note', `Concluiu a formação com carga horária estimada de ${workloadLabel(course.workload)}, conforme os dados curriculares desta trilha.`),
      el('p', 'certificate-date', `Data de emissão: ${new Date(issued.issuedAt).toLocaleDateString('pt-BR')}`),
      verification,
      signature,
      el('p', 'certificate-legal', 'Certificado emitido nos termos do art. 42 da Lei nº 9.394/1996 (LDB)'),
      el('p', 'certificate-footnote', 'Este registro comprova a conclusão desta formação livre e não constitui diploma oficial, graduação, pós-graduação ou credencial profissional regulamentada.')
    );
    const rows = course.modules.map((module) => {
      const row = el('div', 'certificate-learning-row');
      row.append(el('strong', '', `Módulo ${module.number} · ${module.title}`), el('span', '', module.outcome));
      return row;
    });
    const learningList = el('div', 'certificate-learning-list');
    learningList.append(...rows);
    learning.replaceChildren(el('h2', '', 'Aprendizagens registradas nesta formação'), el('p', 'certificate-learning-intro', course.summary), learningList, contributionInvitation());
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
    if (['#euplus-sync-root', '#acesso'].includes(location.hash)) {
      const accessRoot = document.getElementById('euplus-sync-root');
      if (accessRoot) {
        accessRoot.scrollIntoView({ block: 'start', behavior: 'instant' });
        accessRoot.setAttribute('tabindex', '-1');
        accessRoot.focus({ preventScroll: true });
        pendingRouteFocusHash = null;
        return;
      }
      if (!content.classList.contains('loading-panel')) {
        app.focus({ preventScroll: true });
        pendingRouteFocusHash = null;
      }
      return;
    }
    if (location.hash && location.hash !== '#trilha') app.scrollIntoView({ block: 'start', behavior: 'smooth' });
    else window.scrollTo({ top: 0, behavior: 'smooth' });
    if (pendingRouteFocusHash === location.hash && !content.classList.contains('loading-panel')) {
      app.focus({ preventScroll: true });
      pendingRouteFocusHash = null;
    }
  }

  function renderHome() {
    const page = document.createElement('div');
    const certificateEnabled = window.EUPlusMF_CERTIFICATE_ENABLED === true;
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
    stat.append(el('strong', '', '10'), el('span', '', 'cursos para desenvolver direção, execução e resultados no papel gerencial'), el('small', '', `${finishedCourses} de 10 cursos com avaliação final aprovada · ${totalPassed} de ${totalModules} testes formativos`));
    inner.append(heroCopy, stat);
    hero.appendChild(inner);
    page.appendChild(hero);

    const summary = el('section', 'overview-panel');
    const overviewTop = el('div', 'overview-top');
    const totalText = el('strong', '', `${totalPassed} de ${totalModules} testes de módulo aprovados`);
    const percent = totalModules ? Math.round((totalPassed / totalModules) * 100) : 0;
    overviewTop.append(totalText, el('span', '', `${percent}% da trilha`));
    summary.append(overviewTop, progressBar(percent, 'Progresso total dos testes formativos'), el('p', 'progress-label', certificateEnabled ? 'Testes, Book e atividades apoiam a aprendizagem, mas não são exigências do certificado. A emissão depende de cadastro autenticado, consentimento e aprovação na avaliação final oficial.' : 'Testes, Book e atividades apoiam a aprendizagem, mas não são exigências do certificado. A emissão permanece indisponível enquanto o serviço de validação estiver desligado.'));
    page.appendChild(summary);

    const content = el('div', 'content-wrap');
    content.id = 'lista-cursos';
    content.appendChild(sectionHeading('O PERCURSO', 'Da direção à entrega sustentável', 'A trilha percorre o mandato do gestor, a tradução de prioridades, a execução, o desempenho, as decisões, a liderança, a delegação, a mudança, a governança e a integração de resultados.'));
    const grid = el('div', 'course-grid');
    courses.forEach((course, index) => {
      const progress = courseProgress(course);
      const card = el('article', 'course-card');
      const courseHref = `#curso/${course.course_id}`;
      card.tabIndex = 0;
      card.setAttribute('role', 'link');
      card.setAttribute('aria-label', `${course.title} — abrir curso`);
      card.addEventListener('click', (event) => {
        if (event.target.closest('a,button')) return;
        window.location.hash = courseHref;
      });
      card.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        if (event.target.closest('a,button')) return;
        event.preventDefault();
        window.location.hash = courseHref;
      });
      const top = el('div', 'course-card-top');
      top.append(el('span', 'course-number', `CURSO ${String(index + 1).padStart(2, '0')} · ${course.modules.length} MÓDULOS`), el('span', 'pill', progress.complete ? 'Concluído' : `${progress.modules}/${progress.total} testes`));
      card.append(top, el('h3', '', course.title), el('p', '', course.summary), el('p', 'course-workload', `Dedicação estimada: ${workloadLabel(course.workload)}`));
      const mini = el('div', 'progress-mini');
      const profileStatus = progress.profileToolsTotal ? ` · ${progress.profileTools}/${progress.profileToolsTotal} perfil` : '';
      const activityStatus = progress.complete ? (certificateEnabled ? 'Avaliação final aprovada. Consulte os requisitos para solicitar o certificado.' : 'Avaliação final aprovada. Emissão indisponível nesta versão.') : `Avaliação final ${progress.assessmentScore}% · mínimo 70%${profileStatus ? ` · ${profileStatus.slice(3)}` : ''}`;
      const modulePercent = progress.total ? Math.round(progress.modules / progress.total * 100) : 0;
      mini.append(progressBar(modulePercent, `Progresso em ${course.title}`), el('p', 'progress-label', activityStatus));
      card.append(mini, link(progress.complete ? 'Revisar curso' : 'Abrir curso →', courseHref, 'button button-secondary'));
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
    const certificateEnabled = window.EUPlusMF_CERTIFICATE_ENABLED === true;
    const page = document.createElement('div');
    const heading = el('section', 'page-heading');
    heading.append(el('p', 'eyebrow', `EU+ GESTOR · ${course.course_id.replace('curso-', 'CURSO ')}`), el('h1', '', course.title), el('p', '', course.summary), el('p', '', course.objective));
    const meta = el('div', 'course-meta');
    meta.append(el('span', 'pill', '7 módulos'), el('span', 'pill', '1 teste por módulo'), el('span', 'pill', 'Book preenchível'), el('span', 'pill', 'Mini-prova aplicada'), el('span', 'pill', `Dedicação estimada ${workloadLabel(course.workload)}`));
    heading.appendChild(meta);
    const actions = el('div', 'heading-actions no-print');
    actions.append(link('Abrir o Book do curso', `#book/${course.course_id}`), link(certificateEnabled ? 'Solicitar certificado' : 'Certificado indisponível nesta versão', `#certificado/${course.course_id}`), link('Voltar à trilha', '#trilha'));
    heading.appendChild(actions);
    page.appendChild(heading);

    const wrap = el('div', 'content-wrap narrow');
    const percent = progress.total ? Math.round(progress.modules / progress.total * 100) : 0;
    const summary = el('section', 'panel');
    summary.append(el('div', 'overview-top'), progressBar(progress.assessmentScore, `Avaliação final em ${course.title}`), el('p', 'progress-label', `Avaliação final: ${progress.assessmentScore}% · mínimo 70%${progress.assessment ? ' · aprovada' : ' · pendente'} · ${progress.modules} de 7 testes formativos`), el('p', 'field-help', certificateEnabled ? 'Book, quizzes, atividades e autoavaliação de perfil são apoios opcionais de aprendizagem e não condicionam o certificado. A avaliação final usa a rubrica desta tela; a emissão depende da avaliação final oficial, cadastro autenticado e consentimento.' : 'Book, quizzes, atividades e autoavaliação de perfil são apoios opcionais de aprendizagem e não condicionam o certificado. A avaliação final usa a rubrica desta tela; a emissão permanece indisponível nesta versão.'));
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
    const pendingNotice = el('p', 'status-line pending-test-notice', 'Teste formativo pendente. Você pode avançar sem concluí-lo; quizzes, Book e atividades não são exigências do certificado.');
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
    heading.append(el('p', 'eyebrow', `EU+ GESTOR · BOOK DO CURSO`), el('h1', '', course.title), el('span', 'optional-badge', 'OPCIONAL'), el('p', '', bookDescription), el('p', 'field-help', `Cada resposta de módulo precisa ter pelo menos ${EUPlusProgress.MIN_BOOK_CHARS} caracteres para contar como atividade concluída. O Book apoia a aprendizagem e não é requisito de certificado.`));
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

  function showFinalAvailabilityStatus(course, heading) {
    const status = el('p', 'status-line', 'Consultando disponibilidade da prova oficial…');
    status.setAttribute('role', 'status');
    heading.appendChild(status);
    const client = window.EUPlusFinalAvailabilityClient;
    if (!client || typeof client.getFinalAvailabilityReadOnly !== 'function') {
      status.textContent = 'Não foi possível confirmar a prova oficial: serviço não conectado.';
      return;
    }
    try {
      Promise.resolve(client.getFinalAvailabilityReadOnly(course.course_id)).then((result) => {
        status.textContent = result && result.available === true
          ? 'Disponibilidade da prova oficial confirmada pelo serviço oficial.'
          : result && result.available === false
            ? 'A prova oficial não está disponível para consulta neste curso.'
            : 'Não foi possível confirmar a prova oficial: serviço não conectado.';
      }).catch(() => {
        status.textContent = 'Não foi possível confirmar a prova oficial: serviço não conectado.';
      });
    } catch (_) {
      status.textContent = 'Não foi possível confirmar a prova oficial: serviço não conectado.';
    }
  }

  function renderAssessment(course) {
    const page = document.createElement('div');
    const heading = el('section', 'page-heading');
    heading.append(el('p', 'eyebrow', 'EU+ GESTOR · PROVA OFICIAL'), el('h1', '', 'Prova oficial de certificação'), el('p', '', 'Esta prova oficial é diferente da mini-prova aplicada de estudo. O conteúdo, a tentativa, a correção e a pontuação vêm exclusivamente do serviço oficial EU+.'));
    const actions = el('div', 'heading-actions no-print');
    actions.append(link('← Voltar ao curso', `#curso/${course.course_id}`), link('Abrir Book', `#book/${course.course_id}`));
    heading.appendChild(actions);
    page.appendChild(heading);
    const wrap = el('div', 'content-wrap narrow');
    const panel = el('section', 'assessment-card');
    const status = el('p', 'status-line', 'Consultando disponibilidade da prova oficial…');
    status.setAttribute('role', 'status');
    panel.append(status);
    wrap.appendChild(panel); page.appendChild(wrap); setMain(page);

    const client = window.EUPlusAssessmentClient;
    if (!client || typeof client.getFinalAssessment !== 'function' || typeof client.getFinalAvailabilityReadOnly !== 'function') {
      status.textContent = 'Prova oficial indisponível: o serviço oficial não está conectado.';
      return;
    }
    let attempt = null;
    let official;
    let finish;
    let start;
    let textArea;
    let justificationArea;
    let answers = [];
    let rubricInputs = [];
    let numericAnswers = false;
    let availabilityConfirmed = false;

    const minimumText = (value, min) => typeof value === 'string' && value.trim().length >= min;
    const hasValidSession = () => Boolean(client.hasSession && client.hasSession() && client.getSessionToken && client.getSessionToken());
    const responsesComplete = () => numericAnswers
      ? answers.length > 0 && answers.every((input) => input.value !== '' && Number.isInteger(Number(input.value)) && Number(input.value) >= 0 && Number(input.value) <= 10)
      : official && official.mode === 'executive'
        ? answers.length > 0 && answers.every((input) => input.checked)
        : rubricInputs.length > 0 && rubricInputs.some((input) => input.checked);
    const canSubmit = () => Boolean(attempt && hasValidSession() && client.getSessionToken() === attempt.sessionToken
      && minimumText(textArea?.value, Number(official?.minTextChars) || 150)
      && minimumText(justificationArea?.value, Number(official?.minJustificationChars) || 80)
      && responsesComplete());
    const refreshSubmitState = () => { if (finish) finish.disabled = !canSubmit(); };
    const refreshStartState = () => { if (start) start.disabled = !availabilityConfirmed || !hasValidSession(); };
    const setAttemptControls = (enabled) => {
      if (textArea) textArea.disabled = !enabled;
      if (justificationArea) justificationArea.disabled = !enabled;
      rubricInputs.forEach((input) => { input.disabled = !enabled; });
      answers.forEach((input) => { input.disabled = !enabled; });
      refreshSubmitState();
    };
    const draft = state.assessments[course.course_id] || {};
    const saveDraft = () => {
      const assessment = ensureObject(state, 'assessments');
      assessment[course.course_id] = { ...assessment[course.course_id], text: textArea?.value || '', justification: justificationArea?.value || '', serverSubmitted: false, completed: false };
      persist();
    };
    const submit = async () => {
      if (!attempt) { status.textContent = 'Inicie a tentativa oficial antes de enviar.'; return; }
      const text = textArea.value.trim(), justification = justificationArea.value.trim();
      if (!hasValidSession() || client.getSessionToken() !== attempt.sessionToken) { activeOfficialAttempt = null; attempt = null; setAttemptControls(false); status.textContent = 'A sessão mudou ou expirou. Inicie uma nova tentativa oficial.'; return; }
      if (!minimumText(text, Number(official.minTextChars) || 150)) { status.textContent = `A evidência textual precisa ter pelo menos ${Number(official.minTextChars) || 150} caracteres.`; textArea.focus(); return; }
      if (!minimumText(justification, Number(official.minJustificationChars) || 80)) { status.textContent = `A justificativa precisa ter pelo menos ${Number(official.minJustificationChars) || 80} caracteres.`; justificationArea.focus(); return; }
      if (!responsesComplete()) { status.textContent = numericAnswers ? 'Preencha cada critério com uma nota inteira de 0 a 10.' : 'Marque pelo menos um critério da autoavaliação antes de enviar.'; return; }
      const fields = { text, justification };
      if (official.mode === 'executive' || numericAnswers) fields.answerOptionIndexes = answers.map((input) => Number(input.value));
      else fields.rubricSelections = rubricInputs.map((input) => input.checked);
      finish.disabled = true; status.textContent = 'Enviando a avaliação oficial…';
      try {
        const result = await client.submitFinalAssessment(course.course_id, attempt.attemptToken, fields);
        if (!result || result.submitted !== true || typeof result.score !== 'number' || !Number.isFinite(result.score) || result.score < 0 || result.score > 100) throw new Error('Resposta ambígua do servidor; a conclusão não foi registrada localmente.');
        const assessment = ensureObject(state, 'assessments');
        assessment[course.course_id] = { ...assessment[course.course_id], text, justification, serverSubmitted: true, serverScore: result.score, serverPassed: result.passed === true };
        persist('Resultado recebido da avaliação oficial.');
        activeOfficialAttempt = null;
        attempt = null; setAttemptControls(false); start.disabled = false;
        status.className = result.passed === true ? 'feedback' : 'feedback error';
        status.textContent = `Resultado oficial: ${result.score}%. ${result.passed === true ? 'Aprovada pelo servidor.' : 'Não aprovada pelo servidor.'}`;
        if (result.passed === true) panel.appendChild(contributionInvitation());
      } catch (error) {
        // Falha de envio não invalida a tentativa nem apaga o rascunho.
        // Nenhum novo envio automático é disparado.
        setAttemptControls(true); start.disabled = false;
        status.className = 'feedback error';
        status.textContent = error?.message || 'Não foi possível enviar a avaliação oficial. Nenhum novo envio automático foi feito.';
      }
    };
    const renderOfficial = (data) => {
      if (!data || data.available !== true) throw new Error('A avaliação final oficial não está disponível para este curso.');
      official = data;
      panel.replaceChildren(el('p', 'eyebrow', 'CONTEÚDO DA PROVA OFICIAL'), el('h2', '', data.title || 'Prova oficial de certificação'), el('p', '', data.challenge || ''), el('p', '', data.deliverable ? `Entregável: ${data.deliverable}` : ''));
      numericAnswers = data.mode === 'numeric';
      if (numericAnswers && Array.isArray(data.rubric)) {
        data.rubric.forEach((criterion) => {
          const label = el('label', '');
          const input = document.createElement('input');
          input.type = 'number'; input.min = '0'; input.max = '10'; input.step = '1'; input.inputMode = 'numeric'; input.disabled = true;
          input.addEventListener('input', refreshSubmitState);
          label.append(input, el('span', '', typeof criterion === 'string' ? criterion : `${criterion.criterion || ''}${criterion.description ? `: ${criterion.description}` : ''}`));
          panel.appendChild(label); answers.push(input);
        });
      } else if (data.mode === 'executive' && Array.isArray(data.questions)) {
        data.questions.forEach((question, index) => {
          const fieldset = document.createElement('fieldset');
          fieldset.appendChild(el('legend', '', question.prompt));
          (Array.isArray(question.options) ? question.options : []).forEach((option, optionIndex) => {
            const label = el('label', 'quiz-option'); const input = document.createElement('input'); input.type = 'radio'; input.name = `final-${course.course_id}-${index}`; input.value = String(optionIndex); input.disabled = true; input.addEventListener('change', refreshSubmitState); label.append(input, el('span', '', option.text || option)); fieldset.appendChild(label); answers.push(input);
          });
          panel.appendChild(fieldset);
        });
      }
      const evidence = textAreaField('Evidência textual (mínimo oficial)', draft.text || '', 'Descreva sua entrega com evidências.', () => { saveDraft(); refreshSubmitState(); }, `assessment-${course.course_id}`);
      textArea = evidence.querySelector('textarea'); textArea.disabled = true; textArea.addEventListener('input', refreshSubmitState); evidence.appendChild(characterCounter(textArea, Number(data.minTextChars) || 150, 'Evidência textual')); panel.appendChild(evidence);
      const just = textAreaField('Justificativa (mínimo oficial)', draft.justification || '', 'Explique suas escolhas e critérios.', () => { saveDraft(); refreshSubmitState(); }, `assessment-justification-${course.course_id}`);
      justificationArea = just.querySelector('textarea'); justificationArea.disabled = true; justificationArea.addEventListener('input', refreshSubmitState); just.appendChild(characterCounter(justificationArea, Number(data.minJustificationChars) || 80, 'Justificativa')); panel.appendChild(just);
      if (data.mode !== 'executive' && !numericAnswers) {
        panel.appendChild(el('h3', '', 'Critérios oficiais de autoavaliação'));
        panel.appendChild(el('p', 'field-help', 'Estas marcações são autoavaliação; a correção e a pontuação são definidas pelo backend oficial.'));
        const rubric = el('div', 'rubric');
        (Array.isArray(data.rubric) ? data.rubric : []).forEach((criterion) => { const label = el('label', ''); const input = document.createElement('input'); input.type = 'checkbox'; input.disabled = true; input.addEventListener('change', () => { input.dataset.touched = 'true'; refreshSubmitState(); }); label.append(input, el('span', '', typeof criterion === 'string' ? criterion : `${criterion.criterion || ''}${criterion.description ? `: ${criterion.description}` : ''}`)); rubric.appendChild(label); rubricInputs.push(input); });
        panel.appendChild(rubric);
      }
      start = actionButton('Iniciar tentativa oficial', 'button button-secondary', async () => {
        if (!availabilityConfirmed) { status.textContent = 'A disponibilidade oficial ainda não foi confirmada.'; return; }
        if (!hasValidSession()) { status.textContent = 'Sessão autenticada necessária.'; refreshStartState(); return; }
        start.disabled = true; status.textContent = 'Iniciando tentativa oficial…';
        try {
          const started = await client.startFinalAssessment(course.course_id);
          if (!started || started.started !== true || typeof started.attemptToken !== 'string' || !/^[a-f0-9]{64}$/i.test(started.attemptToken)) throw new Error('Resposta ambígua ao iniciar a tentativa; nada foi habilitado.');
          const sessionToken = client.getSessionToken();
          if (!sessionToken) throw new Error('Sessão autenticada necessária.');
          attempt = { attemptToken: started.attemptToken, sessionToken, expiresAt: started.expiresAt };
          activeOfficialAttempt = { courseId: course.course_id, attemptToken: started.attemptToken };
          setAttemptControls(true); status.className = 'status-line'; status.textContent = 'Tentativa iniciada. O prazo oficial é de 15 minutos; envie antes de expirar.';
        } catch (error) { start.disabled = false; status.textContent = error?.message || 'Não foi possível iniciar a tentativa oficial.'; }
      });
      finish = actionButton('Enviar avaliação oficial', 'button button-primary', submit); finish.disabled = true;
      panel.append(start, finish, status);
      refreshStartState();
      status.textContent = 'Prova oficial carregada. Inicie uma tentativa oficial para habilitar respostas e envio.';
    };
    Promise.resolve().then(() => client.getFinalAvailabilityReadOnly(course.course_id)).then((availability) => {
      if (!availability || availability.available !== true) throw new Error(availability && availability.available === false
        ? 'A prova oficial não está disponível para este curso.'
        : 'Não foi possível confirmar a disponibilidade da prova oficial.');
      availabilityConfirmed = true;
      if (!hasValidSession()) throw new Error('Prova oficial indisponível sem sessão autenticada. Estudar continua aberto sem conta.');
      return client.getFinalAssessment(course.course_id);
    }).then(renderOfficial).catch((error) => { status.className = 'feedback error'; status.textContent = error?.message || 'Prova oficial indisponível: não foi possível carregar o serviço. Nenhuma nova chamada foi feita.'; });
  }

  function privateCredentialPanel() {
    const section = el('section', 'panel private-credential-panel no-print');
    section.setAttribute('aria-labelledby', 'private-credential-title');
    const title = el('h2', '', 'Revogar exibição pública dos certificados desta conta');
    title.id = 'private-credential-title';
    const status = el('p', 'status-line');
    status.setAttribute('role', 'status');
    section.append(title, el('p', '', 'As credenciais abaixo são privadas. Elas não são códigos públicos, não entram no progresso ou na exportação e não devem ser publicadas. Usar uma credencial revoga a exibição pública associada, sem apagar o certificado privado.'), el('p', 'field-help', 'Para usar depois, sem sessão ou vínculo de conta, digite a credencial no campo abaixo. O envio só ocorre por uma integração de revogação explicitamente conectada e validada.'));
    const reveal = el('div', 'private-credential-reveal');
    privateRevocationCredentials.forEach((token, index) => {
      const item = el('div', 'private-credential-item');
      const code = el('code', 'private-credential-value', token);
      code.setAttribute('aria-label', `Credencial privada de revogação ${index + 1}`);
      const copy = actionButton('Copiar credencial', 'button button-secondary', () => {
        if (window.navigator.clipboard?.writeText) window.navigator.clipboard.writeText(token).then(() => { status.textContent = 'Credencial copiada. Guarde-a em local privado.'; }).catch(() => { status.textContent = 'Não foi possível copiar automaticamente; use o botão de baixar.'; });
        else { window.prompt('Copie a credencial privada e guarde-a em local privado:', token); status.textContent = 'Credencial pronta para copiar. Não a publique.'; }
      });
      const download = actionButton('Baixar credencial', 'button button-secondary', () => {
        const blob = new Blob([`${token}\n`], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'euplus-credencial-revogacao.txt'; anchor.click(); URL.revokeObjectURL(url);
        status.textContent = 'Credencial baixada. Guarde o arquivo em local privado e não o compartilhe.';
      });
      item.append(code, copy, download); reveal.appendChild(item);
    });
    if (!privateRevocationCredentials.length) reveal.append(el('p', 'field-help', 'Nenhuma credencial está sendo exibida nesta tela. Ela só aparece após uma emissão que a devolva explicitamente.'));
    const label = el('label', 'field-label', 'Credencial privada para usar depois');
    const input = el('input', 'text-input'); input.type = 'password'; input.autocomplete = 'off'; input.maxLength = 64; input.spellcheck = false; input.id = 'revocation-credential-input'; label.htmlFor = input.id;
    const revoke = actionButton('Revogar exibição pública', 'button button-secondary', () => {
      const token = input.value.trim();
      if (!validRevocationCredential(token)) { status.textContent = 'Informe uma credencial privada válida de 64 caracteres hexadecimais.'; input.focus(); return; }
      const handler = window.EUPlusCertificateRevocationClient;
      if (!handler || typeof handler.revokeCertificateDisplayByToken !== 'function') { status.textContent = 'A integração de revogação está desabilitada; a credencial não foi enviada.'; return; }
      revoke.disabled = true;
      Promise.resolve(handler.revokeCertificateDisplayByToken(token)).then((result) => { status.textContent = result && result.revoked === true ? 'Exibição pública revogada.' : 'A credencial não foi aceita; nada foi alterado.'; }).catch(() => { status.textContent = 'Não foi possível revogar agora; a credencial não foi registrada nesta página.'; }).finally(() => { revoke.disabled = false; });
    });
    section.append(reveal, label, input, revoke, status);
    return section;
  }

  function renderCertificate(course) {
    const page = document.createElement('div');
    const wrap = el('div', 'certificate-wrap');
    const progress = courseProgress(course);
    const enabled = window.EUPlusMF_CERTIFICATE_ENABLED === true && window.EUPlusCertificateClient;
    const heading = el('div', 'no-print');
    heading.append(el('p', 'eyebrow', 'EU+ GESTOR · RECONHECIMENTO'), el('h1', '', 'Certificado de conclusão'), el('p', '', enabled ? `Para solicitar o certificado de ${course.title}, é necessário cadastro autenticado, consentimento explícito e aprovação na avaliação final oficial com pelo menos 70%. Books, quizzes, atividades e autoavaliação não são gates.` : 'O serviço de certificação está desligado nesta versão. Você pode continuar estudando livremente: Books, quizzes, atividades e autoavaliação são opcionais e não condicionam o acesso.'));
    const req = el('section', 'panel');
    req.append(el('h2', '', 'Requisito'), el('p', '', `Resultado local de aprendizagem: ${progress.assessmentScore}% · não substitui a prova oficial.`), el('p', '', 'A elegibilidade e a nota consideradas para emissão vêm exclusivamente do servidor.'));
    const status = el('p', 'feedback error', enabled ? 'Emissão bloqueada: entre na conta, aceite a emissão, informe o nome completo e conclua a prova oficial com pelo menos 70%.' : 'A emissão, prova oficial, impressão e exportação permanecem bloqueadas enquanto o serviço oficial estiver desligado.');
    req.appendChild(status); wrap.append(heading, req);
    if (!enabled) {
      const disabledPanel = el('section', 'panel no-print certificate-disabled');
      disabledPanel.setAttribute('aria-live', 'polite');
      disabledPanel.append(el('h2', '', 'Certificação temporariamente indisponível'), el('p', '', 'O formulário de certificado fica oculto enquanto EUPlusMF_CERTIFICATE_ENABLED estiver desabilitado. Nenhum nome, consentimento ou solicitação será coletado por esta tela.'), link('Voltar ao curso', `#curso/${course.course_id}`, 'button button-secondary'));
      wrap.append(disabledPanel, privateCredentialPanel());
      const nav = el('div', 'actions-row no-print');
      nav.appendChild(link('Voltar à trilha', '#trilha'));
      wrap.appendChild(nav);
      page.appendChild(wrap);
      setMain(page);
      return;
    }
    const form = el('section', 'panel no-print');
    const label = el('label', 'field-label', 'Nome para o certificado'); label.htmlFor = `certificate-name-${course.course_id}`;
    const input = el('input', 'text-input'); input.id = label.htmlFor; input.type = 'text'; input.autocomplete = 'name';
    const savedCertificate = state.certificates[course.course_id] || {}; input.value = savedCertificate.printedName || savedCertificate.name || '';
    const certStatus = el('p', 'status-line');
    let officialAssessmentEligible = false;
    let certificateConsentSaved = false;
    let displayConsentSaved = false;
    let confirmedIssueChoice = false;
    let confirmedDisplayChoice = false;
    let issueConsentNonce = 0;
    let displayConsentNonce = 0;
    const hasFullCertificateName = () => input.value.trim().length >= 3 && input.value.trim().split(/\s+/).filter(Boolean).length >= 2;
    const refreshIssueAvailability = () => {
      if (!issue) return;
      const hasSession = typeof enabled.hasSession === 'function' && enabled.hasSession();
      issue.disabled = !(hasFullCertificateName() && consent.checked && certificateConsentSaved && (!displayConsent.checked || displayConsentSaved) && hasSession && officialAssessmentEligible && !pendingCertificateIssue);
      issue.title = issue.disabled ? 'Emissão exige sessão autenticada, consentimento de emissão, nome completo impresso e prova oficial aprovada com pelo menos 70%.' : 'Emitir certificado';
      issue.setAttribute('aria-disabled', issue.disabled ? 'true' : 'false');
    };
    function officialAssessmentStatus(remote) {
      const finalAssessment = remote && remote.finalAssessment;
      if (!remote || remote.courseId !== course.course_id || !finalAssessment || finalAssessment.submitted !== true) return 'A prova oficial ainda não foi iniciada.';
      if (typeof finalAssessment.score !== 'number' || !Number.isFinite(finalAssessment.score) || finalAssessment.score < 0 || finalAssessment.score > 100) return 'O servidor devolveu um resultado oficial inválido; a emissão permanece bloqueada.';
      if (finalAssessment.passed === true && finalAssessment.complete === true) return `Prova oficial aprovada pelo servidor: ${finalAssessment.score}%. O nome e o aceite explícito ainda são necessários para emitir.`;
      return `Resultado oficial recebido do servidor: ${finalAssessment.score}%. A prova oficial ainda não foi aprovada.`;
    }
    function refreshOfficialAssessmentStatus() {
      if (!enabled || !enabled.hasSession() || typeof enabled.getCourseCertificationStatus !== 'function') return;
      certStatus.className = 'status-line';
      certStatus.textContent = 'Consultando o resultado oficial da prova…';
      status.textContent = 'Consultando o resultado oficial da prova…';
      officialAssessmentEligible = false;
      refreshIssueAvailability();
      Promise.resolve(enabled.getCourseCertificationStatus(course.course_id)).then((remote) => {
        const message = officialAssessmentStatus(remote);
        const finalAssessment = remote && remote.finalAssessment;
        officialAssessmentEligible = Boolean(remote && remote.courseId === course.course_id && remote.eligible === true && remote.certificateConsent === true && finalAssessment && finalAssessment.submitted === true && finalAssessment.complete === true && finalAssessment.passed === true && typeof finalAssessment.score === 'number' && Number.isFinite(finalAssessment.score) && finalAssessment.score >= 70 && finalAssessment.score <= 100);
        certStatus.textContent = message;
        status.textContent = message;
        refreshIssueAvailability();
      }).catch(() => {
        officialAssessmentEligible = false;
        certStatus.className = 'feedback error';
        const message = 'Não foi possível consultar o resultado oficial da prova agora.';
        certStatus.textContent = message;
        status.textContent = message;
        refreshIssueAvailability();
      });
    }
    const consentLabel = el('label', 'euplus-consent-check'); const consent = document.createElement('input'); consent.type = 'checkbox'; consent.checked = false; consent.setAttribute('data-certificate-terms-consent', 'true');
    consentLabel.append(consent, el('span', '', 'Li e concordo com os termos de emissão expressamente e autorizo o registro permanente do nome, curso, data, código e status após validação oficial.'));
    const displayLabel = el('label', 'euplus-consent-check'); const displayConsent = document.createElement('input'); displayConsent.type = 'checkbox'; displayConsent.checked = false; displayConsent.setAttribute('data-certificate-display-consent', 'true');
    displayLabel.append(displayConsent, el('span', '', 'Consentimento separado e opcional para exibição pública do primeiro nome e data; não é requisito de emissão.'));
    const paper = el('section', 'certificate-paper print-document hidden');
    const learning = el('section', 'certificate-learning print-document hidden');
    const print = actionButton('Imprimir / salvar em PDF', 'button button-secondary hidden', () => window.print());
    const issue = actionButton('Emitir certificado', 'button button-primary', async () => {
      if (!enabled) return;
      const name = input.value.trim();
      if (name.length < 3 || name.split(/\s+/).filter(Boolean).length < 2) { certStatus.textContent = 'Informe o nome completo para solicitar o certificado.'; input.focus(); return; }
      if (!consent.checked) { certStatus.textContent = 'Aceite expressamente os termos de emissão antes de solicitar o certificado.'; return; }
      if (!certificateConsentSaved) { certStatus.textContent = 'Aguarde a confirmação remota do consentimento de emissão antes de solicitar o certificado.'; return; }
      if (displayConsent.checked && !displayConsentSaved) { certStatus.textContent = 'Aguarde a confirmação remota do consentimento de exibição antes de solicitar o certificado.'; return; }
      if (!enabled.hasSession()) { certStatus.textContent = 'Sessão autenticada necessária.'; return; }
      const issueContext = { generation: identityGeneration, mode: accessMode, identity: accountIdentity };
      pendingCertificateIssue = issueContext;
      issue.disabled = true; consent.disabled = true; displayConsent.disabled = true;
      print.classList.add('hidden'); paper.classList.add('hidden'); learning.classList.add('hidden');
      try {
        certStatus.textContent = 'Confirmando elegibilidade remota…';
        const remote = await enabled.getCourseCertificationStatus(course.course_id);
        if (!issueContextIsCurrent(issueContext)) throw new Error('A sessão mudou; a emissão atrasada foi descartada.');
        const finalAssessment = remote && remote.finalAssessment;
        if (!remote || remote.courseId !== course.course_id || remote.eligible !== true || remote.certificateConsent !== true || !finalAssessment || finalAssessment.submitted !== true || finalAssessment.complete !== true || finalAssessment.passed !== true || typeof finalAssessment.score !== 'number' || !Number.isFinite(finalAssessment.score) || finalAssessment.score < 70 || finalAssessment.score > 100) throw new Error('Elegibilidade remota incompleta; emissão bloqueada.');
        const issued = await enabled.issueCourseCertificate(course.course_id, name);
        if (!issueContextIsCurrent(issueContext)) throw new Error('A sessão mudou; a emissão atrasada foi descartada.');
        const allowedIssueKeys = new Set(['issued', 'replayed', 'printedName', 'verificationCode', 'issuedAt', 'displayRevocationToken', 'operationalLink']);
        const displayToken = issued && issued.displayRevocationToken;
        const validDisplayToken = displayToken === undefined || displayToken === null || (typeof displayToken === 'string' && (!displayToken.trim() || /^[a-f0-9]{64}$/i.test(displayToken.trim())));
        if (!issued || typeof issued !== 'object' || Object.keys(issued).some((key) => !allowedIssueKeys.has(key)) || issued.issued !== true || (issued.replayed !== undefined && typeof issued.replayed !== 'boolean') || (issued.operationalLink !== undefined && typeof issued.operationalLink !== 'string') || typeof issued.verificationCode !== 'string' || !issued.verificationCode.trim() || typeof issued.issuedAt !== 'string' || !issued.issuedAt.trim() || !Number.isFinite(Date.parse(issued.issuedAt)) || typeof issued.printedName !== 'string' || !issued.printedName.trim() || !validDisplayToken) throw new Error('Emissão não confirmada pelo servidor.');
        rememberRevocationCredential(issued);
        const certificate = { issued: true, verificationCode: issued.verificationCode, issuedAt: issued.issuedAt, printedName: issued.printedName };
        state.certificates[course.course_id] = certificate; persist('Certificado emitido e confirmado pelo servidor.');
        renderIssuedCertificate(paper, learning, course, issued);
        paper.classList.remove('hidden'); learning.classList.remove('hidden'); print.classList.remove('hidden'); certStatus.textContent = 'Certificado emitido. Impressão disponível; exibição pública continua independente.';
      } catch (error) {
        if (issueContextIsCurrent(issueContext)) certStatus.textContent = error.message || 'Não foi possível concluir a emissão; nada foi emitido.';
      }
      finally {
        if (pendingCertificateIssue === issueContext) pendingCertificateIssue = null;
        if (issueContextIsCurrent(issueContext)) {
          consent.disabled = false;
          displayConsent.disabled = false;
          refreshIssueAvailability();
        }
      }
    });
    consent.addEventListener('change', async () => {
      if (!enabled) { consent.checked = false; return; }
      const choice = consent.checked;
      const nonce = ++issueConsentNonce;
      const requestIdentity = { generation: identityGeneration, mode: accessMode, identity: accountIdentity };
      const isCurrent = () => nonce === issueConsentNonce && issueContextIsCurrent(requestIdentity);
      certificateConsentSaved = false;
      consent.disabled = true;
      try {
        const result = await enabled.setCertificateConsent(choice);
        if (!isCurrent()) return;
        if (!result || result.saved !== true || result.certificateConsent !== choice || result.certificateIssueConsent !== choice) throw new Error('Consentimento de emissão não confirmado pelo servidor.');
        confirmedIssueChoice = choice;
        certificateConsentSaved = choice;
        certStatus.textContent = choice ? 'Consentimento de emissão confirmado.' : 'Consentimento de emissão revogado.';
        if (!choice) { paper.replaceChildren(); learning.replaceChildren(); paper.classList.add('hidden'); learning.classList.add('hidden'); print.classList.add('hidden'); }
      } catch (error) {
        if (!isCurrent()) return;
        consent.checked = confirmedIssueChoice;
        certificateConsentSaved = confirmedIssueChoice;
        certStatus.textContent = error.message || 'Consentimento não confirmado.';
      } finally {
        if (isCurrent()) { consent.disabled = false; refreshIssueAvailability(); }
      }
    });
    displayConsent.addEventListener('change', async () => {
      if (!enabled) { displayConsent.checked = false; return; }
      const choice = displayConsent.checked;
      const nonce = ++displayConsentNonce;
      const requestIdentity = { generation: identityGeneration, mode: accessMode, identity: accountIdentity };
      const isCurrent = () => nonce === displayConsentNonce && issueContextIsCurrent(requestIdentity);
      displayConsentSaved = false;
      displayConsent.disabled = true;
      try {
        const result = await enabled.setCertificateDisplayConsent(choice);
        if (!isCurrent()) return;
        if (!result || result.saved !== true || result.certificateDisplayConsent !== choice || !Array.isArray(result.revocationTokens)) throw new Error('Consentimento de exibição não confirmado pelo servidor.');
        confirmedDisplayChoice = choice;
        displayConsentSaved = choice;
        certStatus.textContent = choice ? 'Consentimento de exibição confirmado separadamente.' : 'Consentimento de exibição revogado; certificado privado preservado.';
      } catch (error) {
        if (!isCurrent()) return;
        displayConsent.checked = confirmedDisplayChoice;
        displayConsentSaved = confirmedDisplayChoice;
        certStatus.textContent = error.message || 'Consentimento não confirmado.';
      } finally {
        if (isCurrent()) { displayConsent.disabled = false; refreshIssueAvailability(); }
      }
    });
    input.addEventListener('input', () => { paper.classList.add('hidden'); learning.classList.add('hidden'); print.classList.add('hidden'); refreshIssueAvailability(); });
    if (!enabled) issue.disabled = true;
    form.append(label, input, el('p', 'field-help', 'A avaliação oficial usa a entrega e a rubrica já apresentadas no curso. O curso local, Book e progresso não substituem resposta server-side.'), consentLabel, displayLabel, el('p', 'field-help', 'A exibição pública não é requisito de certificado e nenhum campo de exibição é incluído na saída privada.'), el('div', 'actions-row no-print'));
    form.querySelector('.actions-row').append(issue, print); form.appendChild(certStatus); wrap.append(form, paper, learning);
    refreshOfficialAssessmentStatus();
    refreshIssueAvailability();
    const nav = el('div', 'actions-row no-print'); nav.append(link('Voltar ao curso', `#curso/${course.course_id}`), link('Voltar à trilha', '#trilha')); wrap.appendChild(nav);
    wrap.appendChild(privateCredentialPanel());
    page.appendChild(wrap); setMain(page);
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
    // Acesso e cadastro é uma âncora da página, não uma rota de curso.
    // Preserve a home enquanto o navegador rola até o painel, sem 404.
    if (['#euplus-sync-root', '#acesso'].includes(location.hash)) {
      if (courses.length) renderHome();
      return;
    }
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
    invalidateIdentityScopedCertificateData();
    if (reason) saveStatus.textContent = reason;
    render();
    dispatchLearningChange('identity-clear', true);
    return true;
  }
  function updateAccountControls() {
    exportButton.hidden = accessMode !== 'account';
    clearButton.hidden = accessMode !== 'account';
    saveStatus.textContent = accessMode === 'account' && accountSaveConsent ? 'Salvamento em conta autorizado; cada gravação depende de confirmação do serviço.' : accessMode === 'account' ? 'Conta autenticada, mas o salvamento não foi autorizado. Este andamento fica só nesta sessão e pode se perder ao recarregar.' : 'Seu progresso ainda não está sendo salvo na sua conta. Se fechar ou recarregar esta página, as respostas podem se perder.';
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
    if (saveStatus.textContent.includes('Teste aprovado')) saveStatus.textContent = accessMode === 'account' ? 'Seu andamento está associado à sua conta.' : 'Seu progresso ainda não está sendo salvo na sua conta. Se fechar ou recarregar esta página, as respostas podem se perder.';
    pendingRouteFocusHash = location.hash;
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
    getAccountIdentity: function () { return accountIdentity || ''; },
    getIdentityGeneration: function () { return identityGeneration; },
    normalizeLegacy: normalizeLegacyState
  };
  // O adapter de emissão entrega o retorno bruto aqui; o segredo nunca é
  // devolvido ao chamador nem persistido no estado de aprendizagem.
  window.EUPlusCertificateDelivery = {
    receiveIssueResult: function (result, courseId, issuedForIdentity, issuedAtGeneration) {
      // Uma entrega sem emissão pendente pode ser simulada/manualmente; já uma
      // emissão pendente só pode entregar na mesma identidade e geração.
      if (discardNextCertificateDelivery) {
        discardNextCertificateDelivery = false;
        return false;
      }
      if (issuedAtGeneration !== undefined && issuedAtGeneration !== identityGeneration) return false;
      if (issuedForIdentity && (accessMode !== 'account' || issuedForIdentity !== accountIdentity)) return false;
      if (pendingCertificateIssue && !issueContextIsCurrent(pendingCertificateIssue)) return false;
      const accepted = rememberRevocationCredential(result);
      // O adapter entrega a resposta antes de o handler terminar de validar e
      // apresentar o certificado. Recriar a página aqui desanexa o formulário
      // e faz a emissão confirmada desaparecer; o handler atualiza o DOM vivo.
      if (accepted && !pendingCertificateIssue && location.hash.startsWith('#certificado/')) render();
      return accepted;
    }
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
    accountSaveConsent = detail.saveConsent === true;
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
    if (accessMode === 'temporary') { accountSaveConsent = false; saveStatus.textContent = 'Seu progresso ainda não está sendo salvo na sua conta. Se fechar ou recarregar esta página, as respostas podem se perder.'; }
    loadCurriculum();
  });
  updateAccountControls();
  render();
  loadCurriculum();
  window.dispatchEvent(new CustomEvent('euplus:front-ready'));
})();
