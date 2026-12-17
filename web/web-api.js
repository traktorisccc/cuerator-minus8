// Cuerator — klienta web skatītājs (0.7): aizstāj Electron preload (window.cuerator).
// Tas pats interfeiss kā Cuerator; dati no pub.json (publicēts no rīka), komentāri — api.php (serverī, _c/klients.jsonl).
// 0.9.2: a.json — -8 izmaiņas klienta komentāros (izdzēsts / atjaunots / ✓ / atbilde), rīks to augšupielādē pats (~5 s pēc
// izmaiņas); ja a.json nav — kā līdz šim no pub.json. Pieprasījumiem laika limits (15 s) un saprotama kļūda (servera atbilde).
(function () {
  'use strict';
  var STATES = ['open', 'done', 'verified', 'wontfix', 'hidden'];
  var SHOWN = { open: 'open', done: 'done', verified: 'done', wontfix: 'done', hidden: 'hidden' }; // 0.8: atvērts / ✓
  var TIMEOUT = 15000;
  var pub = null;

  function own(msg) { var e = new Error(msg); e.cuerator = true; return e; }
  /** fetch ar laika limitu; kļūdas — cilvēku valodā ("Serveris atbildēja 403: …", "Serveris neatbildēja 15 s laikā"). */
  function request(url, opts) {
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, TIMEOUT);
    var o = Object.assign({ credentials: 'same-origin' }, opts || {});
    if (ctl) o.signal = ctl.signal;
    return fetch(url, o).then(function (r) {
      return r.text().then(function (t) {
        var j = null;
        try { j = JSON.parse(t); } catch (e) { /* nav JSON (piem. servera kļūdas lapa) */ }
        if (!r.ok) throw own('Serveris atbildēja ' + r.status + (j && j.error ? ': ' + j.error : r.statusText ? ' (' + r.statusText + ')' : ''));
        if (j === null || typeof j !== 'object') throw own('Serveris atbildēja nesaprotami (' + r.status + ')');
        return j;
      });
    }).catch(function (e) {
      if (e && e.cuerator) throw e;
      if (e && e.name === 'AbortError') throw own('Serveris neatbildēja ' + Math.round(TIMEOUT / 1000) + ' s laikā');
      throw own('Nav savienojuma ar serveri' + (e && e.message ? ' (' + e.message + ')' : ''));
    }).then(function (j) { clearTimeout(timer); return j; }, function (e) { clearTimeout(timer); throw e; });
  }
  function getJSON(url) {
    return request(url + (url.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now(), { cache: 'no-store' });
  }

  // Tas pats salikums kā core/comments.js fold(): notikumi → komentāri ar atbildēm un stāvokli
  function fold(events) {
    events = events.slice().sort(function (a, b) { return String(a.at).localeCompare(String(b.at)); });
    var byId = new Map();
    events.forEach(function (e) {
      if (e.type === 'comment' && e.id && !byId.has(e.id)) byId.set(e.id, Object.assign({}, e, { state: 'open', doneBy: null, doneAt: null, replies: [], history: [] }));
    });
    events.forEach(function (e) {
      var c;
      if (e.type === 'reply') { c = byId.get(e.replyTo); if (c) c.replies.push({ id: e.id, text: e.text, author: e.author, at: e.at }); }
      else if (e.type === 'state') {
        c = byId.get(e.comment);
        if (c && STATES.indexOf(e.state) >= 0) {
          c.state = SHOWN[e.state];
          if (c.state === 'done') { c.doneBy = e.author; c.doneAt = e.at; } else if (c.state === 'open') { c.doneBy = null; c.doneAt = null; }
          c.history.push({ state: c.state, author: e.author, at: e.at });
        }
      }
      else if (e.type === 'edit') { c = byId.get(e.comment); if (c && typeof e.text === 'string') c.text = e.text; }
    });
    return Array.from(byId.values());
  }

  // Tas pats kā core/comments.js approvals(): numurs → pēdējais klienta apstiprinājums
  function approvals(events) {
    var out = {};
    events.slice().sort(function (a, b) { return String(a.at).localeCompare(String(b.at)); }).forEach(function (e) {
      if (e.type === 'approval' && e.cue && (e.state === 'approved' || e.state === 'changes')) out[e.cue] = { id: e.id || null, state: e.state, versions: e.versions || {}, at: e.at, author: e.author };
    });
    return out;
  }

  // 0.9.2: autora notikumi — no a.json (jaunākie; rīks to atjauno pats), ja tā nav — no pub.json (publicēšanas brīdī)
  function loadAll() {
    return Promise.all([getJSON('api.php'), getJSON('a.json').catch(function () { return null; })]).then(function (res) {
      var ev = res[0];
      var a = res[1];
      var author = a && a.format === 'cuerator-a' && Array.isArray(a.events) ? a.events : (pub.authorEvents || []);
      var all = author.concat(Array.isArray(ev) ? ev : []);
      return { comments: fold(all), approvals: approvals(all) };
    });
  }
  function loadComments() { return loadAll().then(function (r) { return r.comments; }); }

  var handlers = {
    'web:load': function () {
      return getJSON('pub.json').then(function (p) {
        pub = p;
        return loadAll().catch(function () { return { comments: [], approvals: {} }; }).then(function (r) {
          return { data: p.data, scan: p.scan, comments: r.comments, approvals: r.approvals, publishedAt: p.publishedAt, logo: p.logo ? p.logo + '?v=' + encodeURIComponent(p.publishedAt || '') : null }; // 0.9.5: savs logo (ja publicētājam tāds ir)
        });
      });
    },
    'comments:load': function () { return loadComments(); },
    'comments:loadAll': function () { return loadAll(); },
    'comments:add': function (_root, _author, event) {
      // 0.9.2: stāvokļa notikumam (paslēpt) savs id — tāpat kā komentāriem (serveris to pieņem vai izveido pats)
      if (event && event.type === 'state' && !event.id) event = Object.assign({}, event, { id: 's_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) });
      return request('api.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(event) });
    },
    'recent:list': function () { return []; },
    'draft:load': function () { return null; },
    'app:info': function () { return { bins: {}, web: true }; },
  };

  window.cuerator = {
    web: true,
    call: function (channel) {
      var args = Array.prototype.slice.call(arguments, 1);
      var h = handlers[channel];
      if (!h) return Promise.reject(new Error('Klienta skatā nav pieejams'));
      try { return Promise.resolve(h.apply(null, args)); } catch (e) { return Promise.reject(e); }
    },
    on: function () { return function () {}; },
    flushed: function () {},
    pathForFile: function () { return null; },
  };
})();
