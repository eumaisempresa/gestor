/* EU+ Access UI — conteúdo aberto; cadastro e salvamento remotos opcionais. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.EUPlusSyncUI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var FRONTS = ['empreender', 'negocio', 'gestor', 'vida', 'missao'];
  var LEGACY_SESSION_KEY = 'euplus:multifront:session:v1';
  var ACCESS_KEY_PREFIX = 'euplus:course-access:v1:';
  function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  function text(v, max) { return typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max || 200) : ''; }
  function escapeText(v) { return text(v, 500); }
  function courseId(course) { var c = obj(course); return text(c.course_id || c.courseId || c.id, 120); }
  function confirmReceivedCode(client, email, code) { return client.confirmEmailCode(email, code); }
  function sanitizeProfile(raw) { var p = obj(raw); return { firstName: text(p.firstName, 60), currentRole: text(p.currentRole, 120), desiredRole: text(p.desiredRole, 120), email: text(p.email, 254).toLowerCase(), whatsapp: text(p.whatsapp, 30) }; }
  function validEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email); }
  function validProfile(p) { return !!(p && p.firstName && p.currentRole && p.desiredRole && validEmail(p.email)); }
  function flags(value) { var out = {}; Object.keys(obj(value)).forEach(function (k) { var v = obj(value)[k]; if (v === true || v.concluido === true || v.concluida === true) out[k] = true; }); return out; }
  function mergeRemoteFlags(local, remote) { var a = obj(local), b = obj(remote), result = { modulos: {}, books: {}, avaliacoes: {} }; ['modulos', 'modules', 'books'].forEach(function (g) { var target = g === 'modules' ? 'modulos' : g; Object.assign(result[target], flags(a[g]), flags(b[g])); }); Object.assign(result.avaliacoes, flags(a.avaliacoes || a.miniProva), flags(b.avaliacoes || b.miniProva)); if (a.gestorProfileComplete === true || b.gestorProfileComplete === true) result.gestorProfileComplete = true; return result; }
  function accessStore(storage, frontId) {
    var s = storage || (typeof localStorage !== 'undefined' ? localStorage : null), key = ACCESS_KEY_PREFIX + text(frontId, 40);
    return {
      read: function () { if (!s) return null; try { var v = JSON.parse(s.getItem(key) || 'null'); return v && v.frontId === frontId && v.accessToken ? v : null; } catch (_) { return null; } },
      write: function (v) { if (s) s.setItem(key, JSON.stringify({ frontId: frontId, accessToken: text(v && v.accessToken, 4096), expiresAt: text(v && v.expiresAt, 80) })); },
      clear: function () { if (s) s.removeItem(key); }
    };
  }
  function clearClientSession(client) {
    if (!client) return;
    if (typeof client.setOptIn === 'function' && typeof client.isOptedIn === 'function' && client.isOptedIn()) client.setOptIn(false);
    if (typeof client.clearSession === 'function') client.clearSession();
  }
  function isExpiredAccessError(error, saved) {
    var expiresAt = saved && saved.expiresAt ? Date.parse(saved.expiresAt) : NaN;
    if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) return true;
    var code = text(error && (error.code || error.errorCode || error.name), 80).toLowerCase();
    var message = text(error && error.message || error, 300).toLowerCase();
    return /access[_ -]?expired|token[_ -]?expired|expired|expirad|401|unauthoriz/.test(code + ' ' + message)
      || /invalid[^a-z]+token|token[^a-z]+invalid/.test(code + ' ' + message);
  }
  function clone(value) { try { return JSON.parse(JSON.stringify(value == null ? {} : value)); } catch (_) { return {}; } }
  function same(a, b) { try { return JSON.stringify(a) === JSON.stringify(b); } catch (_) { return false; } }
  function hasGenuineLearningState(value) { var x = obj(value), sections = ['modules', 'books', 'assessments', 'certificates', 'profile', 'journey']; return sections.some(function (key) { var section = x[key]; return section && typeof section === 'object' && Object.keys(section).length > 0; }); }
  function errorText(e) { var message = text(e && e.message || e, 300); if (/tempo esgotado/i.test(message)) return 'A tentativa demorou demais. Tente novamente; se o código já chegou, digite-o sem pedir outro.'; return message || 'Erro desconhecido.'; }
  function createCoordinator(options) {
    var o = options || {}, optedIn = false, closed = false, client = o.client || null;
    var generation = 0, revision = 0, conflict = null, timer = null, queue = Promise.resolve(), activeIdentity = null;
    function requireOptIn() { if (closed) throw new Error('Componente encerrado.'); if (!optedIn) throw new Error('Cadastro e consentimento necessários antes de sincronizar.'); }
    function getCourses() { return typeof o.getCourses === 'function' ? (o.getCourses() || []) : []; }
    function localState() { return typeof o.getState === 'function' ? clone(o.getState() || {}) : {}; }
    function optIn() { if (closed) throw new Error('Componente encerrado.'); optedIn = true; generation += 1; if (client && typeof client.setOptIn === 'function') client.setOptIn(true); return true; }
    function setIdentity(identity) {
      if (closed) throw new Error('Componente encerrado.');
      var next = text(identity, 4096);
      if (!next) throw new Error('Identidade da conta ausente.');
      if (activeIdentity && activeIdentity !== next) {
        generation += 1; conflict = null;
        if (timer) { clearTimeout(timer); timer = null; }
        if (typeof o.clearState === 'function') o.clearState();
      }
      activeIdentity = next; optedIn = true; generation += 1;
      if (client && typeof client.setOptIn === 'function') client.setOptIn(true);
      return next;
    }
    function optOut() { generation += 1; activeIdentity = null; optedIn = false; conflict = null; if (timer) { clearTimeout(timer); timer = null; } if (client && typeof client.setOptIn === 'function' && client.isOptedIn && client.isOptedIn()) client.setOptIn(false); }
    function enqueue(fn) { var run = queue.then(fn, fn); queue = run.catch(function () {}); return run; }
    function conflictError(message, state, rev) { return Object.assign(new Error(message), { conflict: true, state: clone(state || {}), revision: rev }); }
    function currentGeneration(g) { return !closed && g === generation && optedIn; }
    function guardedReplaceState(state, g) {
      if (!currentGeneration(g) || typeof o.replaceState !== 'function') return Promise.resolve({ stale: true });
      var result;
      try {
        // The adapter contract must check this guard immediately before mutating state.
        result = o.replaceState(clone(state), function () { return currentGeneration(g); });
      } catch (error) {
        return Promise.reject(error);
      }
      return Promise.resolve(result).then(function (ok) {
        if (!currentGeneration(g)) return { stale: true };
        if (ok === false) throw new Error('O andamento remoto não foi aplicado.');
        return { applied: true };
      });
    }
    function saveSnapshot(snapshot, expected) {
      requireOptIn(); var sent = clone(snapshot), g = generation;
      return Promise.resolve(client.saveLearningState(sent, expected)).then(function (result) {
        if (g !== generation || !optedIn) return { stale: true };
        if (result && result.conflict === true) { conflict = { localState: sent, remoteState: clone(result.state || {}), remoteRevision: result.revision }; return Promise.reject(conflictError('Conflito de versão; escolha local ou remoto.', result.state, result.revision)); }
        if (!result || result.saved !== true) throw new Error('Salvamento não confirmado pelo servidor.');
        revision = result.revision == null ? expected : result.revision;
        var current = same(localState(), sent);
        if (current && typeof o.onSaved === 'function') o.onSaved({ saved: true, revision: revision });
        if (!current && optedIn && !conflict) scheduleAutosave();
        return current ? { saved: true, revision: revision } : { saved: false, superseded: true, revision: revision };
      });
    }
    function fullSync() {
      requireOptIn();
      if (!client || typeof client.getLearningState !== 'function' || typeof client.saveLearningState !== 'function') return Promise.reject(new Error('Sincronização não configurada.'));
      var g = generation;
      return enqueue(function () { if (g !== generation || !optedIn) return Promise.resolve({ stale: true }); return Promise.resolve(client.getLearningState()).then(function (remote) {
        if (g !== generation) return { stale: true };
        var local = localState(), found = remote && remote.found === true, remoteState = found ? (remote.state || {}) : null;
        revision = found ? (remote.revision || 0) : 0;
        if (found && !hasGenuineLearningState(local)) {
          if (typeof o.replaceState !== 'function') return Promise.reject(new Error('Restauração local indisponível.'));
          return guardedReplaceState(remoteState, g).then(function (result) {
            if (result.stale) return result;
            if (same(localState(), remoteState)) {
              if (typeof o.onSaved === 'function') o.onSaved({ saved: true, restored: true, revision: revision });
            } else if (optedIn && !conflict) scheduleAutosave();
            return { restored: true, saved: true, revision: revision, courses: getCourses().length };
          });
        }
        if (found && !same(local, remoteState)) { conflict = { localState: local, remoteState: clone(remoteState), remoteRevision: revision }; return Promise.reject(conflictError('Há versões diferentes. Escolha qual manter.', remoteState, revision)); }
        return saveSnapshot(local, revision).then(function (result) { return result.stale || result.saved !== true ? result : { saved: true, revision: result.revision, courses: getCourses().length }; });
      }); });
    }
    function scheduleAutosave() { if (closed || !optedIn || conflict || timer) return; timer = setTimeout(function () { timer = null; flushAutosave(); }, Number(o.debounceMs) || 220); }
    function flushAutosave() { if (closed || !optedIn || conflict) return Promise.resolve({ skipped: true }); var g = generation; return enqueue(function () { if (g !== generation || !optedIn || conflict) return { stale: true }; return saveSnapshot(localState(), revision); }); }
    function onLearningChange(event) { var d = event && event.detail || {}; if (!closed && optedIn && d.requiresConsent !== true) scheduleAutosave(); }
    function resolveConflict(choice) {
      if (!conflict) return Promise.reject(new Error('Não há conflito pendente.'));
      var c = conflict, current = localState();
      if (choice === 'remote') {
        if (!same(current, c.localState)) return Promise.reject(new Error('O andamento local mudou; escolha novamente.'));
        if (typeof o.replaceState !== 'function') return Promise.reject(new Error('Restauração local indisponível.'));
        var g = generation;
        return guardedReplaceState(c.remoteState, g).then(function (result) { if (result.stale) return result; conflict = null; return { choice: 'remote' }; });
      }
      if (choice !== 'local') return Promise.reject(new Error('Escolha local ou remoto.'));
      return enqueue(function () { return saveSnapshot(localState(), c.remoteRevision).then(function (result) { conflict = null; return { choice: 'local', revision: result.revision }; }); });
    }
    var target = o.eventTarget || (typeof window !== 'undefined' ? window : null);
    if (target && target.addEventListener) target.addEventListener('euplus:learning-change', onLearningChange);
    function close() {
      if (closed) return;
      closed = true; optOut();
      if (target && target.removeEventListener) target.removeEventListener('euplus:learning-change', onLearningChange);
      if (client && typeof client.dispose === 'function') client.dispose();
    }
    return { isOptedIn: function () { return optedIn; }, optIn: optIn, setIdentity: setIdentity, optOut: optOut, syncAll: fullSync, flushAutosave: flushAutosave, resolveConflict: resolveConflict, close: close };
  }
  function mount(options) {
    var o = options || {}, root = o.root, client = o.client || null;
    if (!root || typeof root.appendChild !== 'function') throw new Error('root é obrigatório.');
    var coordinator = createCoordinator(o), doc = root.ownerDocument;
    root.innerHTML = '';
    var panel = doc.createElement('section');
    panel.className = 'euplus-sync-panel euplus-access-panel';
    panel.setAttribute('aria-labelledby', 'euplus-sync-title');
    panel.innerHTML = '<div class="euplus-sync-head"><div><p class="euplus-eyebrow">EU+ · conta opcional</p><h2 id="euplus-sync-title"></h2></div><span class="euplus-account-badge" data-badge hidden>Conta ativa</span></div>' +
      '<p class="euplus-lead">Estude livremente, sem login e sem código. A conta é opcional.</p>' +
      '<p class="euplus-help">O andamento fica neste navegador. Só será enviado à conta depois de você criar uma conta ou entrar e autorizar explicitamente o salvamento.</p>' +
      '<div data-public><div class="euplus-form-actions"><button type="button" class="euplus-primary" data-action="register-start">Criar conta para salvar progresso</button><button type="button" class="euplus-secondary" data-action="login-start">Entrar</button></div></div>' +
      '<form data-code hidden><h3 data-code-title></h3><p class="euplus-help" data-code-help></p><label>E-mail<input name="email" type="email" autocomplete="email" maxlength="254" required></label><p class="euplus-help" data-legal-links>Ao criar uma conta, consulte os <a href="https://ails.eumaisempresa.com.br/privacidade/" target="_blank" rel="noopener noreferrer">Termos de uso</a> e a <a href="https://ails.eumaisempresa.com.br/privacidade/" target="_blank" rel="noopener noreferrer">Política de privacidade</a>.</p><label>Código de 6 dígitos<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}"></label><p class="euplus-help" data-code-step>Etapa 1: envie o código para este e-mail.</p><div class="euplus-form-actions"><button type="submit" class="euplus-primary" data-code-submit disabled>Enviar código</button><button type="button" class="euplus-secondary" data-action="back">Voltar</button></div></form>' +
      '<form data-register hidden><h3>Concluir cadastro</h3><p class="euplus-help">O código é confirmado somente neste cadastro. Nenhuma preferência é aceita automaticamente.</p><label>Primeiro nome<input name="firstName" autocomplete="given-name" maxlength="60" required></label><label>Cargo atual<input name="currentRole" maxlength="120" required></label><label>Cargo desejado<input name="desiredRole" maxlength="120" required></label><label>E-mail validado<input name="email" type="email" maxlength="254" required></label><label>WhatsApp <span>(opcional)</span><input name="whatsapp" type="tel" maxlength="30"></label><label class="euplus-consent-check"><input type="checkbox" name="saveProgress"><span>Quero salvar meu progresso nesta conta (opcional).</span></label><label class="euplus-consent-check"><input type="checkbox" name="newsConsent"><span>Quero receber novidades por e-mail (opcional).</span></label><label class="euplus-consent-check"><input type="checkbox" name="certificateIssueConsent"><span>Quero aceitar os termos opcionais para emissão de certificado (opcional). <a href="https://ails.eumaisempresa.com.br/privacidade/" target="_blank" rel="noopener noreferrer">Consultar os termos (seção 4)</a></span></label><label class="euplus-consent-check"><input type="checkbox" name="certificateDisplayConsent"><span>Quero autorizar separadamente a exibição pública do certificado (opcional).</span></label><p class="euplus-help">As quatro escolhas começam desmarcadas. Estudo e criação de conta não são bloqueados por recusar qualquer uma delas.</p><div class="euplus-form-actions"><button type="submit" class="euplus-primary">Criar conta</button><button type="button" class="euplus-secondary" data-action="back">Voltar</button></div></form>' +
      '<div data-account hidden><p data-account-label></p><label class="euplus-consent-check"><input type="checkbox" data-save><span>Salvar meu progresso nesta conta.</span></label><label class="euplus-consent-check"><input type="checkbox" data-news><span>Receber novidades por e-mail (opcional).</span></label><p class="euplus-help" data-certificate-consent-status></p><button type="button" class="euplus-secondary" data-action="retry-certificate-consents" hidden>Repetir consentimentos de certificado pendentes</button><button type="button" class="euplus-secondary" data-action="save-consents">Salvar preferências</button><button type="button" class="euplus-secondary" data-action="logout">Sair da conta</button></div>' +
      '<div class="euplus-conflict" hidden><strong>Há versões diferentes do andamento.</strong><p>Nenhuma foi sobrescrita; escolha qual manter.</p><button type="button" class="euplus-secondary" data-action="keep-local">Manter este dispositivo</button><button type="button" class="euplus-secondary" data-action="keep-remote">Usar a conta</button></div><div class="euplus-status" data-status role="status" aria-live="polite"></div>';
    root.appendChild(panel);
    panel.querySelector('#euplus-sync-title').textContent = text(o.title || 'Conta e andamento opcional', 120);
    var publicBox=panel.querySelector('[data-public]'), codeForm=panel.querySelector('[data-code]'), registerForm=panel.querySelector('[data-register]'), accountBox=panel.querySelector('[data-account]'), conflictBox=panel.querySelector('.euplus-conflict'), status=panel.querySelector('[data-status]');
    var mode='register', pendingEmail='', pendingCode='', destroyed=false, pendingCertificateConsents=null, uiGeneration=0, preferenceOperation=0;
    function newUiContext(){ uiGeneration+=1; preferenceOperation=0; return uiGeneration; }
    function accountContext(){ return { token:typeof client.getSessionToken==='function'?text(client.getSessionToken(),240):'', identity:confirmedIdentity({state:client&&client.getAccountState&&client.getAccountState()}) }; }
    function currentPreference(op, context){ var now=accountContext(); return op.generation===uiGeneration && op.number===preferenceOperation && now.token===context.token && now.identity===context.identity; }
    function say(message,error){ status.textContent=escapeText(message); status.className='euplus-status'+(error?' is-error':''); }
    function confirmedIdentity(result){ var source=obj(result), state=obj(source.state), account=obj(client&&client.getAccountState&&client.getAccountState()), email=text(state.email || account.email,254).toLowerCase(); return validEmail(email) ? email : ''; }
    function confirmedSaveConsent(result, expected){ var source=obj(result), state=obj(source.state), hasSource=typeof source.saveProgressConsent==='boolean', hasState=typeof state.saveProgressConsent==='boolean'; if(!hasSource && !hasState) return null; if(hasSource && hasState && source.saveProgressConsent!==state.saveProgressConsent) return null; var value=hasSource?source.saveProgressConsent:state.saveProgressConsent; return typeof expected==='boolean' && value!==expected ? null : value; }
    function confirmedNewsConsent(result, expected){ var source=obj(result), state=obj(source.state), hasSource=typeof source.newsConsent==='boolean', hasState=typeof state.newsConsent==='boolean'; if(!hasSource && !hasState) return null; if(hasSource && hasState && source.newsConsent!==state.newsConsent) return null; var value=hasSource?source.newsConsent:state.newsConsent; return typeof expected==='boolean' && value!==expected ? null : value; }
    function invalidateRegistrationCode(nextEmail, rebind){ pendingCode=''; if(rebind) pendingEmail=nextEmail; codeForm.elements.code.value=''; codeForm.querySelector('[data-code-submit]').textContent='Enviar código'; codeForm.querySelector('[data-code-step]').textContent='Etapa 1: envie o código para este e-mail.'; }
    function showCode(nextMode){ mode=nextMode; publicBox.hidden=true; registerForm.hidden=true; codeForm.hidden=false; codeForm.querySelector('[data-code-title]').textContent=nextMode==='register'?'Criar conta':'Entrar'; codeForm.querySelector('[data-code-help]').textContent=nextMode==='register'?'Informe seu e-mail para receber o código de cadastro.':'Informe seu e-mail para receber o código de login.'; codeForm.querySelector('[data-code-step]').textContent='Etapa 1: envie o código para este e-mail.'; codeForm.querySelector('[data-code-submit]').textContent='Enviar código'; codeForm.elements.email.value=pendingEmail; codeForm.elements.code.value=''; codeForm.querySelector('[data-code-submit]').disabled = true; }
    function reset(){ newUiContext(); signalMode('temporary',{identityKey:'',saveConsent:false}); publicBox.hidden=false; codeForm.hidden=true; registerForm.hidden=true; accountBox.hidden=true; conflictBox.hidden=true; panel.querySelector('[data-badge]').hidden=true; panel.querySelector('[data-save]').checked=false; panel.querySelector('[data-news]').checked=false; pendingEmail=''; pendingCode=''; }
    function certificateConsentValid(kind, result, choice){ var r=obj(result); if(r.saved !== true) return false; if(kind==='issue') return r.certificateConsent===choice && r.certificateIssueConsent===choice; return r.certificateDisplayConsent===choice && Array.isArray(r.revocationTokens); }
   function confirmCertificateConsent(kind){ var entry=pendingCertificateConsents && pendingCertificateConsents[kind]; if(!entry || entry.confirmed) return Promise.resolve({skipped:true}); var method=kind==='issue'?'setCertificateConsent':'setCertificateDisplayConsent'; if(!client || typeof client[method] !== 'function') return Promise.reject(new Error('Consentimento de '+(kind==='issue'?'emissão':'exibição')+' não configurado nesta versão.')); return Promise.resolve(client[method](entry.choice)).then(function(result){ if(!certificateConsentValid(kind,result,entry.choice)) throw new Error('Consentimento de '+(kind==='issue'?'emissão':'exibição')+' não confirmado pelo servidor.'); entry.confirmed=true; entry.error=''; return result; }).catch(function(error){ entry.error=errorText(error); throw error; }); }
   function updateCertificateConsentUI(){ var statusNode=panel.querySelector('[data-certificate-consent-status]'), retry=panel.querySelector('[data-action="retry-certificate-consents"]'), pending=pendingCertificateConsents; if(!pending){ statusNode.textContent=''; retry.hidden=true; return; } var kinds=['issue','display'], labels={issue:'emissão',display:'exibição pública'}, failed=kinds.filter(function(kind){return !pending[kind].confirmed;}), confirmed=kinds.filter(function(kind){return pending[kind].confirmed;}); if(!failed.length){ statusNode.textContent='Os dois consentimentos de certificado foram confirmados pelo servidor; emissão e exibição continuam separadas e opcionais.'; retry.hidden=true; return; } statusNode.textContent=(confirmed.length?'Consentimento de '+labels[confirmed[0]]+' confirmado. ':'')+'Consentimento de '+failed.map(function(kind){return labels[kind];}).join(' e ')+' pendente: '+(pending[failed[0]].error || 'confirmação remota necessária')+' Apenas a chamada pendente será repetida.'; retry.hidden=false; }
   function confirmPendingCertificateConsents(){ if(!pendingCertificateConsents) return Promise.resolve(); var sequence=['issue','display']; return sequence.reduce(function(chain,kind){ return chain.then(function(){ var entry=pendingCertificateConsents[kind]; return entry.confirmed ? null : confirmCertificateConsent(kind); }); },Promise.resolve()).then(function(){ updateCertificateConsentUI(); },function(error){ updateCertificateConsentUI(); throw error; }); }
   function activate(result,isNew,saveConsent,newsConsent,certificateChoices){ newUiContext(); var r=obj(result), confirmedSave=confirmedSaveConsent(r,saveConsent); if(confirmedSave!==true && confirmedSave!==false) throw new Error('O servidor não confirmou explicitamente a preferência de salvamento.'); var token=text(r.sessionToken,240); if(token && client && client.setSessionToken) client.setSessionToken(token,r.state); var identity=confirmedIdentity(r), save=confirmedSave && !!identity, state=obj(r.state), news=newsConsent===true || state.newsConsent===true; pendingCertificateConsents=certificateChoices ? { issue:{choice:certificateChoices.issue===true,confirmed:false,error:''}, display:{choice:certificateChoices.display===true,confirmed:false,error:''} } : null; if(save) coordinator.setIdentity(identity); else coordinator.optOut(); publicBox.hidden=true; codeForm.hidden=true; registerForm.hidden=true; accountBox.hidden=false; signalMode('account',{identityKey:identity,saveConsent:save,isNewAccount:isNew}); panel.querySelector('[data-badge]').hidden=false; panel.querySelector('[data-save]').checked=save; panel.querySelector('[data-news]').checked=news; panel.querySelector('[data-account-label]').textContent='Conta ativa. Preferências de salvamento e novidades são separadas.'; updateCertificateConsentUI(); say(isNew?'Conta criada.':'Login confirmado.'); if(save) coordinator.syncAll().then(function(x){ if(x && x.conflict){ conflictBox.hidden=false; say('Há versões diferentes. Escolha qual manter.',true); } else if(x && x.saved) say(x.restored?'Andamento recuperado da conta.':'Andamento salvo na conta.'); }).catch(function(e){say('Conta ativa; sincronização não confirmada: '+errorText(e),true);}); if(certificateChoices) confirmPendingCertificateConsents().catch(function(){ say('Conta criada; há consentimentos de certificado pendentes. Nenhuma escolha foi aceita automaticamente.',true); }); }
    panel.querySelector('[data-action="register-start"]').addEventListener('click',function(){ mode='register'; showCode('register'); });
    panel.querySelector('[data-action="login-start"]').addEventListener('click',function(){ mode='login'; showCode('login'); });
    panel.querySelector('[data-action="back"]').addEventListener('click',function(){ reset(); say('Conteúdo aberto. Você pode estudar sem cadastro.'); });
    codeForm.addEventListener('input',function(){ var email=text(codeForm.elements.email.value,254).toLowerCase(), hasCode=!!text(codeForm.elements.code.value,12).replace(/\s/g,''); codeForm.querySelector('[data-code-submit]').disabled=!validEmail(email) || (hasCode && !/^[0-9]{6}$/.test(text(codeForm.elements.code.value,12).replace(/\s/g,''))); codeForm.querySelector('[data-code-submit]').textContent=hasCode?'Confirmar código':'Enviar código'; codeForm.querySelector('[data-code-step]').textContent=hasCode?'Etapa 2: confirme o código recebido para continuar.':'Etapa 1: envie o código para este e-mail.'; });
    codeForm.addEventListener('submit',function(ev){ ev.preventDefault(); var email=text(codeForm.elements.email.value,254).toLowerCase(), code=text(codeForm.elements.code.value,12).replace(/\s/g,''); if(!validEmail(email)) return say('Informe um e-mail válido.',true); pendingEmail=email; if(!code){ say('Enviando código…'); var request=mode==='register'?client.requestRegistrationCode(email):client.requestEmailCode(email); return Promise.resolve(request).then(function(){say('Código enviado. Digite os 6 dígitos recebidos.'); codeForm.querySelector('[data-code-step]').textContent='Etapa 2: confirme o código recebido para continuar.'; codeForm.querySelector('[data-code-submit]').textContent='Confirmar código'; codeForm.elements.code.focus();}).catch(function(e){say('Não foi possível enviar: '+errorText(e),true);}); } if(!/^[0-9]{6}$/.test(code)) return say('Informe um código de 6 dígitos.',true); say('Confirmando código…'); if(mode==='register'){ pendingCode=code; registerForm.hidden=false; codeForm.hidden=true; registerForm.elements.email.value=email; registerForm.elements.firstName.focus(); say('Código recebido. Preencha os dados para concluir o cadastro.'); } else { var confirmationGeneration=uiGeneration; Promise.resolve(client.confirmEmailCode(email,code)).then(function(r){if(confirmationGeneration!==uiGeneration || (r&&r.stale))return;activate(r,false);}).catch(function(e){if(confirmationGeneration===uiGeneration)say('Não foi possível confirmar: '+errorText(e),true);}); } });
    registerForm.addEventListener('input',function(ev){ if(ev.target===registerForm.elements.email){ var edited=sanitizeProfile({email:ev.target.value}).email; if(pendingCode && edited!==pendingEmail) invalidateRegistrationCode(edited,false); } });
    registerForm.addEventListener('submit',function(ev){ ev.preventDefault(); var f=registerForm.elements, submit=registerForm.querySelector('button[type="submit"]'), profile=sanitizeProfile({firstName:f.firstName.value,currentRole:f.currentRole.value,desiredRole:f.desiredRole.value,email:f.email.value,whatsapp:f.whatsapp.value}); if(profile.email!==pendingEmail){ invalidateRegistrationCode(profile.email,true); codeForm.hidden=false; registerForm.hidden=true; showCode('register'); return say('O e-mail foi alterado; o código anterior foi invalidado. Envie um novo código para este e-mail.',true); } if(!/^[0-9]{6}$/.test(pendingCode)) return say('Confirme primeiro o código de 6 dígitos enviado ao e-mail.',true); if(!validProfile(profile)) return say('Preencha nome, cargo atual, cargo desejado e e-mail.',true); if(!f.saveProgress.checked && f.saveProgress.checked!==false) return say('Escolha explicitamente o salvamento.',true); submit.disabled=true; say('Criando conta…'); var registrationGeneration=uiGeneration; Promise.resolve(client.registerAccount(pendingEmail,pendingCode,profile,f.saveProgress.checked,f.newsConsent.checked)).then(function(r){ if(registrationGeneration!==uiGeneration || (r&&r.stale))return; pendingCode=''; activate(r,true,f.saveProgress.checked,f.newsConsent.checked,{issue:f.certificateIssueConsent.checked,display:f.certificateDisplayConsent.checked}); }).catch(function(e){ if(registrationGeneration!==uiGeneration)return; submit.disabled=false; say('Não foi possível concluir o cadastro: '+errorText(e),true); }); });
    panel.querySelector('[data-action="retry-certificate-consents"]').addEventListener('click',function(){ var retry=panel.querySelector('[data-action="retry-certificate-consents"]'); retry.disabled=true; confirmPendingCertificateConsents().then(function(){say('Consentimentos de certificado confirmados pelo servidor.');}).catch(function(){say('Conta ativa; apenas os consentimentos ainda pendentes precisam ser repetidos.',true);}).finally(function(){retry.disabled=false;}); });
   panel.querySelector('[data-action="save-consents"]').addEventListener('click',function(){ var save=panel.querySelector('[data-save]').checked, news=panel.querySelector('[data-news]').checked; if(!client||!client.setConsentPreferences) return say('Preferências não configuradas nesta versão.',true); var op={generation:uiGeneration,number:++preferenceOperation}, context=accountContext(); Promise.resolve().then(function(){return client.setConsentPreferences(save,news);}).then(function(result){ if(!currentPreference(op,context) || (result&&result.stale)) return; var r=obj(result), confirmedSave=confirmedSaveConsent(r,save), confirmedNews=confirmedNewsConsent(r,news), identity=confirmedIdentity({state:client.getAccountState&&client.getAccountState()}); if(r.saved!==true || (confirmedSave!==true && confirmedSave!==false)) throw new Error('O servidor não confirmou explicitamente a preferência de salvamento.'); if(confirmedNews!==true && confirmedNews!==false) throw new Error('O servidor não confirmou explicitamente a preferência de novidades.'); if(confirmedSave && !identity) throw new Error('O servidor não confirmou a identidade da conta.'); if(confirmedSave) coordinator.setIdentity(identity); else coordinator.optOut(); signalMode('account',{identityKey:confirmedSave?identity:'',saveConsent:confirmedSave,isNewAccount:false}); panel.querySelector('[data-save]').checked=confirmedSave; panel.querySelector('[data-news]').checked=confirmedNews; say('Preferências salvas.'); }).catch(function(e){if(currentPreference(op,context))say('Preferências não salvas: '+errorText(e),true);}); });
    panel.querySelector('[data-action="logout"]').addEventListener('click',function(){ coordinator.optOut(); if(client.clearSession) client.clearSession(); reset(); say('Você saiu da conta. O conteúdo continua aberto.'); });
    panel.querySelector('[data-action="keep-local"]').addEventListener('click',function(){ coordinator.resolveConflict('local').then(function(){conflictBox.hidden=true;say('Andamento deste dispositivo salvo na conta.');}).catch(function(e){say(errorText(e),true);}); });
    panel.querySelector('[data-action="keep-remote"]').addEventListener('click',function(){ coordinator.resolveConflict('remote').then(function(){conflictBox.hidden=true;say('Andamento da conta aplicado.');}).catch(function(e){say(errorText(e),true);}); });
    o.onSaved=function(r){if(r&&r.saved) say(r.restored?'Andamento recuperado da conta.':'Andamento salvo na conta.');};
    function signalMode(modeName, detail){ var eventDetail=Object.assign({mode:modeName,frontId:o.frontId}, detail||{}); if(typeof o.onAccessModeChanged==='function') o.onAccessModeChanged(eventDetail); var eventTarget=o.eventTarget || (doc && doc.defaultView); if(eventTarget && typeof eventTarget.dispatchEvent==='function' && typeof eventTarget.CustomEvent==='function') eventTarget.dispatchEvent(new eventTarget.CustomEvent('euplus:access-mode-changed',{detail:eventDetail})); }
    reset(); say('Conteúdo aberto. Você pode estudar sem cadastro.');
    return {coordinator:coordinator,panel:panel,access:null,destroy:function(){if(destroyed)return;destroyed=true;coordinator.close();panel.remove();}};
  }
  return { confirmReceivedCode: confirmReceivedCode, FRONTS: FRONTS, LEGACY_SESSION_KEY: LEGACY_SESSION_KEY, ACCESS_KEY_PREFIX: ACCESS_KEY_PREFIX, courseId: courseId, sanitizeProfile: sanitizeProfile, validProfile: validProfile, hasGenuineLearningState: hasGenuineLearningState, mergeRemoteFlags: mergeRemoteFlags, accessStore: accessStore, createCoordinator: createCoordinator, mount: mount };
});
