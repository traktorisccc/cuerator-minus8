// Video un audio atskaņotāji no lokālā diska (file://). Kadru solis, taimkods, pilnekrāns (F).
import { h, icon, fmtTC, fmtDur, isSubmitKey, autoGrow, ENTER_HINT } from './dom.js';

let lastPlayer = null;

// 0.9.2: pārzīmējot (piem. uzspiežot marķieri vai pievienojot komentāru) video elements netiek veidots no jauna — tā pati
// atslēga un fails → tas pats <video> (pozīcija, kadrs, ielādētais paliek, nav mirgošanas). Safari citādi lēca uz sākumu:
// jaunajam video "#t=0.001" tika piemērots pēc atjaunotās pozīcijas. Vecā atskaņotāja klausītājus noņem (AbortController).
const videoCache = new Map(); // key → { video, src, ctl }
let pruneQueued = false;
function pruneVideos() {
  pruneQueued = false;
  for (const [k, c] of videoCache) {
    if (document.contains(c.video)) continue;
    c.ctl.abort();
    videoCache.delete(k);
    try { c.video.pause(); c.video.removeAttribute('src'); c.video.load(); } catch { /* nav kritiski */ }
  }
}
function takeVideo(key, src, make) {
  const c = key ? videoCache.get(key) : null;
  // tikai, ja vecais vēl ir lapā (pārzīmēšanas brīdī) — citādi to jau paņēmis cits atskaņotājs vai lapa aizvērta
  const reuse = !!(c && c.src === src && document.contains(c.video));
  if (c) c.ctl.abort();
  const video = reuse ? c.video : make();
  const ctl = new AbortController();
  if (key) videoCache.set(key, { video, src, ctl });
  if (!pruneQueued) { pruneQueued = true; setTimeout(pruneVideos, 0); } // pēc pārzīmēšanas: aizvērto lapu video atbrīvo
  return { video, signal: ctl.signal, reused: reuse };
}

function isTyping() {
  const a = document.activeElement;
  return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT');
}

document.addEventListener('keydown', (e) => {
  if (isTyping() || e.metaKey || e.ctrlKey || e.altKey) return;
  if (!lastPlayer || !document.body.contains(lastPlayer.el)) return;
  const full = document.fullscreenElement === lastPlayer.el;
  if (e.key === 'f' || e.key === 'F') { e.preventDefault(); lastPlayer.fullscreen(); }
  else if ((e.key === 'c' || e.key === 'C') && full && lastPlayer.focusFsComment) { e.preventDefault(); lastPlayer.focusFsComment(); }
  else if ((e.key === 'c' || e.key === 'C') && lastPlayer.onCommentKey && !lastPlayer.el.contains(document.activeElement)) {
    e.preventDefault(); lastPlayer.pause(); lastPlayer.onCommentKey(lastPlayer);
  }
  else if (e.key === ' ' && (full || document.activeElement === document.body)) { e.preventDefault(); lastPlayer.toggle(); }
  else if (full && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    e.preventDefault();
    const n = e.shiftKey ? lastPlayer.fps : 1;
    lastPlayer.step(e.key === 'ArrowLeft' ? -n : n);
  }
  if (full) lastPlayer.wake();
}, true);

/**
 * file — skenēšanas fails ({url, meta}); key — unikāla atslēga pozīcijas saglabāšanai.
 * ar — proporcijas ("W / H"); thumbs — 3 kadru URL vai null.
 */
/**
 * fsComment — { submit(text, tIn, tOut) → Promise, subtitles(t, { paused }) → [{id, t, text, meta, state, client}], markers() → atzīmes }:
 * pilnekrānā zem taimlaina vienmēr redzams komentāra lauks; komentāri — mazas kartītes virs sava marķiera (0.9.1).
 */
export function videoPlayer({ file, fps = 25, key, ar, thumbs = [], markers = [], onCommentKey = null, fsComment = null, below = null, onTimelineComment = null }) {
  const duration = (file.meta && file.meta.duration) || 0;
  // "#t=0.001" — pirmais kadrs, nevis melns laukums (Chromium, iOS Safari)
  const { video, signal, reused } = takeVideo(key, file.url, () => h('video', { src: `${file.url}#t=0.001`, preload: 'metadata', 'data-key': key, playsinline: true, disablepictureinpicture: true }));
  const on = (type, fn) => video.addEventListener(type, fn, { signal });
  const err = h('div', { class: 'player__error', hidden: true },
    'Šo failu Chromium neatskaņo (kodeks vai izmērs). Atskaņojamai kopijai vajadzēs proxy (ffmpeg) — 3. posma modulis.');
  const done = h('div', { class: 'ui-scrub__done', style: { width: '0%' } });
  const head = h('div', { class: 'ui-scrub__head', style: { left: '0%' } });
  let litIds = new Set(); // 0.9.1: marķieri, kuru komentāri pilnekrānā redzami kartītēs — izcelti
  const idsOf = (o) => o.ids || (o.id ? [o.id] : []);
  const markerEls = (list) => list.map((m) => {
    const o = typeof m === 'number' ? { pos: m } : m;
    const dur0 = duration || video.duration || 1; // 0.9.1: ja skenēšanā ilguma vēl nav — no video (sk. loadedmetadata)
    const left = o.pos != null ? o.pos : (o.t || 0) / dur0;
    const width = o.tOut != null && o.t != null ? Math.max(0, (o.tOut - o.t) / dur0) : 0;
    const ids = idsOf(o);
    // 0.9.2: viens marķieris kadram (+ skaitlis, ja 2+); pārlūka uzraksta vietā — kartīte, pavelkot peli (sk. showHover)
    return h('div', {
      class: `ui-scrub__marker ${o.cls || ''} ${width ? 'is-range' : ''}${ids.some((id) => litIds.has(id)) ? ' is-lit' : ''}`,
      title: o.items ? null : o.title || null, 'aria-label': o.label || null,
      'data-cid': o.id || null, 'data-ids': ids.length ? ids.join(' ') : null,
      style: { left: `${Math.min(1, left) * 100}%`, width: width ? `${Math.min(1 - left, width) * 100}%` : null },
      onPointerdown: o.onClick ? (e) => { e.stopPropagation(); hideHover(); o.onClick(); update(); } : null,
      onPointerenter: o.items ? (e) => showHover(e.currentTarget, o) : null,
      onPointerleave: o.items ? () => hideHover() : null,
    }, o.count > 1 ? h('span', { class: 'ui-scrub__count', 'aria-hidden': 'true' }, String(o.count)) : null);
  });
  let markerList = markers;
  const markerBox = h('div', { class: 'ui-scrub__markers' }, markerEls(markerList));
  const scrub = h('div', { class: 'ui-scrub', role: 'slider', tabindex: '0', 'aria-label': 'Pozīcija', 'aria-valuemin': '0', 'aria-valuemax': String(Math.round(duration)) },
    h('div', { class: 'ui-scrub__track' }), done, markerBox, head);
  const tc = h('span', { class: 'ui-tc' }, fmtTC(0, fps));
  const total = h('span', { class: 'ui-tc ui-muted' }, `/ ${fmtTC(duration, fps)}`);
  const playIcon = h('span', null, icon('play'));
  const playBtn = h('button', { class: 'ui-btn ui-btn--icon', type: 'button', 'aria-label': 'Atskaņot' }, playIcon);

  const dur = () => video.duration || duration || 1;
  // 0.9.1: komentāri pilnekrānā — maza kartīte virs sava marķiera (ar bultu un līniju uz to), pie ekrāna malām pieķeras
  // malai. Atskaņojot — komentārs ~3 s pie sava marķiera; apturot komentāra kadrā (uzspiežot marķieri) — tikai tā kadra
  // komentāri. Viena kadra komentāri — vienā kartītē; ja kartītes pārklātos — nākamā virs iepriekšējās (līdz 3).
  const cards = h('div', { class: 'player__cards', 'aria-live': 'polite' });
  const hoverBox = h('div', { class: 'player__hover', hidden: true }); // 0.9.2: kartīte ārpus pilnekrāna
  let subsKey = '';
  const markerIds = (m) => (m.dataset.ids ? m.dataset.ids.split(' ') : []);
  const lit = (ids) => {
    litIds = ids;
    for (const m of markerBox.children) m.classList.toggle('is-lit', markerIds(m).some((id) => ids.has(id)));
  };
  const card = (g) => h('div', { class: 'fscard', 'data-t': String(g.t), 'data-cid': g.items[0].id },
    g.items.map((x) => h('div', { class: `fscard__item is-${x.state}${x.client ? ' is-client' : ''}` },
      h('div', { class: 'fscard__meta' }, h('span', { class: 'fscard__dot', 'aria-hidden': 'true' }), h('span', { class: 'fscard__who' }, x.meta)),
      h('div', { class: 'fscard__text' }, x.text))),
    h('span', { class: 'fscard__stem', 'aria-hidden': 'true' }));
  const placeCards = () => { if (document.fullscreenElement === el) placeIn(cards); };
  // Kartītes virs to marķieriem (pilnekrānā — cards; ārpus — hoverBox): pie malām pieķeras, pārklājoties — viena virs otras
  const placeIn = (box) => {
    if (!box.children.length) return;
    const er = el.getBoundingClientRect();
    const sr = scrub.getBoundingClientRect();
    if (!er.width || !sr.width) return;
    const M = 16; // atstarpe no ekrāna malas
    const ARROW = 6;
    const placed = [];
    for (const c of box.children) {
      const mk = markerBox.querySelector(`[data-ids~="${CSS.escape(c.dataset.cid)}"]`);
      // marķiera (vai tā skaitļa, 0.9.2) augša no apakšas — bulta un līnija beidzas tur
      const cnt = mk && mk.querySelector('.ui-scrub__count');
      const anchor = er.bottom - (cnt ? cnt.getBoundingClientRect().top - 1 : sr.top + 1);
      const base = anchor + ARROW + 10; // kartītes apakša virs marķiera
      let x;
      if (mk) { const r = mk.getBoundingClientRect(); x = (mk.classList.contains('is-range') ? r.left : r.left + r.width / 2) - er.left; }
      else x = sr.left - er.left + Math.min(1, Number(c.dataset.t) / dur()) * sr.width;
      const w = c.offsetWidth;
      const hh = c.offsetHeight;
      const left = Math.round(Math.max(M, Math.min(er.width - M - w, x - w / 2)));
      let bottom = base;
      for (const p of placed) if (left < p.r + 8 && left + w > p.l - 8 && bottom < p.b + p.h + 8) bottom = p.b + p.h + 8;
      c.style.left = `${left}px`;
      c.style.bottom = `${Math.round(bottom)}px`;
      c.style.setProperty('--ax', `${Math.round(Math.max(10, Math.min(w - 10, x - left)))}px`);
      c.style.setProperty('--stem', `${Math.max(0, Math.round(bottom - anchor - ARROW))}px`);
      c.classList.toggle('is-raised', bottom > base);
      c.style.zIndex = String(1000 - Math.round(bottom)); // zemākā virspusē — augstākās kartītes līnija iet aiz tās
      placed.push({ l: left, r: left + w, b: bottom, h: hh });
    }
  };
  // 0.9.2: ārpus pilnekrāna, pavelkot peli virs marķiera — tā pati kartīte (visi šī kadra komentāri)
  let hoverMk = null;
  function showHover(mk, o) {
    if (document.fullscreenElement === el || !o.items || !o.items.length) return;
    if (hoverMk && hoverMk !== mk) hoverMk.classList.remove('is-hover');
    hoverMk = mk;
    mk.classList.add('is-hover');
    hoverBox.replaceChildren(card({ t: o.t, items: o.items }));
    hoverBox.hidden = false;
    placeIn(hoverBox);
  }
  function hideHover() {
    if (hoverMk) hoverMk.classList.remove('is-hover');
    hoverMk = null;
    hoverBox.hidden = true;
    hoverBox.replaceChildren();
  }
  const updateSubs = () => {
    if (!fsComment || document.fullscreenElement !== el) {
      if (subsKey) { cards.replaceChildren(); subsKey = ''; lit(new Set()); }
      return;
    }
    const list = (fsComment.subtitles(video.currentTime, { paused: video.paused }) || []).slice().sort((a, b) => a.t - b.t);
    const k = list.map((x) => `${x.id}:${x.state}:${x.text}`).join('|');
    if (k === subsKey) return;
    subsKey = k;
    const groups = [];
    for (const x of list) {
      const g = groups.find((gg) => Math.abs(gg.t - x.t) < 0.5 / fps);
      if (g) g.items.push(x); else groups.push({ t: x.t, items: [x] });
    }
    const shown = groups.slice(0, 3);
    cards.replaceChildren(...shown.map(card));
    lit(new Set(shown.flatMap((g) => g.items.map((x) => x.id))));
    placeCards();
  };
  const update = () => {
    const p = Math.min(1, video.currentTime / dur());
    done.style.width = `${p * 100}%`;
    head.style.left = `${p * 100}%`;
    tc.textContent = fmtTC(video.currentTime, fps);
    scrub.setAttribute('aria-valuetext', tc.textContent);
    updateSubs();
  };
  let raf = 0;
  const loop = () => { update(); if (!video.paused) raf = requestAnimationFrame(loop); };
  signal.addEventListener('abort', () => cancelAnimationFrame(raf)); // video pārņēma jaunais atskaņotājs
  on('play', () => { playIcon.replaceChildren(icon('pause')); playBtn.setAttribute('aria-label', 'Pauze'); loop(); });
  on('pause', () => { playIcon.replaceChildren(icon('play')); playBtn.setAttribute('aria-label', 'Atskaņot'); cancelAnimationFrame(raf); update(); });
  on('seeked', update);
  on('loadedmetadata', () => {
    total.textContent = `/ ${fmtTC(video.duration, fps)}`;
    // 0.9.1: faila ilgums vēl nebija zināms (skenēšana fonā) — marķieri bija izvietoti pēc 1 s; tagad pēc video ilguma
    if (!duration) { markerBox.replaceChildren(...markerEls(markerList)); placeCards(); }
    update();
  });
  on('error', () => { err.hidden = false; });

  const toggle = () => (video.paused ? video.play().catch(() => {}) : video.pause());
  const step = (frames) => { video.pause(); video.currentTime = Math.max(0, Math.min(dur(), video.currentTime + frames / fps)); };
  const seekPct = (p) => { video.currentTime = Math.max(0, Math.min(1, p)) * dur(); update(); };
  // Pilnekrānā — viss atskaņotājs (video + josla ar taimlainu), ne tikai video laukums
  // K8 (0.9.9): iPhone pārlūki (visi — Safari dzinējs) pilnekrānu ļauj tikai pašam <video>, nevis mūsu atskaņotājam →
  // telefona paša atskaņotājs (bez mūsu komentāru lauka). Ja video metadati vēl nav ielādēti, tas izmet kļūdu → mēģina pēc tiem.
  const nativeFullscreen = () => {
    try { video.webkitEnterFullscreen(); } catch {
      video.addEventListener('loadedmetadata', () => { try { video.webkitEnterFullscreen(); } catch { /* pārlūks neļauj — paliek lapā */ } }, { once: true, signal });
      video.play().catch(() => {});
    }
  };
  const fullscreen = () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    if (typeof el.requestFullscreen === 'function') return el.requestFullscreen().catch(() => {});
    if (typeof video.webkitEnterFullscreen === 'function') return nativeFullscreen();
    return undefined;
  };

  let dragging = false;
  const fromEvent = (e) => { const r = scrub.getBoundingClientRect(); seekPct((e.clientX - r.left) / r.width); };
  scrub.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; dragging = true; scrub.setPointerCapture(e.pointerId); fromEvent(e); });
  // Labais klikšķis (vai ctrl+klikšķis) uz taimlaina: aptur, pāriet uz vietu un atver komentāra lauku ar šo taimkodu
  scrub.addEventListener('contextmenu', (e) => {
    if (!onTimelineComment && !fsComment) return;
    e.preventDefault();
    video.pause();
    const r = scrub.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur(); // aprēķināts, nevis nolasīts (video vēl var meklēt)
    video.currentTime = t;
    update();
    if (document.fullscreenElement === el && focusFsComment) focusFsComment();
    else if (onTimelineComment) onTimelineComment(api, t);
  });
  scrub.addEventListener('pointermove', (e) => { if (dragging) fromEvent(e); });
  scrub.addEventListener('pointerup', () => { dragging = false; });
  scrub.addEventListener('pointercancel', () => { dragging = false; });
  scrub.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(e.shiftKey ? -fps : -1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); step(e.shiftKey ? fps : 1); }
  });
  playBtn.addEventListener('click', toggle);

  const screen = h('div', { class: 'player__screen', style: { aspectRatio: ar } }, video, err);
  screen.addEventListener('click', toggle);
  screen.addEventListener('dblclick', fullscreen);

  // Komentāra lauks pilnekrānā (0.8): vienmēr redzams zem taimlaina; klikšķis — aptur; Enter — pievienot kadrā, ko rāda
  // atskaņotājs tajā brīdī (taimkods netiek fiksēts iepriekš); ← → (tukšā laukā) vai ⌥← / ⌥→ — kadrs; Esc — atcelt.
  // 0.9: ⇧Enter — jauna rinda (lauks aug). 0.9.2: poga "Pievienot"; teksts paliek, līdz serveris apstiprinājis ("Sūta…");
  // kļūda — sarkana, pie paša lauka, ar "Mēģināt vēlreiz" (tajā pašā kadrā).
  const fsMsg = h('span', { class: 'ui-muted small player__fsmsg', 'aria-live': 'polite' }, '');
  const fsErr = h('div', { class: 'player__fserr', role: 'alert', hidden: true });
  let fsSending = false;
  let fsT = null;
  let fsAddBtn = null;
  const fsSend = async (tFixed = null) => {
    const text = fsInput.value.trim();
    if (!text || fsSending) return;
    const tIn = tFixed != null ? tFixed : video.currentTime;
    fsSending = true;
    fsT = tIn;
    fsInput.readOnly = true;
    fsAddBtn.disabled = true;
    fsErr.hidden = true;
    fsMsg.textContent = 'Sūta…';
    wake();
    try {
      await fsComment.submit(text, tIn, null);
      fsInput.value = '';
      autoGrow(fsInput, 120);
      fsMsg.textContent = 'Pievienots';
      setTimeout(() => { if (fsMsg.textContent === 'Pievienots') fsMsg.textContent = ''; }, 1500);
      refreshMarkers();
      fsInput.blur();
    } catch (e) {
      fsMsg.textContent = '';
      fsErr.replaceChildren(
        h('span', null, `Nav nosūtīts: ${e.message}. Teksts saglabāts laukā.`),
        h('button', { class: 'ui-btn ui-btn--sm player__fsretry', type: 'button', onClick: () => fsSend(fsT) }, 'Mēģināt vēlreiz'));
      fsErr.hidden = false;
      wake();
    } finally {
      fsSending = false;
      fsInput.readOnly = false;
      fsAddBtn.disabled = false;
    }
  };
  const fsInput = fsComment ? h('textarea', {
    class: 'ui-input cmt-ta player__fsinput', rows: 1, placeholder: `Komentārs šajā kadrā… · ${ENTER_HINT}`, 'aria-label': 'Komentārs šajā kadrā',
    onFocus: () => { video.pause(); wake(); },
    onBlur: () => { wake(); },
    onInput: () => autoGrow(fsInput, 120),
    onKeydown: (e) => {
      e.stopPropagation();
      if (isSubmitKey(e)) { e.preventDefault(); fsSend(); }
      else if (e.key === 'Escape') { if (fsSending) return; fsInput.value = ''; fsErr.hidden = true; autoGrow(fsInput, 120); fsInput.blur(); }
      else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.metaKey && !e.ctrlKey && (e.altKey || !fsInput.value)) {
        e.preventDefault();
        const n = e.shiftKey ? fps : 1;
        step(e.key === 'ArrowLeft' ? -n : n);
      }
    },
  }) : null;
  if (fsComment) fsAddBtn = h('button', { class: 'ui-btn ui-btn--sm player__fsadd', type: 'button', title: 'Pievienot komentāru šajā kadrā (Enter)', onClick: () => fsSend() }, icon('comment'), 'Pievienot');
  const fsBar = fsComment ? h('div', { class: 'player__fscmt' }, h('span', { class: 'player__fsicon' }, icon('comment')), fsInput, fsAddBtn, fsMsg, fsErr) : null;
  // marķieri no jauna (pēc pievienošanas / klienta lapas pārlādes) + kartītes
  const refreshMarkers = () => {
    if (!fsComment || !fsComment.markers) return;
    markerList = fsComment.markers();
    markerBox.replaceChildren(...markerEls(markerList));
    lit(litIds);
    subsKey = '';
    updateSubs();
    placeCards();
  };

  // Josla pilnekrānā pazūd pēc ~2 s bez peles kustības, parādās pakustinot peli (bet ne, kamēr raksta komentāru)
  let idleTimer = 0;
  const wake = () => {
    if (!api.el) return;
    api.el.classList.remove('is-idle');
    clearTimeout(idleTimer);
    if (document.fullscreenElement === api.el) idleTimer = setTimeout(() => { if (!video.paused && document.activeElement !== fsInput && !fsSending && fsErr.hidden) api.el.classList.add('is-idle'); }, 2000);
  };
  on('play', wake);
  on('pause', wake);

  const seekTo = (sec) => { video.currentTime = Math.max(0, Math.min(dur(), sec)); update(); };
  const focusFsComment = fsInput ? () => { wake(); fsInput.focus(); } : null;
  const canFullscreen = typeof HTMLElement.prototype.requestFullscreen === 'function' || typeof video.webkitEnterFullscreen === 'function';
  let transport = null;
  const api = { el: null, toggle, fullscreen, step, fps, wake, seekTo, time: () => video.currentTime, pause: () => video.pause(), video, onCommentKey, focusFsComment, refreshMarkers };
  const el = h('div', {
    class: 'player', tabindex: '-1',
    onPointermove: wake,
    onFullscreenchange: () => { wake(); if (!document.fullscreenElement) el.classList.remove('is-idle'); updateSubs(); },
    onPointerenter: () => { lastPlayer = api; },
    onFocusin: () => { lastPlayer = api; },
    onKeydown: (e) => {
      if (isTyping()) return;
      if (e.key === ' ') { e.preventDefault(); toggle(); }
      if ((e.key === 'c' || e.key === 'C') && !e.metaKey && !e.ctrlKey) {
        if (document.fullscreenElement === el && focusFsComment) { e.preventDefault(); focusFsComment(); } else if (onCommentKey) { e.preventDefault(); video.pause(); onCommentKey(api); }
      }
      if (e.key === 'ArrowLeft' && e.target !== scrub) { e.preventDefault(); step(e.shiftKey ? -fps : -1); }
      if (e.key === 'ArrowRight' && e.target !== scrub) { e.preventDefault(); step(e.shiftKey ? fps : 1); }
    },
  },
  screen,
  cards,
  hoverBox,
  (transport = h('div', { class: 'ui-transport player__transport' },
    scrub,
    fsBar,
    h('div', { class: 'ui-transport__bar' },
      h('button', { class: 'ui-btn ui-btn--icon ui-btn--ghost', type: 'button', 'aria-label': 'Iepriekšējais kadrs', title: 'Iepriekšējais kadrs (←)', onClick: () => step(-1) }, icon('stepBack')),
      playBtn,
      h('button', { class: 'ui-btn ui-btn--icon ui-btn--ghost', type: 'button', 'aria-label': 'Nākamais kadrs', title: 'Nākamais kadrs (→)', onClick: () => step(1) }, icon('stepFwd')),
      h('span', { class: 'ui-transport__time' }, tc, total),
      h('span', { style: { flex: 1 } }),
      canFullscreen && h('button', { class: 'ui-btn ui-btn--icon ui-btn--ghost player__enter', type: 'button', 'aria-label': 'Pilnekrāns (F)', title: 'Pilnekrāns (F)', onClick: fullscreen }, icon('fullscreen')),
      h('button', { class: 'ui-btn ui-btn--sm player__exit', type: 'button', title: 'Iziet no pilnekrāna (Esc)', onClick: () => document.exitFullscreen().catch(() => {}) }, icon('x'), 'Iziet')))),
  below ? h('div', { class: 'player__below' }, below) : null,
  thumbs.length ? h('div', { class: 'thumbs3', style: { gridTemplateColumns: `repeat(3, minmax(0, ${thumbCol(ar)}px))` } }, thumbs.map((t, i) => h('button', {
    class: 'thumbs3__btn', type: 'button', style: { aspectRatio: ar }, 'aria-label': `Pāriet uz ${[10, 50, 90][i]} %`,
    onClick: () => { seekPct([0.1, 0.5, 0.9][i]); },
  }, t ? h('img', { src: t, alt: '' }) : h('span', { class: 'ui-muted small' }, '…')))) : null);
  api.el = el;
  el.player = api;
  // 0.9.1: kartītes pārvieto līdzi, ja mainās izmērs (ieejot pilnekrānā, mainot loga izmēru)
  if (fsComment && typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => placeCards());
    ro.observe(el);
    ro.observe(transport); // 0.9.2: josla paaugstinās (kļūdas rinda, vairāku rindu komentārs) — kartītes līdzi
    signal.addEventListener('abort', () => ro.disconnect());
  }
  // 0.9.2: tas pats video no iepriekšējās pārzīmēšanas — josla, laiks un poga atbilst tā stāvoklim
  if (reused) {
    if (video.readyState >= 1 && video.duration) total.textContent = `/ ${fmtTC(video.duration, fps)}`;
    if (video.error) err.hidden = false;
    if (!video.paused) { playIcon.replaceChildren(icon('pause')); playBtn.setAttribute('aria-label', 'Pauze'); loop(); } else update();
  }
  return el;
}

/** Kadru kolonnas platums, lai sīktēls nav augstāks par ~110 px (16:9 stage nav milzīgs, plats build — pilnā platumā). */
function thumbCol(ar) {
  const [w, hh] = String(ar).split('/').map((x) => parseFloat(x));
  const r = w && hh ? w / hh : 16 / 9;
  return Math.max(160, Math.round(110 * r));
}

/** Kompakts audio atskaņotājs: play + josla + laiks. */
export function audioPlayer(file) {
  const audio = h('audio', { src: file.url, preload: 'none' });
  const duration = (file.meta && file.meta.duration) || 0;
  const done = h('div', { class: 'ui-scrub__done', style: { width: '0%' } });
  const head = h('div', { class: 'ui-scrub__head', style: { left: '0%' } });
  const scrub = h('div', { class: 'ui-scrub', style: { flex: 1 }, role: 'slider', tabindex: '0', 'aria-label': 'Audio pozīcija' }, h('div', { class: 'ui-scrub__track' }), done, head);
  const time = h('span', { class: 'ui-tc ui-muted', style: { minWidth: '92px', textAlign: 'right' } }, `0:00 / ${fmtDur(duration)}`);
  const ic = h('span', null, icon('play'));
  const b = h('button', { class: 'ui-btn ui-btn--icon ui-btn--sm', type: 'button', 'aria-label': 'Atskaņot audio', onClick: () => (audio.paused ? audio.play().catch(() => {}) : audio.pause()) }, ic);
  const dur = () => audio.duration || duration || 1;
  const update = () => {
    const p = Math.min(1, audio.currentTime / dur());
    done.style.width = `${p * 100}%`;
    head.style.left = `${p * 100}%`;
    time.textContent = `${fmtDur(audio.currentTime)} / ${fmtDur(dur())}`;
  };
  audio.addEventListener('timeupdate', update);
  audio.addEventListener('play', () => {
    document.querySelectorAll('audio').forEach((a) => { if (a !== audio) a.pause(); });
    ic.replaceChildren(icon('pause'));
  });
  audio.addEventListener('pause', () => ic.replaceChildren(icon('play')));
  let dragging = false;
  const seek = (e) => { const r = scrub.getBoundingClientRect(); audio.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur(); update(); };
  scrub.addEventListener('pointerdown', (e) => { dragging = true; scrub.setPointerCapture(e.pointerId); seek(e); });
  scrub.addEventListener('pointermove', (e) => { if (dragging) seek(e); });
  scrub.addEventListener('pointerup', () => { dragging = false; });
  return h('div', { class: 'audio-player' }, b, scrub, time, audio);
}
