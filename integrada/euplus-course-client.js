(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.EUPlusCourseClient = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const CHANNEL = 'euplus-course-v1';
  const FRONTS = new Set(['empreender', 'negocio', 'gestor', 'vida', 'missao', 'executivo']);
  // Exact HTTPS origins accepted by the Apps Script bridge.
  const DEFAULT_BRIDGE_ORIGIN = 'https://script.google.com';
  const AUTH_ACTIONS = new Set(['mfRegisterAccount', 'mfRequestRegistrationCode', 'mfRequestEmailCode', 'mfConfirmEmailCode', 'mfSetCertificateConsent', 'mfSetCertificateDisplayConsent', 'mfRevokeCertificateDisplayByToken', 'mfGetCourseCertificationStatus', 'mfGetFinalAssessment', 'mfStartFinalAssessment', 'mfSubmitFinalAssessment', 'mfIssueCourseCertificate']);
  const PROFILE_KEYS = ['firstName', 'currentRole', 'desiredRole', 'email', 'whatsapp'];
  const PROGRESS_KEYS = ['modules', 'books', 'miniProva'];
  const DELETE_CONFIRMATION = 'APAGAR MULTIFRENTE';
  const ACTIONS = new Set([
    'mfRegisterAccount', 'mfRequestRegistrationCode', 'mfRequestEmailCode', 'mfConfirmEmailCode', 'mfLoad',
    'mfSaveStudentProfile', 'mfGetStudentProfile', 'mfSetConsentPreferences', 'mfSaveCourseProgress',
    'mfGetCourseProgress', 'mfGetLearningState', 'mfSaveLearningState', 'mfSetCertificateConsent', 'mfSetCertificateDisplayConsent', 'mfRevokeCertificateDisplayByToken', 'mfGetFinalAvailabilityReadOnly', 'mfGetFinalAssessment', 'mfGetCourseCertificationStatus', 'mfStartFinalAssessment', 'mfSubmitFinalAssessment', 'mfIssueCourseCertificate', 'mfIssueGuestCourseCertificate', 'mfValidateCourseCertificate', 'mfDeleteMultiFrontData'
  ]);
  const API_ROUTE_BY_METHOD = Object.freeze({
    requestRegistrationCode: 'mfRequestRegistrationCode', requestEmailCode: 'mfRequestEmailCode', confirmEmailCode: 'mfConfirmEmailCode',
    issueCourseCertificate: 'mfIssueCourseCertificate', issueGuestCourseCertificate: 'mfIssueGuestCourseCertificate'
  });

  function object(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
  function cleanString(value, max) { return typeof value === 'string' ? value.trim().slice(0, max) : ''; }
  function validFront(frontId) { return FRONTS.has(String(frontId || '').trim().toLowerCase()); }
  function boolMap(value, allowFinal) {
    const source = object(value);
    const result = {};
    Object.keys(source).forEach((key) => {
      const numeric = /^\d+$/.test(key);
      if ((numeric || (allowFinal && key === 'final')) && source[key] === true) {
        result[numeric ? String(Number(key)) : key] = true;
      }
    });
    return result;
  }
  function whitelistProfile(profile) {
    const source = object(profile);
    const result = {};
    PROFILE_KEYS.forEach((key) => { result[key] = cleanString(source[key], key === 'email' ? 254 : 160); });
    return result;
  }
  function whitelistProgress(progress) {
    const source = object(progress);
    function flags(value, key) {
      const result = {};
      Object.keys(object(value)).forEach((id) => {
        if (!/^\d+$/.test(id)) return;
        const raw = value[id], entry = object(raw);
        if (raw === true) { result[String(Number(id))] = { [key]: true }; return; }
        if (entry[key] !== true) return;
        const item = { [key]: true };
        ['text', 'response'].forEach((field) => { if (typeof entry[field] === 'string') item[field] = cleanString(entry[field], 5000); });
        if (entry.score !== undefined) {
          const score = Number(entry.score);
          if (!Number.isFinite(score) || score < 0 || score > 100) throw new Error('Nota inválida.');
          item.score = score;
        }
        result[String(Number(id))] = item;
      });
      return result;
    }
    // mfProgress_ aceita somente modulos, books, booksText, evidences e gestorProfileComplete.
    // Avaliações permanecem no estado local e são submetidas pelo endpoint oficial próprio.
    const result = { modulos: flags(source.modulos || source.modules, 'concluido'), books: flags(source.books, 'concluido') };
    Object.keys(result.books).forEach((id) => {
      const item = result.books[id];
      if (!item.text && item.response) item.text = item.response;
      if (!item.text || item.text.length < 80) throw new Error('Cada Book concluído precisa de resposta com pelo menos 80 caracteres.');
    });
    if (source.booksText !== undefined) {
      if (typeof source.booksText !== 'string' || cleanString(source.booksText, 5000).length < 80) throw new Error('Texto de Books insuficiente.');
      result.booksText = cleanString(source.booksText, 5000);
    }
    if (source.evidences !== undefined) {
      if (typeof source.evidences !== 'string' || cleanString(source.evidences, 5000).length < 80) throw new Error('Evidências insuficientes.');
      result.evidences = cleanString(source.evidences, 5000);
    }
    if (source.gestorProfileComplete === true) result.gestorProfileComplete = true;
    return result;
  }
  function validCourse(courseId) { return cleanString(courseId, 120).length > 0; }
  function authenticatedToken(token) {
    const clean = cleanString(token, 240);
    if (!clean) throw new Error('Sessão autenticada necessária.');
    return clean;
  }
  function validAttemptToken(attemptToken) {
    const clean = cleanString(attemptToken, 240);
    if (!/^[a-f0-9]{64}$/i.test(clean) || clean !== String(attemptToken).trim()) throw new Error('attemptToken inválido.');
    return clean;
  }
  const FINAL_FIELD_KEYS = new Set(['answerOptionIndexes', 'answers', 'text', 'evidenceText', 'justification', 'criteria', 'rubricSelections']);
  function whitelistFinalFields(fields) {
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new Error('fields obrigatório.');
    const result = {};
    Object.keys(fields).forEach((key) => {
      if (!FINAL_FIELD_KEYS.has(key)) throw new Error('Campo de avaliação final não permitido.');
      const value = fields[key];
      if (key === 'text' || key === 'evidenceText' || key === 'justification') {
        if (typeof value !== 'string' || !cleanString(value, 10000)) throw new Error(key + ' inválido.');
        result[key] = cleanString(value, 10000);
      } else if (!Array.isArray(value)) throw new Error(key + ' inválido.');
      else if (key === 'answerOptionIndexes' && value.some((item) => !Number.isSafeInteger(item) || item < 0)) throw new Error(key + ' inválido.');
      else if (key === 'rubricSelections' && value.some((selected) => typeof selected !== 'boolean')) throw new Error(key + ' inválido.');
      else result[key] = value.slice();
    });
    if (!Object.keys(result).length) throw new Error('Informe os campos da avaliação final.');
    return result;
  }
  function payloadBase(sessionToken, frontId, courseId) {
    return { sessionToken: cleanString(sessionToken, 240), frontId: cleanString(frontId, 40), courseId: cleanString(courseId, 120) };
  }
  function allowedHttpsOrigin(url, base) {
    let parsed;
    try { parsed = new URL(url, base || 'https://localhost/'); } catch (_) { return ''; }
    return parsed.protocol === 'https:' ? parsed.origin : '';
  }
  function exactOrigin(value, base) {
    const origin = allowedHttpsOrigin(value, base);
    return origin || '';
  }
  function descendantWindow(root, candidate) {
    if (!root || !candidate || candidate === root) return false;
    const seen = [];
    function walk(parent) {
      if (!parent || seen.indexOf(parent) >= 0) return false;
      seen.push(parent);
      let length;
      try { length = Number(parent.length); } catch (_) { return false; }
      if (!Number.isFinite(length) || length < 0 || length > 100) return false;
      for (let i = 0; i < length; i += 1) {
        let child;
        try { child = parent.frames[i]; } catch (_) { continue; }
        if (child === candidate) return true;
        if (walk(child)) return true;
      }
      return false;
    }
    return walk(root);
  }
  function leafWindow(candidate) {
    try { return Number(candidate.length) === 0; } catch (_) { return false; }
  }

  function createTransport(options) {
    const settings = Object.assign({ enabled: false, bridgeUrl: '', bridgeOrigin: '', timeoutMs: 12000, authTimeoutMs: 60000, window: null, document: null }, options || {});
    const hostWindow = settings.window || (typeof window !== 'undefined' ? window : null);
    const doc = settings.document || (typeof document !== 'undefined' ? document : null);
    const configuredOrigin = exactOrigin(settings.bridgeOrigin || settings.bridgeUrl, hostWindow && hostWindow.location && hostWindow.location.href);
    const enabled = settings.enabled === true && configuredOrigin !== '';
    let frame = null;
    let sequence = 0;
    let listener;
    let readyState = 'idle';
    let observedOrigin = '';
    let responseFrame = null;
    let readyResolve;
    let readyReject;
    let readyPromise;
    const pending = new Map();

    function rejectAll(error) {
      pending.forEach((item) => { clearTimeout(item.timer); item.reject(error); });
      pending.clear();
    }
    function failReady(error) {
      if (readyState !== 'pending') return;
      readyState = 'failed';
      if (readyReject) readyReject(error);
      readyResolve = readyReject = null;
      rejectAll(error);
    }
    function startFrame() {
      if (frame || !enabled) return;
      frame = doc.createElement('iframe');
      frame.title = 'EU+ sincronização opcional';
      frame.setAttribute('aria-hidden', 'true');
      frame.style.display = 'none';
      var bridgeUrl = settings.bridgeUrl;
      try {
        var pageAddress = new URL(hostWindow.location.href);
        var bridgeAddress = new URL(bridgeUrl, pageAddress.href);
        if (bridgeUrl && pageAddress.protocol === 'https:' && bridgeAddress.protocol === 'https:') {
          bridgeAddress.searchParams.set('parentOrigin', pageAddress.origin);
          bridgeUrl = bridgeAddress.toString();
        }
      } catch (_) {}
      frame.src = bridgeUrl;
      readyState = 'pending';
      readyPromise = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
      (doc.body || doc.documentElement).appendChild(frame);
    }
    function ensureReady() {
      startFrame();
      if (readyState === 'ready') return Promise.resolve(observedOrigin);
      if (readyState === 'failed') return Promise.reject(new Error('A ponte EU+ não ficou pronta.'));
      return readyPromise;
    }
    function cancelPending(reason) { rejectAll(reason || new Error('Operação invalidada.')); }
    function dispose() {
      if (hostWindow && listener) hostWindow.removeEventListener('message', listener);
      const error = new Error('Ponte encerrada.');
      if (readyState === 'pending') failReady(error);
      else rejectAll(error);
      readyState = 'closed';
      if (frame && frame.parentNode) frame.parentNode.removeChild(frame);
      frame = null; responseFrame = null;
    }
    function request(action, payload) {
      if (!enabled) return Promise.reject(new Error('Sincronização desabilitada: nenhuma rede ou iframe foi usado.'));
      if (!ACTIONS.has(action)) return Promise.reject(new Error('Ação não permitida.'));
      if (!hostWindow || !doc || typeof hostWindow.addEventListener !== 'function') return Promise.reject(new Error('Ambiente de ponte indisponível.'));
      const requestId = 'mf-' + (++sequence) + '-' + Date.now();
      const requestTimeoutMs = Math.max(1, Number(AUTH_ACTIONS.has(action) ? settings.authTimeoutMs : settings.timeoutMs) || (AUTH_ACTIONS.has(action) ? 60000 : 12000));
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const error = new Error('Tempo esgotado na ponte EU+.');
          if (readyState === 'pending') failReady(error);
          else { pending.delete(requestId); reject(error); }
        }, requestTimeoutMs);
        pending.set(requestId, { resolve, reject, timer });
        ensureReady().then((targetOrigin) => {
          const item = pending.get(requestId);
          if (!item) return;
          if (!frame || readyState !== 'ready' || targetOrigin !== observedOrigin) {
            clearTimeout(item.timer); pending.delete(requestId); item.reject(new Error('Ponte EU+ inválida.')); return;
          }
          try {
            if (!responseFrame || !descendantWindow(frame.contentWindow, responseFrame)) throw new Error('Fonte da ponte não é descendente do iframe criado.');
            responseFrame.postMessage({ channel: CHANNEL, type: 'request', requestId, action, payload }, targetOrigin);
          } catch (error) {
            clearTimeout(item.timer); pending.delete(requestId); item.reject(error);
          }
        }).catch(() => {});
      });
    }
    if (enabled && hostWindow) {
      listener = function (event) {
        const data = event && event.data;
        if (!frame || !event || !event.source || !descendantWindow(frame.contentWindow, event.source) || !leafWindow(event.source)) return;
        if (!data || data.channel !== CHANNEL) return;
        if (data.type === 'ready') {
          if (readyState !== 'pending' || event.origin !== configuredOrigin) return;
          responseFrame = event.source;
          observedOrigin = configuredOrigin;
          readyState = 'ready';
          if (readyResolve) readyResolve(observedOrigin);
          readyResolve = readyReject = null;
          return;
        }
        if (data.type !== 'response' || typeof data.requestId !== 'string') return;
        if (readyState !== 'ready' || event.origin !== observedOrigin) return;
        const item = pending.get(data.requestId);
        if (!item) return;
        clearTimeout(item.timer); pending.delete(data.requestId);
        if (data.ok === true) item.resolve(data.result);
        else item.reject(new Error(cleanString(data.error && data.error.message || data.error, 500) || 'Falha na ponte EU+.'));
      };
      hostWindow.addEventListener('message', listener);
    }
    function getResponseFrame() { return responseFrame; }
    return { enabled, request, cancelPending, dispose, hasFrame: () => Boolean(frame), getTargetOrigin: () => observedOrigin, getResponseFrame };
  }

  function createClient(options) {
    const settings = Object.assign({ enabled: false, bridgeUrl: '', frontId: '', sessionToken: '', consent: false, certificateEnabled: false }, options || {});
    if (!validFront(settings.frontId)) throw new Error('frontId deve ser uma das cinco frentes EU+: empreender, negocio, gestor, vida ou missao.');
    const transport = createTransport(settings);
    const finalAvailabilityRequests = new Map();
    let consentQueue = Promise.resolve();
    let consentOperation = 0;
    let optIn = settings.consent === true;
    let sessionToken = cleanString(settings.sessionToken, 240);
    let accountState = null;
    let sessionGeneration = 0;
    const PROGRESS_SYNC_ACTIONS = new Set(['mfGetCourseProgress', 'mfSaveCourseProgress', 'mfGetLearningState', 'mfSaveLearningState', 'mfSaveLeadershipProfile']);
    function requireOptIn() { if (!optIn) throw new Error('Opt-in explícito necessário antes de sincronizar.'); }
    function call(action, payload) { if (PROGRESS_SYNC_ACTIONS.has(action)) requireOptIn(); return transport.request(action, payload); }
    function coursePayload(courseId) {
      if (!validCourse(courseId)) throw new Error('courseId obrigatório.');
      return payloadBase(sessionToken, settings.frontId, courseId);
    }
    function setOptIn(value) {
      optIn = value === true && Boolean(accountState && accountState.saveProgressConsent === true);
      return optIn;
    }
    function setSessionToken(token, state) {
      sessionGeneration += 1;
      transport.cancelPending(new Error('Identidade alterada.'));
      sessionToken = cleanString(token, 240);
      if (state && typeof state === 'object') { accountState = state; optIn = state.saveProgressConsent === true; }
      else { accountState = null; optIn = false; }
      return sessionToken;
    }
    function clearSession() {
      sessionGeneration += 1;
      transport.cancelPending(new Error('Sessão encerrada.'));
      sessionToken = '';
      accountState = null;
      optIn = false;
    }
    function rememberAccount(result, generation) {
      if (generation !== sessionGeneration) return result;
      sessionToken = cleanString(result && result.sessionToken, 240) || sessionToken;
      if (result && result.state && typeof result.state === 'object') { accountState = result.state; optIn = accountState.saveProgressConsent === true; }
      else { accountState = null; optIn = false; }
      return result;
    }
    function requestRegistrationCode(email) {
      const clean = cleanString(email, 254).toLowerCase();
      if (!clean) return Promise.reject(new Error('Informe seu e-mail.'));
      return transport.request(API_ROUTE_BY_METHOD.requestRegistrationCode, { email: clean });
    }
    function registerAccount(email, code, profile, saveProgressConsent, newsConsent) {
      const generation = sessionGeneration, cleanEmail = cleanString(email, 254).toLowerCase(), cleanCode = cleanString(code, 12).replace(/\s/g, ''), clean = whitelistProfile(profile);
      if (saveProgressConsent !== true && saveProgressConsent !== false) return Promise.reject(new Error('Escolha explicitamente se deseja salvar o andamento.'));
      if (!cleanEmail || !/^\d{6}$/.test(cleanCode)) return Promise.reject(new Error('Informe o e-mail e o código de 6 dígitos.'));
      if (!clean.firstName || !clean.currentRole || !clean.desiredRole || !clean.email) return Promise.reject(new Error('Informe nome, cargos e o e-mail que foi validado.'));
      return transport.request('mfRegisterAccount', { email: cleanEmail, code: cleanCode, profile: clean, saveProgressConsent, newsConsent: newsConsent === true }).then((result) => rememberAccount(result, generation));
    }
    function requestEmailCode(email) { const clean = cleanString(email, 254).toLowerCase(); if (!clean) return Promise.reject(new Error('Informe seu e-mail.')); return transport.request(API_ROUTE_BY_METHOD.requestEmailCode, { email: clean }); }
    function confirmEmailCode(email, code) { const clean = cleanString(email, 254).toLowerCase(), c = cleanString(code, 12).replace(/\s/g, ''); if (!clean || !/^\d{6}$/.test(c)) return Promise.reject(new Error('Informe o e-mail e o código de 6 dígitos.')); const generation = sessionGeneration; return transport.request(API_ROUTE_BY_METHOD.confirmEmailCode, { email: clean, code: c }).then((result) => rememberAccount(result, generation)); }
    function load() { const generation = sessionGeneration; return transport.request('mfLoad', { sessionToken }).then((result) => rememberAccount(result, generation)); }
    function saveProfile() {
      return Promise.reject(new Error('Atualização de perfil não está disponível nesta integração V22.'));
    }
    function consentContextCurrent(generation, token, email, operation) {
      const currentEmail = cleanString(accountState && accountState.email, 254).toLowerCase();
      return generation === sessionGeneration && token === sessionToken && email === currentEmail && operation === consentOperation;
    }
    // Contrato V22: a rota e os três campos permanecem os mesmos; o token capturado evita mistura de sessão.
    // transport.request('mfSetConsentPreferences', { sessionToken, saveProgressConsent, newsConsent })
    function setConsentPreferences(saveProgressConsent, newsConsent) {
      if (saveProgressConsent !== true && saveProgressConsent !== false) return Promise.reject(new Error('Informe uma escolha explícita para salvar o andamento.'));
      if (newsConsent !== true && newsConsent !== false) return Promise.reject(new Error('Informe uma escolha explícita para novos materiais.'));
      const generation = sessionGeneration, token = sessionToken;
      const email = cleanString(accountState && accountState.email, 254).toLowerCase();
      const operation = ++consentOperation;
      const run = consentQueue.then(() => {
        if (!consentContextCurrent(generation, token, email, operation)) return { stale: true };
        return transport.request('mfSetConsentPreferences', { sessionToken: token, saveProgressConsent, newsConsent }).then((result) => {
          if (!consentContextCurrent(generation, token, email, operation)) return Object.assign({}, result || {}, { stale: true });
          if (result && result.saved === true && result.saveProgressConsent === saveProgressConsent && result.newsConsent === newsConsent) {
            accountState = Object.assign({}, accountState || {}, { saveProgressConsent, newsConsent });
            optIn = saveProgressConsent === true;
          }
          return result;
        });
      });
      consentQueue = run.catch(() => {});
      return run;
    }
    function getProfile() { return call('mfGetStudentProfile', { sessionToken, frontId: settings.frontId }); }
    function saveCourseProgress(courseId, progress) {
      const base = coursePayload(courseId);
      return call('mfSaveCourseProgress', Object.assign(base, { progress: whitelistProgress(progress) }));
    }
    function getCourseProgress(courseId) { return call('mfGetCourseProgress', coursePayload(courseId)); }
    function getLearningState() { return call('mfGetLearningState', { sessionToken, frontId: settings.frontId }); }
    function authenticatedCoursePayload(courseId) {
      if (!validCourse(courseId)) throw new Error('courseId obrigatório.');
      return payloadBase(authenticatedToken(sessionToken), settings.frontId, courseId);
    }
    function setCertificateConsent(consent) {
      if (consent !== true && consent !== false) return Promise.reject(new Error('Informe uma escolha explícita para emitir certificado.'));
      return transport.request('mfSetCertificateConsent', { sessionToken: authenticatedToken(sessionToken), consent });
    }
    function setCertificateDisplayConsent(consent) {
      if (consent !== true && consent !== false) return Promise.reject(new Error('Informe uma escolha explícita para exibição pública.'));
      return transport.request('mfSetCertificateDisplayConsent', { sessionToken: authenticatedToken(sessionToken), consent });
    }
    function revokeCertificateDisplayByToken(token) {
      const clean = cleanString(token, 128);
      if (!/^[a-f0-9]{64}$/i.test(clean)) return Promise.reject(new Error('Informe a credencial reservada de revogação.'));
      return transport.request('mfRevokeCertificateDisplayByToken', { revocationToken: clean });
    }
    function getCourseCertificationStatus(courseId) { return transport.request('mfGetCourseCertificationStatus', authenticatedCoursePayload(courseId)); }
    function getFinalAvailabilityReadOnly(courseId) {
      const cleanCourseId = cleanString(courseId, 120);
      if (!validCourse(cleanCourseId)) return Promise.reject(new Error('courseId obrigatório.'));
      if (finalAvailabilityRequests.has(cleanCourseId)) return finalAvailabilityRequests.get(cleanCourseId);
      const request = transport.request('mfGetFinalAvailabilityReadOnly', { frontId: cleanString(settings.frontId, 40).toLowerCase(), courseId: cleanCourseId })
        .finally(() => { finalAvailabilityRequests.delete(cleanCourseId); });
      finalAvailabilityRequests.set(cleanCourseId, request);
      return request;
    }
    function getFinalAssessment(courseId) { return transport.request('mfGetFinalAssessment', authenticatedCoursePayload(courseId)); }
    function startFinalAssessment(courseId) { return transport.request('mfStartFinalAssessment', authenticatedCoursePayload(courseId)); }
    function submitFinalAssessment(courseId, attemptToken, fields) {
      let token, cleanFields;
      try { token = validAttemptToken(attemptToken); cleanFields = whitelistFinalFields(fields); } catch (error) { return Promise.reject(error); }
      return transport.request('mfSubmitFinalAssessment', Object.assign(authenticatedCoursePayload(courseId), cleanFields, { attemptToken: token }));
    }
    function saveLearningState(state, expectedRevision) {
      const cleanState = state && typeof state === 'object' ? state : {};
      if (JSON.stringify(cleanState).length > 18000) return Promise.reject(new Error('Estado de aprendizagem excede o limite de 18000 caracteres.'));
      return call('mfSaveLearningState', { sessionToken, frontId: settings.frontId, expectedRevision: expectedRevision == null ? 0 : expectedRevision, state: cleanState });
    }
    function issueCourseCertificate(courseId, printedName, certificateConsent) {
      if (settings.certificateEnabled !== true) return Promise.reject(new Error('Emissão de certificado indisponível nesta versão.'));
      if (!sessionToken || !accountState || accountState.emailVerified !== true) return Promise.reject(new Error('Cadastro autenticado necessário para emitir o certificado.'));
      if (!validCourse(courseId)) return Promise.reject(new Error('courseId obrigatório.'));
      const fullName = cleanString(printedName, 120);
      if (certificateConsent !== true) return Promise.reject(new Error('Consentimento explícito do certificado necessário.'));
      if (fullName.split(/\s+/).filter(Boolean).length < 2) return Promise.reject(new Error('Informe o nome completo para o certificado.'));
      // O backend deve validar a avaliação final e a nota mínima; o navegador não envia progresso/nota.
      return call(API_ROUTE_BY_METHOD.issueCourseCertificate, Object.assign(coursePayload(courseId), { printedName: fullName }));
    }
    function issueGuestCourseCertificate() {
      return Promise.reject(new Error('Cadastro autenticado necessário para emitir o certificado.'));
    }
    function validateCourseCertificate(serial) { return call('mfValidateCourseCertificate', { serial: cleanString(serial, 120) }); }
    function deleteMultiFrontData(confirmation) {
      if (!sessionToken) return Promise.reject(new Error('Sessão autenticada necessária para apagar os dados multifrente.'));
      if (confirmation !== DELETE_CONFIRMATION) return Promise.reject(new Error('Digite a confirmação exata: APAGAR MULTIFRENTE.'));
      return call('mfDeleteMultiFrontData', { sessionToken, confirmation: DELETE_CONFIRMATION }).then((result) => {
        clearSession();
        return result;
      });
    }
    return { channel: CHANNEL, frontId: settings.frontId, isEnabled: transport.enabled, isOptedIn: () => optIn, setOptIn, setSessionToken, clearSession, getSessionToken: () => sessionToken, getAccountState: () => accountState, requestRegistrationCode, registerAccount, requestEmailCode, confirmEmailCode, load, saveProfile, setConsentPreferences, getProfile, saveCourseProgress, getCourseProgress, getLearningState, saveLearningState, setCertificateConsent, setCertificateDisplayConsent, revokeCertificateDisplayByToken, getCourseCertificationStatus, getFinalAvailabilityReadOnly, getFinalAssessment, startFinalAssessment, submitFinalAssessment, issueCourseCertificate, issueGuestCourseCertificate, validateCourseCertificate, deleteMultiFrontData, dispose: transport.dispose, hasIframe: transport.hasFrame, getTargetOrigin: transport.getTargetOrigin };
  }
  return { CHANNEL, FRONTS: Array.from(FRONTS), DEFAULT_BRIDGE_ORIGIN, PROFILE_KEYS, PROGRESS_KEYS, DELETE_CONFIRMATION, API_ROUTE_BY_METHOD, SUPPORTED_ACTIONS: Array.from(ACTIONS), whitelistProfile, whitelistProgress, createTransport, createClient };
});
