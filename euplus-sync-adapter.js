/* EU+ access adapter: conteúdo aberto; cadastro/sincronização opcionais e condicionados à integração confirmada. */
(function (root) {
  'use strict';
  var script = document.currentScript, frontId = script && script.dataset.frontId, rootNode = document.getElementById('euplus-sync-root');
  var enabled = root.EUPlusMF_PUBLIC_ENABLED === true;
  function runBridgeReadyPreflight() {
    try { if (new URLSearchParams(root.location.search || '').get('euplusBridgePreflight') !== 'ready-only') return; } catch (_) { return; }
    if (document.getElementById('euplus-bridge-preflight')) return;
    var status = document.createElement('p');
    status.id = 'euplus-bridge-preflight';
    status.setAttribute('role', 'status');
    status.textContent = 'Preflight somente de handshake: nenhuma chamada de conta ou certificado será feita.';
    (document.body || document.documentElement).appendChild(status);
    if (!root.EUPlusCourseClient || typeof root.EUPlusCourseClient.createTransport !== 'function') { status.textContent = 'Cliente de ponte indisponível; nenhuma RPC foi enviada.'; return; }
    var probe = root.EUPlusCourseClient.createTransport({ enabled: enabled, bridgeUrl: root.EUPlusMF_BRIDGE_URL || '', bridgeOrigin: root.EUPlusMF_BRIDGE_ORIGIN || '', window: root, document: document });
    if (!probe.enabled) { status.textContent = 'Ponte desabilitada ou URL/origem inválida; nenhum iframe ou RPC foi usado.'; probe.dispose(); return; }
    probe.checkReady(15000).then(function (origin) { status.textContent = 'Handshake ready confirmado. Pai: ' + root.location.origin + '; origem da ponte: ' + origin + '. Nenhuma RPC foi enviada.'; probe.dispose(); }, function (error) { status.textContent = 'Handshake ready não confirmado: ' + (error && error.message || 'sem detalhe') + '. Nenhuma RPC foi enviada.'; probe.dispose(); });
  }
  function mount() {
    runBridgeReadyPreflight();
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
    if (legacyRoot && root.EUPlusLegacyRecovery) root.EUPlusLegacyRecovery.mountLegacyRecovery({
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
