// Mazs DOM palīgs: h('div', {class, style, onClick}, ...bērni). Bez ietvara — mazāk kustīgo daļu.

export function h(tag, attrs, ...children) {
  const el = tag === 'svg' || tag === 'path' || tag === 'rect' || tag === 'circle' || tag === 'line' || tag === 'polyline'
    ? document.createElementNS('http://www.w3.org/2000/svg', tag)
    : document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'class') el.setAttribute('class', v);
      else if (k === 'value' && 'value' in el && tag !== 'option') el.value = v;
      else if (k === 'checked' || k === 'selected' || k === 'disabled' || k === 'open') el[k] = !!v;
      else if (k === 'ref' && typeof v === 'function') v(el);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c == null || c === false || c === true) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

const PATHS = {
  chevronRight: 'm6 4 4 4-4 4',
  chevronDown: 'm4 6 4 4 4-4',
  chevronLeft: 'M10 4 6 8l4 4',
  play: 'M5 3.5v9l7-4.5z',
  pause: 'M5.5 3.5v9M10.5 3.5v9',
  star: 'M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z',
  copy: 'M5.5 5.5h7v7h-7zM3.5 10.5v-7h7',
  folder: 'M2 4.5A1.5 1.5 0 0 1 3.5 3h3l1.5 1.5h4.5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z',
  fullscreen: 'M3 6V3h3M10 3h3v3M13 10v3h-3M6 13H3v-3',
  x: 'M4 4l8 8M12 4l-8 8',
  plus: 'M8 3v10M3 8h10',
  arrowRight: 'M3 8h10M9 4l4 4-4 4',
  refresh: 'M13 8a5 5 0 1 1-1.6-3.7M13 2.5V5h-2.5',
  external: 'M9.5 2.5h4v4M13.5 2.5 8 8M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3',
  alert: 'M8 2.2 1.6 13.5h12.8zM8 6.5v3.2M8 11.6v.1',
  calendar: 'M3 4h10v9H3zM3 7h10M5.5 2.5v3M10.5 2.5v3',
  upload: 'M8 11V3M4.5 6.5 8 3l3.5 3.5M3 13h10',
  search: 'M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM14 14l-3.5-3.5',
  trash: 'M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5',
  check: 'M3 8.5 6.5 12 13 4.5',
  eyeOff: 'M2 8s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4zM3 3l10 10',
  eye: 'M2 8s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4zM8 6.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z',
  image: 'M2.5 3.5h11v9h-11zM2.5 10.5l3-3 3 3 2-2 2.5 2.5M10.5 6.2v.1',
  arrowUp: 'M8 13V3M4 7l4-4 4 4',
  arrowDown: 'M8 3v10M4 9l4 4 4-4',
  swap: 'M3 5.5h9.5M10 3l2.5 2.5L10 8M13 10.5H3.5M6 8l-2.5 2.5L6 13',
  link: 'M6.5 9.5l3-3M7 4.5l1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1M9 11.5l-1 1A2.5 2.5 0 0 1 4.5 9l1-1',
  stepBack: 'M4.5 4v8M12 4 7 8l5 4z',
  stepFwd: 'M11.5 4v8M4 4l5 4-5 4z',
  comment: 'M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z',
  reply: 'M6.5 4 3 7.5 6.5 11M3 7.5h6a4 4 0 0 1 4 4v1',
  send: 'M2.5 8h9M8 4.5 11.5 8 8 11.5',
  lock: 'M4.5 7.5h7v5.5h-7zM6 7.5V5.5a2 2 0 0 1 4 0v2',
  gear: 'M8 5.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8zM8 1.5v1.8M8 12.7v1.8M1.5 8h1.8M12.7 8h1.8M3.4 3.4l1.3 1.3M11.3 11.3l1.3 1.3M3.4 12.6l1.3-1.3M11.3 4.7l1.3-1.3',
  grid: 'M2.5 2.5h4.5v4.5H2.5zM9 2.5h4.5v4.5H9zM2.5 9h4.5v4.5H2.5zM9 9h4.5v4.5H9z',
};

export function icon(name, extra = {}) {
  const fill = name === 'play' || (name === 'star' && extra.filled);
  const svg = h('svg', { class: 'ui-icon', viewBox: '0 0 16 16', 'aria-hidden': 'true', style: extra.style });
  svg.appendChild(h('path', { d: PATHS[name] || '', fill: fill ? 'currentColor' : 'none' }));
  return svg;
}

export function badge(text, tone) {
  return h('span', { class: `ui-badge${tone ? ' ui-badge--' + tone : ''}` }, text);
}

export function btn(label, onClick, { kind = '', size = '', iconName = null, title = null, aria = null, disabled = false, id = null } = {}) {
  const cls = ['ui-btn', kind && `ui-btn--${kind}`, size && `ui-btn--${size}`, !label && 'ui-btn--icon'].filter(Boolean).join(' ');
  return h('button', { id, class: cls, onClick, title, 'aria-label': aria || (!label ? title : null), disabled, type: 'button' },
    iconName ? icon(iconName) : null, label || null);
}

/** Mapes poga — visur vienāda: ikona ar rāmīti. */
export function folderBtn(onClick, title = 'Atvērt mapi Finder') {
  return h('button', { class: 'ui-btn ui-btn--icon ui-btn--sm folder-btn', type: 'button', title, 'aria-label': title, onClick: (e) => { e.stopPropagation(); onClick(e); } }, icon('folder'));
}

export function field(label, control, help) {
  return h('div', { class: 'ui-field' }, h('label', null, label), control, help ? h('span', { class: 'ui-help' }, help) : null);
}

// ---------- formāti ----------
export function fmtDur(sec) {
  if (sec == null || !isFinite(sec)) return '—';
  const s = Math.round(sec);
  const hh = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return hh ? `${hh}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

export function parseDur(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  let m = t.match(/^(\d{1,2}):(\d{2}):(\d{2})$/);
  if (m) return +m[1] * 3600 + +m[2] * 60 + +m[3];
  m = t.match(/^(\d{1,3})[:.,'](\d{1,2})$/);
  if (m) return +m[1] * 60 + +m[2];
  m = t.match(/^(\d+)\s*s?$/);
  if (m) return +m[1];
  return undefined; // nederīgs
}

export function fmtTC(sec, fps = 25) {
  if (sec == null || !isFinite(sec)) return '00:00:00:00';
  const f = Math.max(0, Math.round(sec * fps));
  const ff = f % Math.round(fps);
  const total = Math.floor(f / Math.round(fps));
  const p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(total / 3600))}:${p(Math.floor((total % 3600) / 60))}:${p(total % 60)}:${p(ff)}`;
}

export function fmtSize(bytes) {
  if (bytes == null) return '';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let b = bytes;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return `${b < 10 && i ? b.toFixed(1) : Math.round(b)} ${u[i]}`;
}

export function fmtDate(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.`;
}

export function fmtDateTime(ms) {
  const d = new Date(ms);
  return `${fmtDate(ms)}${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function fmtDay(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return d ? `${d}.${m}.${y}` : iso;
}

export function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  d.cancel = () => clearTimeout(t);
  return d;
}

// ---------- komentāru lauki (0.9, -8 lēmums 2026-12-03) ----------
/** Enter — pievienot, ⇧Enter — jauna rinda (kā Slack, Frame.io, WhatsApp); ⌘Enter arī pievieno.
 *  Kamēr notiek burtu salikšana ar ievades metodi (isComposing / 229, piem. garumzīmes dažām tastatūrām), Enter neiesniedz. */
export const isSubmitKey = (e) => e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229;
/** Telefonā un planšetē (bez peles) taustiņu padomi laukos nav vajadzīgi. */
export const TOUCH = typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches;
export const ENTER_HINT = 'Enter — pievienot, ⇧Enter — jauna rinda';
/** Teksta lauks aug līdz max px (jaunas rindas ar ⇧Enter), tad ritina. */
export function autoGrow(el, max = 160) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight + 2, max)}px`;
}

/** Versijas birka: v04, v14 (kā failu nosaukumos). */
export const ver = (n) => `v${String(n).padStart(2, '0')}`;
