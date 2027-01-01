/* EU+ access adapter: conteúdo aberto; cadastro/sincronização opcionais e condicionados à integração confirmada. */
(function (root) {
  'use strict';
  var script = document.currentScript, frontId = script && script.dataset.frontId, rootNode = document.getElementById('euplus-sync-root');
  var enabled = root.EUPlusMF_PUBLIC_ENABLED === true;
  function hasLegacyKey(storage, key) {
    if (!storage || typeof storage.key !== 'function') return false;
    for (var index = 0; index < storage.length; index += 1) if (storage.key(index) === key) return true;
    return false;
  }
  function mount() {
    if (!rootNode || rootNode.dataset.mounted === 'true') return;
    if (!enabled) {
      rootNode.dataset.mounted = 'true';
      rootNode.innerHTML = '<section class="euplus-sync-panel euplus-access-panel" aria-labelledby="euplus-sync-title"><p class="euplus-eyebrow">EU+ · acesso aberto</p><h2 id="euplus-sync-title">Cadastro opcional</h2><p>O conteúdo está aberto sem código por e-mail e sem passe de 60 dias. O cadastro é opcional e o salvamento só ocorre com consentimento explícito. Se fechar ou recarregar esta página, as respostas podem se perder.</p><p>Salvar progresso e trabalhos em conta dependerá de cadastro opcional com consentimento explícito quando a integração estiver disponível; atualizações e novidades exigem opt-in separado.</p></section>';
      return;
    }
    if (!root.EUPlusSyncUI || !root.EUPlusCourseClient || !root.EUPlusFrontStagingBridge) return;
    rootNode.dataset.mounted = 'true';
    var bridge = root.EUPlusFrontStagingBridge;
    var legacyRoot = document.getElementById('euplus-legacy-recovery');
    var legacyKey = 'euplus.' + frontId + '.progress.v1';
    if (legacyRoot && root.EUPlusLegacyRecovery && hasLegacyKey(root.localStorage, legacyKey)) root.EUPlusLegacyRecovery.mountLegacyRecovery({
      root: legacyRoot,
      frontId: frontId,
      storage: root.localStorage,
      eventTarget: root,
      getMode: function () { return { mode: bridge.getMode() }; },
      getState: function () { return bridge.getLearningState(); },
      replaceState: function (value, isCurrent) { return bridge.replaceLearningState(value, isCurrent); },
      normalizeLegacy: function (value) { return bridge.normalizeLegacy(value); }
    });
    var client = root.EUPlusCourseClient.createClient({ enabled: enabled, bridgeUrl: root.EUPlusMF_BRIDGE_URL, bridgeOrigin: root.EUPlusMF_BRIDGE_ORIGIN, frontId: frontId, consent: false, certificateEnabled: root.EUPlusMF_CERTIFICATE_ENABLED === true });
    if (typeof client.revokeCertificateDisplayByToken === 'function') {
      root.EUPlusCertificateRevocationClient = Object.freeze({
        revokeCertificateDisplayByToken: function (token) { return client.revokeCertificateDisplayByToken(token); }
      });
    }
    ['issueCourseCertificate', 'issueGuestCourseCertificate'].forEach(function (method) {
      if (root.EUPlusMF_CERTIFICATE_ENABLED !== true || typeof client[method] !== 'function') return;
      var issue = client[method];
      client[method] = function () {
        var courseId = arguments[0];
        var issuanceIdentity = bridge.getAccountIdentity ? bridge.getAccountIdentity() : '';
        var issuanceGeneration = bridge.getIdentityGeneration ? bridge.getIdentityGeneration() : undefined;
        return issue.apply(client, arguments).then(function (result) {
          if (root.EUPlusCertificateDelivery && typeof root.EUPlusCertificateDelivery.receiveIssueResult === 'function') root.EUPlusCertificateDelivery.receiveIssueResult(result, courseId, issuanceIdentity, issuanceGeneration);
          return result;
        });
      };
    });
    if (root.location && root.location.origin === root.EUPlusMF_SITE_ORIGIN && typeof client.getFinalAvailabilityReadOnly === 'function') root.EUPlusFinalAvailabilityClient = Object.freeze({ getFinalAvailabilityReadOnly: function (courseId) { return client.getFinalAvailabilityReadOnly(courseId); } });
    root.EUPlusAssessmentClient = {
      hasSession: function () { return typeof client.getSessionToken === 'function' && Boolean(client.getSessionToken()); },
      getSessionToken() { return typeof client.getSessionToken === 'function' ? client.getSessionToken() : null; },
      getFinalAvailabilityReadOnly: function (courseId) { return typeof client.getFinalAvailabilityReadOnly === 'function' ? client.getFinalAvailabilityReadOnly(courseId) : Promise.reject(new Error('Consulta read-only de disponibilidade indisponível.')); },
      getFinalAssessment: function (courseId) { return client.getFinalAssessment(courseId); },
      startFinalAssessment: function (courseId) { return client.startFinalAssessment(courseId); },
      submitFinalAssessment: function (courseId, attemptToken, fields) { return client.submitFinalAssessment(courseId, attemptToken, fields); }
    };
    if (root.EUPlusMF_CERTIFICATE_ENABLED === true) {
      root.EUPlusCertificateClient = {
        hasSession: function () { return typeof client.getSessionToken === 'function' && Boolean(client.getSessionToken()); },
        getSessionToken() { return typeof client.getSessionToken === 'function' ? client.getSessionToken() : null; },
        setCertificateConsent: function (value) { return client.setCertificateConsent(value); },
        setCertificateDisplayConsent: function (value) { return client.setCertificateDisplayConsent(value); },
        getCourseCertificationStatus: function (courseId) { return client.getCourseCertificationStatus(courseId); },
        startFinalAssessment: function (courseId) { return client.startFinalAssessment(courseId); },
        submitFinalAssessment: function (courseId, attemptToken, fields) { return client.submitFinalAssessment(courseId, attemptToken, fields); },
        issueCourseCertificate: function (courseId, printedName) { return client.issueCourseCertificate(courseId, printedName, true); }
      };
    }
    var mounted = root.EUPlusSyncUI.mount({
      root: rootNode,
      client: client,
      frontId: frontId,
      title: 'Acesso e andamento · EU+ ' + frontId,
      getCourses: function () { return bridge.getCourses(); },
      getState: function () { return bridge.getLearningState(); },
      clearState: function () { return bridge.clearLearningState ? bridge.clearLearningState() : false; },
      replaceState: function (value, isCurrent) { return bridge.replaceLearningState(value, isCurrent); },
      getProgress: function (course) { return bridge.getProgress(course); },
      eventTarget: root
    });
    if (!enabled) {
      var status = mounted.panel.querySelector('[data-status]');
      if (status) status.textContent = root.location.origin === root.EUPlusMF_SITE_ORIGIN ? 'Acesso por código ainda não configurado nesta versão.' : 'Acesso por código disponível somente no domínio oficial EU+.';
    }
  }
  root.addEventListener('euplus:front-ready', mount, { once: true });
  mount();
})(window);
