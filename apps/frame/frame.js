(function () {
  'use strict';
  var T = window.__CF_TEST__ || {};
  var FALLBACK_MS = T.fallbackMs || 90000;
  var BACKOFF = T.backoff || [1000, 2000, 5000, 10000, 30000];
  var DEBOUNCE_MS = T.debounceMs || 300;
  var REQ_TIMEOUT = T.requestTimeoutMs || 100000;

  var img = document.getElementById('f');
  var query = {};
  var pairs = location.search.replace(/^\?/, '').split('&');
  for (var i = 0; i < pairs.length; i++) {
    var kv = pairs[i].split('=');
    if (kv[0]) query[decodeURIComponent(kv[0])] = decodeURIComponent((kv[1] || '').replace(/\+/g, ' '));
  }

  // Same localStorage keys and JSON encoding as ImmichFrame's persist store.
  function load(key) {
    try {
      var v = window.localStorage.getItem(key);
      return v ? JSON.parse(v) : null;
    } catch (e) { return null; }
  }
  function save(key, value) {
    try { window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }
  function guid() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 3) | 8).toString(16);
    });
  }

  var client = query.client || load('clientIdentifier') || guid();
  save('clientIdentifier', client);
  var secret = query.authsecret || load('authSecret');
  if (query.authsecret) save('authSecret', secret);

  function request(method, url, body, type, done) {
    var x = new XMLHttpRequest();
    x.open(method, url, true);
    if (secret) x.setRequestHeader('Authorization', 'Bearer ' + secret);
    if (body) x.setRequestHeader('Content-Type', 'application/json');
    if (type) x.responseType = type;
    x.timeout = REQ_TIMEOUT;
    x.onload = function () { done(x); };
    x.onerror = x.ontimeout = function () { done(null); };
    x.send(body ? JSON.stringify(body) : null);
    return x;
  }

  var shown = null;
  var seq = 0;
  function show(blob) {
    var url = (window.URL || window.webkitURL).createObjectURL(blob);
    var mine = ++seq;
    var pre = new Image();
    // Swap in the element that is already decoded; giving the visible one a new src would load it again.
    function swap() {
      if (mine !== seq) { revoke(url); return; }
      pre.id = img.id;
      img.parentNode.replaceChild(pre, img);
      img = pre;
      if (shown) revoke(shown);
      shown = url;
    }
    pre.alt = '';
    pre.onload = function () {
      if (pre.decode) pre.decode().then(swap, swap);
      else swap();
    };
    pre.onerror = function () { revoke(url); };
    pre.src = url;
  }
  function revoke(url) { (window.URL || window.webkitURL).revokeObjectURL(url); }

  var fallbackTimer = 0;
  function armFallback() {
    clearTimeout(fallbackTimer);
    fallbackTimer = setTimeout(function () {
      request('GET', '/api/Frame/Fallback?clientIdentifier=' + encodeURIComponent(client), null, 'blob', function (x) {
        if (x && x.status === 200) show(x.response);
      });
    }, FALLBACK_MS);
  }

  var after = '';
  var failures = 0;
  function poll() {
    var url = '/api/Frame/Next?clientIdentifier=' + encodeURIComponent(client) + '&after=' + encodeURIComponent(after);
    request('GET', url, null, 'blob', function (x) {
      if (x && x.status === 200) {
        failures = 0;
        after = x.getResponseHeader('X-Frame-Id') || after;
        armFallback();
        show(x.response);
        poll();
      } else if (x && x.status === 204) {
        failures = 0;
        poll();
      } else {
        after = '';
        var wait = BACKOFF[Math.min(failures, BACKOFF.length - 1)];
        failures++;
        setTimeout(poll, wait);
      }
    });
  }

  var checkTimer = 0;
  function checkIn() {
    request('POST', '/api/Device/CheckIn', {
      clientIdentifier: client,
      width: window.innerWidth,
      height: window.innerHeight,
      dpr: window.devicePixelRatio || 1,
      userAgent: navigator.userAgent
    }, null, function () {});
  }
  function scheduleCheckIn() {
    clearTimeout(checkTimer);
    checkTimer = setTimeout(checkIn, DEBOUNCE_MS);
  }

  function sendInput(kind) {
    request('POST', '/api/Frame/Input', { clientIdentifier: client, kind: kind }, null, function () {});
  }

  var KEYS = { ArrowRight: 'next', ArrowLeft: 'previous', ' ': 'pause', Spacebar: 'pause', i: 'info', I: 'info' };
  var CODES = { 39: 'next', 37: 'previous', 32: 'pause', 73: 'info' };
  document.addEventListener('keydown', function (e) {
    var kind = KEYS[e.key] || CODES[e.keyCode];
    if (!kind) return;
    e.preventDefault();
    sendInput(kind);
  }, false);
  document.addEventListener('click', function (e) {
    var w = window.innerWidth;
    sendInput(e.clientX < w / 3 ? 'previous' : e.clientX > (w * 2) / 3 ? 'next' : 'pause');
  }, false);

  window.addEventListener('resize', scheduleCheckIn, false);
  window.addEventListener('orientationchange', scheduleCheckIn, false);

  checkIn();
  armFallback();
  poll();
})();
