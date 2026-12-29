(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.EUPlusCourseClient = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const CHANNEL = 'euplus-course-v1';
  const VALIDATION_ACTION = 'mfValidateCourseCertificate';
  const DEFAULT_BRIDGE_ORIGIN = 'https://script.google.com';

  function cleanString(value, max) {
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
  }
  function allowedOrigin(url, base) {
    let parsed;
    try { parsed = new URL(url, base || 'https://localhost/'); } catch (_) { return ''; }
    return parsed.protocol === 'https:' ? parsed.origin : '';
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
        if (child === candidate || walk(child)) return true;
      }
      return false;
    }
    return walk(root);
  }
  function leafWindow(candidate) {
    try { return Number(candidate.length) === 0; } catch (_) { return false; }
  }

  function createTransport(options) {
    const settings = Object.assign({ enabled: false, bridgeUrl: '', bridgeOrigin: '', timeoutMs: 12000, window: null, document: null }, options || {});
    const hostWindow = settings.window || (typeof window !== 'undefined' ? window : null);
    const doc = settings.document || (typeof document !== 'undefined' ? document : null);
    const configuredOrigin = allowedOrigin(settings.bridgeOrigin || settings.bridgeUrl, hostWindow && hostWindow.location && hostWindow.location.href);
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
      frame.title = 'EU+ consulta pública de certificado';
      frame.setAttribute('aria-hidden', 'true');
      frame.style.display = 'none';
      frame.src = settings.bridgeUrl;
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
    function dispose() {
      if (hostWindow && listener) hostWindow.removeEventListener('message', listener);
      const error = new Error('Ponte encerrada.');
      if (readyState === 'pending') failReady(error); else rejectAll(error);
      readyState = 'closed';
      if (frame && frame.parentNode) frame.parentNode.removeChild(frame);
      frame = null;
      responseFrame = null;
    }
    function request(action, payload) {
      if (action !== VALIDATION_ACTION) return Promise.reject(new Error('Ação não permitida na página pública.'));
      if (!enabled) return Promise.reject(new Error('Consulta pública desabilitada.'));
      if (!hostWindow || !doc || typeof hostWindow.addEventListener !== 'function') return Promise.reject(new Error('Ambiente de ponte indisponível.'));
      const requestId = 'mf-' + (++sequence) + '-' + Date.now();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const error = new Error('Tempo esgotado na ponte EU+.');
          if (readyState === 'pending') failReady(error); else { pending.delete(requestId); reject(error); }
        }, Math.max(1, Number(settings.timeoutMs) || 12000));
        pending.set(requestId, { resolve, reject, timer });
        ensureReady().then((targetOrigin) => {
          const item = pending.get(requestId);
          if (!item) return;
          if (!frame || readyState !== 'ready' || targetOrigin !== observedOrigin) {
            clearTimeout(item.timer); pending.delete(requestId); item.reject(new Error('Ponte EU+ inválida.')); return;
          }
          try {
            if (!responseFrame || !descendantWindow(frame.contentWindow, responseFrame)) throw new Error('Fonte da ponte inválida.');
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
        if (data.type !== 'response' || typeof data.requestId !== 'string' || readyState !== 'ready' || event.origin !== observedOrigin) return;
        const item = pending.get(data.requestId);
        if (!item) return;
        clearTimeout(item.timer); pending.delete(data.requestId);
        if (data.ok === true) item.resolve(data.result);
        else item.reject(new Error(cleanString(data.error && data.error.message || data.error, 500) || 'Falha na consulta pública.'));
      };
      hostWindow.addEventListener('message', listener);
    }
    return { enabled, request, dispose, hasFrame: () => Boolean(frame), getTargetOrigin: () => observedOrigin };
  }

  return { CHANNEL, VALIDATION_ACTION, DEFAULT_BRIDGE_ORIGIN, createTransport };
});
