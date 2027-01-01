// Numura saturs — vienāds izvērstajā rindā un atsevišķā numura lapā.
import { ver, h, icon, badge, btn, field, folderBtn, fmtDur, fmtDate, fmtSize, debounce } from '../dom.js';
import { state, requestRender, call, saveSoon, flushSave, render, rescan, navigate, toast, dropReport, isClient, isWeb, clientStatus } from '../app.js';
import { videoPlayer, audioPlayer } from '../player.js';
import { openLightbox } from '../lightbox.js';
import { durationCheck, diffLabel, mismatchText, rerenderText } from '../health.js';
import { isMulti, screenList, roleKey, roleKeys, roleLabel, baseRole, serverSize, fileBase, screenSet, setText } from '../screens.js';
import { linkButton } from '../links.js';
import { commentsList, commentInput, startComment, markersFor, addComment, subtitlesAt, markSeen, approvalBar } from '../comments.js';
import { aeCommentsButton, aeRunButton } from '../ae.js';
import { refsGallery, refsCollapsed, clientRefsGallery, clientRefsCollapsed, visibleIdeas } from '../refs.js';

// Sarkanais = priekšnesuma video vēl vispār nav (autora lēmums 2026-12-01)
// "Nav AE" (0.6.1) — jaunam numuram AE kompozīciju vēl nav; pēc "Izveidot AE comps" rīks pats pārliek uz "Nav sākts".
export const STATUS = {
  noae: { label: 'Nav AE', tone: 'neutral' },
  red: { label: 'Nav sākts', tone: 'danger' },
  orange: { label: 'Procesā', tone: 'warning' },
  green: { label: 'Gatavs', tone: 'success' },
};

/** Numurs rīkā = vieta setlistā: 1, 2, 3… */
export function cueNumbers() {
  const d = state.data;
  const order = d.setlists.find((s) => s.id === d.activeSetlist).order.filter((id) => d.cues[id]);
  const map = {};
  order.forEach((id, i) => { map[id] = String(i + 1); });
  return { order, map };
}

export function outputAR() {
  const o = state.data.tech.output;
  return o.width && o.height ? `${o.width} / ${o.height}` : '16 / 9';
}

function fileAR(f, fallback) {
  return f && f.meta && f.meta.width ? `${f.meta.width} / ${f.meta.height}` : fallback;
}

const showInFinder = (f) => call('shell:show', f.abs);

// ---------- kopīgas darbības ----------
/** Ievilkti faili uz numura: bildes → references/, audio → audio/, video → prerender/ (uz references galerijas — video arī → references/). */
export async function dropFiles(id, paths, opts = {}) {
  paths = paths.filter(Boolean);
  if (!paths.length || !state.root) return;
  try {
    await flushSave();
    dropReport(await call('cue:drop', state.root, state.data, id, paths, opts));
    rescan();
  } catch (err) { toast(err.message, 'danger'); }
}

export function dropTarget(el, id, opts = {}) {
  el.addEventListener('dragover', (e) => {
    if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
    e.preventDefault();
    el.classList.add('is-filedrop');
  });
  el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('is-filedrop'); });
  el.addEventListener('drop', (e) => {
    if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    el.classList.remove('is-filedrop');
    dropFiles(id, [...e.dataTransfer.files].map((f) => window.cuerator.pathForFile(f)), opts);
  });
  return el;
}

/** Paslēpt failu tikai rīkā (diskā paliek). */
export function hideFile(cueId, rel) {
  const list = cueId ? state.data.cues[cueId].ignoredFiles : state.data.settings.ignoredFiles;
  if (!list.includes(rel)) list.push(rel);
  saveSoon();
  toast('Noņemts no rīka (fails diskā paliek). Atjaunot var sadaļā "Noņemti no rīka".');
  rescan();
}

export function unhideFile(cueId, rel) {
  const list = cueId ? state.data.cues[cueId].ignoredFiles : state.data.settings.ignoredFiles;
  const i = list.indexOf(rel);
  if (i >= 0) list.splice(i, 1);
  saveSoon();
  rescan();
}

/** Uz macOS miskasti — tikai ar apstiprinājumu (dialogs galvenajā procesā). */
async function trashFiles(rels, opts) {
  try {
    await flushSave();
    const r = await call('files:trash', state.root, rels, opts);
    if (r.canceled) return [];
    for (const c of Object.values(state.data.cues)) {
      for (const [role, rel] of Object.entries(c.final || {})) if (r.trashed.includes(rel)) delete c.final[role];
    }
    if (r.trashed.length) { saveSoon(); toast(`Uz miskasti: ${r.trashed.length} faili`); }
    if (r.errors && r.errors.length) toast(`Neizdevās: ${r.errors.map((e) => e.rel.split('/').pop()).join(', ')}`, 'danger');
    rescan();
    return r.trashed;
  } catch (err) { toast(err.message, 'danger'); return []; }
}

// ---------- izvēlnes uz vietas (K6, 0.9.9) ----------
// Statusa un versiju izvēlne atveras un aizveras, pārzīmējot tikai sevi, nevis visu lapu. Atvērta ir viena vienlaikus.
// Atslēga state.ui.menuOpen paliek arī pēc pilnas pārzīmēšanas (piem. fonā pabeigta skenēšana izvēlni neaizver).
let openMenu = null; // { key, update }
function menu(key, draw) {
  let el;
  const update = () => { const next = draw(state.ui.menuOpen === key, toggle); el.replaceWith(next); el = next; };
  const toggle = (e) => {
    e.stopPropagation();
    const was = state.ui.menuOpen === key;
    closeMenus();
    if (was) return;
    state.ui.menuOpen = key;
    openMenu = { key, update };
    update();
  };
  el = draw(state.ui.menuOpen === key, toggle);
  if (state.ui.menuOpen === key) openMenu = { key, update };
  return el;
}
export function closeMenus() {
  const m = openMenu;
  openMenu = null;
  state.ui.menuOpen = null;
  if (m) m.update();
}

// ---------- statuss ----------
export function statusMenu(id) {
  return menu(`status:${id}`, (open, toggle) => drawStatus(id, open, toggle));
}

function drawStatus(id, open, toggle) {
  const c = state.data.cues[id];
  const st = STATUS[c.status] || STATUS.red;
  return h('div', { style: { position: 'relative' } },
    h('button', { class: 'ui-btn', type: 'button', 'aria-haspopup': 'listbox', 'aria-expanded': String(open), onClick: toggle },
      h('span', { class: `ui-badge ui-badge--${st.tone}`, style: { border: 0, padding: 0 } }, st.label), icon('chevronDown')),
    open ? h('div', { class: 'popover', role: 'listbox', 'aria-label': 'Statuss', style: { top: '36px', left: 0, minWidth: '180px' } },
      Object.entries(STATUS).map(([k, s]) => h('button', {
        class: 'popover__opt', role: 'option', type: 'button', 'aria-selected': String(c.status === k),
        onClick: (e) => { e.stopPropagation(); closeMenus(); c.status = k; saveSoon(); render(); },
      }, h('span', { class: `ui-badge ui-badge--${s.tone}`, style: { border: 0, padding: 0 } }, s.label), c.status === k ? icon('check') : null))) : null);
}

// ---------- versijas ar zvaigznīti ----------
const same = (a, b) => !!a && !!b && a.rel === b.rel;

function viewKey(id, role) { return `${id}:${role}`; }

function shownFile(id, role) {
  const s = state.scan.cues[id];
  const list = s.roles[role] || [];
  const rel = (state.ui.viewVer || {})[viewKey(id, role)];
  return list.find((f) => f.rel === rel) || s.active[role] || null;
}

function verLabel(f, list) {
  return f.versionExplicit || list.length > 1 ? `${ver(f.version)}` : ver(1);
}

/** onPick — pārzīmē tikai šo video vai server rindu. */
function versionMenu(id, role, onPick) {
  return menu(`ver:${viewKey(id, role)}`, (open, toggle) => drawVersions(id, role, onPick, open, toggle));
}

function drawVersions(id, role, onPick, open, toggle) {
  const c = state.data.cues[id];
  const s = state.scan.cues[id];
  const list = s.roles[role] || [];
  const shown = shownFile(id, role);
  const k = viewKey(id, role);
  const setFinal = (f) => {
    c.final = c.final || {};
    const key = f.origRel || f.rel; // nodotiem — sākotnējais ceļš (nemainās, ja fails pārvietots)
    if (c.final[role] === key || c.final[role] === f.rel) delete c.final[role];
    else c.final[role] = key;
    saveSoon();
    rescan();
  };
  return h('div', { style: { position: 'relative' } },
    h('button', { class: 'ui-btn ui-btn--sm', type: 'button', 'aria-haspopup': 'listbox', 'aria-expanded': String(open), onClick: toggle },
      shown && shown.final ? icon('star', { filled: true, style: { color: 'var(--accent)' } }) : null,
      shown ? verLabel(shown, list) : '—',
      list.length > 1 ? h('span', { class: 'ui-muted' }, `no ${list.length}`) : null,
      shown && !same(shown, s.active[role]) ? h('span', { class: 'ui-muted' }, '(skatās)') : null,
      icon('chevronDown')),
    open ? h('div', { class: 'popover', role: 'listbox', 'aria-label': `${roleLabel(role)} versijas`, style: { top: '30px', right: 0, width: '480px', maxHeight: '420px', overflowY: 'auto' } },
      list.map((f) => h('div', { class: `ver-row ${same(f, shown) ? 'is-on' : ''}`, role: 'option', 'aria-selected': String(same(f, shown)) },
        h('button', { class: 'ui-btn ui-btn--icon ui-btn--sm ui-btn--ghost', type: 'button', 'aria-pressed': String(!!f.final), 'aria-label': `Apstiprinātā versija: ${verLabel(f, list)}`, title: f.final ? 'Noņemt zvaigznīti' : 'Atzīmēt kā apstiprināto (gala) versiju', onClick: (e) => { e.stopPropagation(); setFinal(f); } },
          icon('star', { filled: f.final, style: { color: f.final ? 'var(--accent)' : 'var(--ink-muted)' } })),
        h('button', { class: 'ver-row__pick', type: 'button', title: f.rel, onClick: (e) => { e.stopPropagation(); closeMenus(); state.ui.viewVer = { ...(state.ui.viewVer || {}), [k]: f.rel }; onPick(); } },
          h('span', { class: 'ui-tc' }, verLabel(f, list)),
          h('span', { class: 'ui-tc ui-muted' }, fmtDate(f.mtime)),
          h('span', { class: 'ui-muted small ellipsis' }, [f.alpha ? 'alpha' : null, f.delivered ? `nodots · ${f.delivered}` : null, f.variant ? `← variants ${f.variant}` : null, f.fromTests ? 'mapē TESTI' : null, same(f, s.active[role]) ? 'aktīvā' : null, fmtSize(f.size)].filter(Boolean).join(' · '))),
        h('button', { class: 'ui-btn ui-btn--icon ui-btn--sm ui-btn--ghost', type: 'button', title: 'Dzēst (uz miskasti, ar apstiprinājumu)', 'aria-label': `Dzēst ${f.name}`,
          onClick: (e) => { e.stopPropagation(); closeMenus(); trashFiles([f.rel], { title: `Dzēst ${f.name}?`, detail: [f.final ? 'Šī ir apstiprinātā versija (zvaigznīte).' : '', f.delivered ? `Šis fails ir nodots operatoram (mapē ${f.delivered}).` : ''].filter(Boolean).join(' ') }); } },
        icon('trash')))),
      h('p', { class: 'ui-muted', style: { margin: 0, padding: 'var(--space-2)', borderTop: '1px solid var(--line)', fontSize: '12px', lineHeight: '16px' } },
        'Katra versija ir tests, līdz to apstiprini ar zvaigznīti (var būt arī vecāka). Bez zvaigznītes aktīvā ir jaunākā. Klikšķis uz versijas — skatīt to. Miskaste — dzēst (ar apstiprinājumu).')) : null);
}

// ---------- satura daļas ----------
function durationsRow(id) {
  const fps = state.data.tech.fps || 25;
  const check = durationCheck(state.scan.cues[id], fps);
  if (!check.items.length) return null;
  return h('section', { class: 'box stack-2', 'aria-label': 'Ilgumi' },
    h('div', { class: 'row-gap', style: { gap: 'var(--space-2) var(--space-6)' } },
      h('span', { class: 'ui-overline' }, 'Ilgumi'),
      check.items.map((it) => h('span', { class: 'row-gap', style: { gap: 'var(--space-2)' } },
        h('span', { class: 'ui-muted small' }, it.label),
        h('span', { class: 'ui-tc', style: { color: it.bad ? 'var(--warning)' : 'var(--ink)' } }, it.dur ? fmtDur(it.dur) : '…'),
        it.bad ? badge(diffLabel(it.diff), 'warning') : null))),
    check.mismatch ? h('span', { class: 'small' }, mismatchText(check)) : null);
}

function newerNotices(id) {
  const c = state.data.cues[id];
  const s = state.scan.cues[id];
  const dismissed = state.ui.dismissed || {};
  return Object.entries(s.newer).filter(([role, f]) => !dismissed[`${id}:${role}:${f.rel}`]).map(([role, f]) => h('div', { class: 'notice', role: 'status' },
    badge(roleLabel(role), 'accent'),
    h('span', null, `Ir jaunāka versija (${ver(f.version)}). Apstiprinātā ir ${ver(s.active[role].version)}. Izmantot jaunāko?`),
    h('span', { style: { flex: 1 } }),
    btn(`Izmantot ${ver(f.version)}`, () => { c.final[role] = f.origRel || f.rel; saveSoon(); rescan(); }, { size: 'sm' }),
    btn(`Paturēt ${ver(s.active[role].version)}`, () => { state.ui.dismissed = { ...dismissed, [`${id}:${role}:${f.rel}`]: true }; render(); }, { size: 'sm', kind: 'ghost' })));
}

/** 0.9.9: pēc "↻ Mapping" — renderi ir ar veco mapping. Pazūd pati pēc jaunā rendera. */
function rerenderNotice(id) {
  const r = state.scan.cues[id].rerender;
  return r ? h('div', { class: 'notice', role: 'status', 'data-rerender': id },
    badge('Mapping', 'warning'),
    h('span', { style: { flex: '1 1 320px' } }, rerenderText(r)),
    btn('Nav vajadzīgs', () => { state.data.cues[id].rerenderOk = r.at; saveSoon(); rescan(); }, { size: 'sm', kind: 'ghost', title: 'Paslēpt šo piezīmi, ja esošie renderi der' })) : null;
}

function emptyRole(role, id, screen = null) {
  const c = state.data.cues[id];
  const dir = { build: 'RENDER/BUILD', stage: 'RENDER/STAGE', server: 'RENDER/SERVERIEM' }[role];
  return h('div', { class: 'empty empty--row' },
    h('span', null, `Vēl nav ${role} renderu (${dir}, nosaukums `),
    h('span', { class: 'ui-tc' }, `${fileBase(c.shortName, role, screen)}_v01`), ').');
}

/** 0.9.7: kura ekrāna build rāda numura skatā (izvēle paliek, pārejot starp numuriem). Klientam — vienmēr pirmais. */
function pickedScreen() {
  const list = screenList();
  return (!isClient() && list.find((x) => x.id === state.ui.screen)) || list[0];
}

/** Ekrānu pārslēgs virs build video; oranžs — šis ekrāns atpaliek vai faila nav. */
function screenTabs(id, cur) {
  const set = screenSet(state.scan.cues[id], 'build');
  const odd = new Set([...set.behind, ...set.missing].map((x) => x.key));
  const txt = setText(set);
  return h('div', { class: 'stack-2', 'data-screens': id },
    h('div', { class: 'row-gap', role: 'group', 'aria-label': 'Ekrāns' }, set.list.map((x) => h('button', {
      class: `ui-btn ui-btn--sm screen-tab ${odd.has(x.key) ? 'is-odd' : ''}`, type: 'button', 'aria-pressed': String(x.screen.id === cur.id),
      onClick: (e) => { e.stopPropagation(); state.ui.screen = x.screen.id; render(); },
    }, x.screen.name, h('span', { class: 'ui-tc' }, x.file ? `${ver(x.file.version)}` : '—')))),
    txt ? h('span', { class: 'small', style: { color: 'var(--warning)' } }, `Ekrānu komplekts nesakrīt: ${txt}.`) : null);
}

/** Viena video bloks; versiju izvēloties, pārzīmē tikai to (poga paliek tajā pašā vietā uz ekrāna). */
function videoRole(id, role, players) {
  let el;
  const redraw = () => { const next = drawVideoRole(id, role, players, redraw); el.replaceWith(next); el = next; };
  el = drawVideoRole(id, role, players, redraw);
  return el;
}

function drawVideoRole(id, role, players, redraw) {
  const s = state.scan.cues[id];
  const screen = role === 'build' ? pickedScreen() : null;
  const key = roleKey(role, screen);
  const tabs = role === 'build' && isMulti() && !isClient() ? screenTabs(id, screen) : null;
  const anyBuild = roleKeys('build').some((k) => s.active[k]);
  const f = shownFile(id, key);
  const fps = state.data.tech.fps || 25;
  const cv = isClient();
  const header = cv ? h('div', { class: 'row-gap' }, h('span', { style: { fontWeight: 600 } }, isClient() ? roleLabel(role).split(' ')[0] : roleLabel(key)), f ? h('span', { class: 'ui-tc ui-muted' }, `${ver(f.version)}`) : null) : h('div', { class: 'row-gap' },
    h('span', { style: { fontWeight: 600 } }, roleLabel(key)),
    f ? h('span', { class: 'ui-tc ui-muted ellipsis', title: f.rel }, f.name) : null,
    f && f.alpha ? badge('alpha', 'accent') : null,
    f && f.fromTests ? badge('mapē TESTI') : null,
    f && f.variant ? h('span', { class: 'ui-muted small' }, `← variants ${f.variant}`) : null,
    f && f.meta && f.meta.width ? h('span', { class: 'ui-tc ui-muted small' }, `${f.meta.width}×${f.meta.height}`) : null,
    h('span', { style: { flex: 1 } }),
    f ? folderBtn(() => showInFinder(f), 'Rādīt Finder') : null,
    (s.roles[key] || []).length ? versionMenu(id, key, redraw) : null);
  if (!f) {
    // Kamēr video nav — idejas build vietā (autora lēmums: atsevišķu sadaļu netaisīt)
    if (cv) {
      if (role !== 'build' || s.active.stage) return null;
      // 0.9.5: kamēr video nav — skices, ko autors atzīmējis "Rādīt klientam"
      return visibleIdeas(id).length ? h('div', { class: 'stack-2' }, h('span', { style: { fontWeight: 600 } }, 'Skices'), h('span', { class: 'ui-muted small' }, 'Vēl nav video — skices un references.'), clientRefsGallery(id)) : h('div', { class: 'empty' }, 'Vēl nav video');
    }
    if (role === 'build' && !s.active.stage && !anyBuild) return h('div', { class: 'stack-2' }, h('span', { style: { fontWeight: 600 } }, 'References'), refsGallery(id));
    if (role === 'stage' && !anyBuild) return null;
    return h('div', { class: 'stack-2' }, tabs, header, emptyRole(role, id, screen));
  }
  let pl = null;
  // Klikšķis uz atzīmes: pāriet uz vietu. Pilnekrānā nepārzīmē (tas izietu no pilnekrāna) — tikai pāriet.
  const pick = (c) => {
    state.ui.cmtSel = { ...(state.ui.cmtSel || {}), [id]: c.id };
    if (pl && pl.player) { pl.player.pause(); pl.player.seekTo(c.tcIn / (c.fps || fps)); }
    requestRender();
  };
  // 0.7: klients komentē web skatītājā tāpat kā autors; Cuerator klienta priekšskatījumā — tikai skatās
  const can = !!state.root && (!cv || isWeb());
  const markers = () => (state.root ? markersFor(id, role, f, fps, pick) : []);
  pl = videoPlayer({
    file: f, fps, key: `${id}:${role}:${f.rel}`, ar: fileAR(f, outputAR()), thumbs: f.thumbs || [],
    markers: markers(),
    // 0.6: komentāra lauks zem katra video (virs kadriem); C vai labais klikšķis uz taimlaina — komentārs šajā vietā
    below: can ? commentInput(id, role, f, () => pl && pl.player) : null,
    onCommentKey: can ? () => startComment(id, role) : null,
    onTimelineComment: can ? () => startComment(id, role) : null,
    fsComment: can ? {
      submit: (text, tIn, tOut) => addComment(id, role, f, fps, tIn, tOut, text),
      subtitles: (t, o) => subtitlesAt(id, t, fps, { ...(o || {}), file: f }),
      markers,
    } : null,
  });
  players[role] = pl;
  return h('div', { class: 'stack-2', 'data-anchor': `vid:${id}:${role}` }, tabs, header, pl);
}

function collapseHead(key, label, open, extra = null) {
  return h('div', { class: 'row-gap' },
    h('button', { class: 'collapse-head', type: 'button', 'aria-expanded': String(!!open), onClick: () => { state.ui.open = { ...(state.ui.open || {}), [key]: !open }; render(); } },
      icon(open ? 'chevronDown' : 'chevronRight', { style: { color: 'var(--ink-muted)' } }), h('h3', { class: 'subtitle' }, label)),
    extra);
}

/** Server fails: tikai vai ir; tehniskie dati — uzklikšķinot (autora lēmums). */
function serverLines(id) {
  const list = screenList();
  return isMulti() ? h('div', { class: 'stack-2' }, list.map((s) => serverLine(id, s))) : serverLine(id, list[0]);
}

function serverLine(id, screen) {
  let el;
  const redraw = () => { const next = drawServerLine(id, screen, redraw); el.replaceWith(next); el = next; };
  el = drawServerLine(id, screen, redraw);
  return el;
}

function drawServerLine(id, screen, redraw) {
  const role = roleKey('server', screen);
  const title = isMulti() ? `Server fails · ${screen.name}` : 'Server fails';
  const f = shownFile(id, role);
  const d = state.data;
  if (!f) return h('div', { class: 'server-line', style: { cursor: 'default' } }, h('span', { style: { fontWeight: 600 } }, title), h('span', { class: 'ui-muted' }, 'nav'));
  const list = state.scan.cues[id].roles[role] || [];
  const want = serverSize(screen);
  const m = f.meta || {};
  const fps = d.tech.fps || 25;
  const resBad = m.width && want.width && (m.width !== want.width || m.height !== want.height);
  const fpsBad = m.fps && Math.abs(m.fps - fps) > 0.01;
  const k = `srv:${id}${screen.index ? `@${screen.id}` : ''}`;
  const open = (state.ui.open || {})[k];
  return h('div', { class: 'stack-2' },
    h('div', { class: 'row-gap', style: { flexWrap: 'nowrap' } },
      h('button', { class: 'server-line', type: 'button', 'aria-expanded': String(!!open), onClick: () => { state.ui.open = { ...(state.ui.open || {}), [k]: !open }; render(); } },
        icon(open ? 'chevronDown' : 'chevronRight', { style: { color: 'var(--ink-muted)' } }),
        h('span', { style: { fontWeight: 600 } }, title),
        h('span', { class: 'ui-tc' }, `${verLabel(f, list)} · ${fmtDate(f.mtime)}`),
        f.final ? icon('star', { filled: true, style: { color: 'var(--accent)' } }) : null,
        f.alpha ? badge('alpha', 'accent') : null,
        resBad || fpsBad ? h('span', { class: 'dot-warn', title: 'Izmērs vai fps nesakrīt ar projektu' }) : null,
        serverNowBadge(id, state.scan.cues[id].active[role], screen)),
      folderBtn(() => showInFinder(f), 'Rādīt Finder'),
      versionMenu(id, role, redraw)),
    open ? h('div', { class: 'box row-gap', style: { gap: 'var(--space-2) var(--space-6)' } },
      h('span', { class: 'ui-tc ellipsis', style: { flexBasis: '100%' }, title: f.rel }, f.name),
      kv('Kodeks', m.codec ? `${m.codec}${m.codecTag ? ` (${m.codecTag})` : ''}` : '…'),
      kv('Izmērs', m.width ? `${m.width}×${m.height}` : '…', resBad ? `mapping ${want.width}×${want.height}` : null),
      kv('fps', m.fps ? String(m.fps) : '…', fpsBad ? `projektā ${fps}` : null),
      kv('Ilgums', m.duration ? fmtDur(m.duration) : '…'),
      kv('Fails', fmtSize(f.size)),
      h('span', { class: 'ui-muted small', style: { flexBasis: '100%' } }, 'Server failu pārlūkā neatskaņo (DXV/HAP/ļoti plats H.264) — skaties build un stage.')) : null);
}

/** "Serverī: v3 (nodots 10.02.)" vai "Gala v4, serverī v3 — nav nodots". */
export function serverNowBadge(id, active, screen = null) {
  const now = state.deliv && state.deliv.now && state.deliv.now[screen && screen.index ? `${id}@${screen.id}` : id];
  if (!now) return active ? badge('Nav nodots operatoram', '') : null;
  const d = new Date(now.deliveredAt);
  const date = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.`;
  if (active && now.source !== (active.origRel || active.rel)) return badge(`${active.final ? 'Gala' : 'Jaunākā'} ${ver(active.version)}, serverī ${ver(now.version)} — nav nodots`, 'warning');
  return badge(`Serverī: ${ver(now.version)} (nodots ${date})`, 'success');
}

function kv(k, v, warn) {
  return h('span', { class: 'row-gap', style: { gap: 'var(--space-2)' } },
    h('span', { class: 'ui-overline' }, k), h('span', { class: 'ui-tc', style: { color: warn ? 'var(--warning)' : null } }, v), warn ? badge(warn, 'warning') : null);
}

// ---------- audio ----------
const AUDIO_ROLES = ['audio-master', 'audio-minus', 'click', 'audio-ref', 'audio'];

function audioSection(id) {
  const s = state.scan.cues[id];
  const c = state.data.cues[id];
  const roles = AUDIO_ROLES.filter((r) => s.roles[r]);
  const all = roles.flatMap((r) => s.roles[r].map((f) => ({ role: r, f })));
  const main = roles.length ? { role: roles[0], f: s.active[roles[0]] } : null;
  const k = `audio:${id}`;
  const open = (state.ui.open || {})[k];
  // 0.9.7: fails paliek ar oriģinālo nosaukumu; lomu un versiju tur project.json (pinnedFiles) — labo tepat
  const setPin = (f, change) => {
    c.pinnedFiles = c.pinnedFiles || {};
    const key = Object.keys(c.pinnedFiles).find((k) => k.normalize('NFC') === f.rel.normalize('NFC')) || f.rel;
    // pašreizējais ieraksts ir svarīgāks par to, kas uzzīmēts (kamēr lauks aktīvs, rinda var būt vēl nepārzīmēta)
    c.pinnedFiles[key] = { role: AUDIO_ROLES.find((r) => (s.roles[r] || []).includes(f)) || 'audio', version: f.version || 1, ...c.pinnedFiles[key], ...change };
    saveSoon();
    rescan();
  };
  const row = ({ role, f }) => h('div', { class: 'audio-row' },
    h('span', { class: 'row-gap', style: { gap: 'var(--space-1)', flexWrap: 'nowrap' } },
      h('select', { class: 'ui-input cell-input', style: { width: '108px' }, 'aria-label': `Audio loma: ${f.name}`, title: 'Kas tas par audio. Faila nosaukums nemainās.', onChange: (e) => setPin(f, { role: e.target.value }) },
        role === 'audio' ? h('option', { value: 'audio', selected: true }, '—') : null,
        [['audio-master', 'Master'], ['audio-minus', 'Minus'], ['click', 'Click'], ['audio-ref', 'Ref']].map(([v, l]) => h('option', { value: v, selected: role === v }, l))),
      h('span', { class: 'ui-muted small' }, 'v'),
      h('input', { class: 'ui-input ui-input--tc cell-input', style: { width: '40px' }, value: String(f.version || 1), inputmode: 'numeric', 'aria-label': `Audio versija: ${f.name}`, title: 'Aktīvā ir lielākā versija.',
        onChange: (e) => { const n = parseInt(e.target.value, 10); if (n > 0 && n < 1000) setPin(f, { version: n }); else e.target.value = String(f.version || 1); } })),
    h('span', { class: 'ui-tc ui-muted small ellipsis', title: f.rel }, f.name),
    audioPlayer(f),
    folderBtn(() => showInFinder(f), 'Rādīt Finder'));
  const links = (c.links = c.links || {});
  const openBtn = btn('Atvērt', () => { if (links.url) call('shell:external', /^https?:\/\//i.test(links.url) ? links.url : `https://${links.url}`).catch((e) => toast(e.message, 'danger')); }, { size: 'sm', iconName: 'external', disabled: !links.url });
  const sec = h('section', { class: 'stack-2' },
    h('div', { class: 'row-gap' }, h('h3', { class: 'subtitle', style: { flex: 1 } }, 'Audio'),
      folderBtn(() => call('shell:openRel', state.root, `${c.folder}/audio`), 'Atvērt audio mapi')),
    main ? h('div', { class: 'list' }, row(main),
      all.length > 1 ? h('button', { class: 'list-row list-row--sub', type: 'button', onClick: () => { state.ui.open = { ...(state.ui.open || {}), [k]: !open }; render(); } },
        icon(open ? 'chevronDown' : 'chevronRight'), h('span', { class: 'ui-muted small' }, open ? 'Sakļaut' : `Rādīt visus (${all.length})`)) : null,
      open ? all.filter((x) => !same(x.f, main.f)).map(row) : null)
      : h('div', { class: 'empty empty--row' }, 'Nav audio. Ievelc audio failu šeit — rīks to nokopēs uz ', h('span', { class: 'ui-tc' }, `${c.folder}/audio`), '. Faila nosaukums nemainās.'),
    h('div', { class: 'row-gap' },
      icon('link', { style: { color: 'var(--ink-muted)' } }),
      h('input', { class: 'ui-input', style: { flex: 1, minWidth: '240px' }, value: links.url || '', placeholder: 'Spotify / YouTube saite', 'aria-label': 'Spotify vai YouTube saite',
        // K2 (0.9.4): poga bija izslēgta, jo disabled tika aprēķināts tikai pārzīmējot; tagad atjaunojas uzreiz ar ievadi / ielīmēšanu
        onInput: (e) => { links.url = e.target.value.trim(); saveSoon(); openBtn.disabled = !links.url; } }),
      openBtn));
  return dropTarget(sec, id);
}

// ---------- dziesmas teksts ----------
function lyricsSection(id) {
  const c = state.data.cues[id];
  const key = `lyr:${id}`;
  const cache = (state.ui.lyrics = state.ui.lyrics || {});
  const expanded = (state.ui.lyrOpen = state.ui.lyrOpen || {});
  const ta = h('textarea', { class: 'ui-input mono-area lyrics', rows: 1, placeholder: 'Ielīmē dziesmas tekstu…', 'aria-label': 'Dziesmas teksts' });
  const toggle = h('button', { class: 'ui-btn ui-btn--sm ui-btn--ghost', type: 'button', hidden: true });
  const lines = () => (ta.value ? ta.value.split('\n').length : 0);
  const fit = () => {
    const n = lines();
    const open = expanded[id];
    toggle.hidden = n <= 3;
    toggle.textContent = open ? 'Sakļaut' : `Rādīt visu (${n} rindas)`;
    if (!ta.value) { ta.style.height = ''; ta.rows = 1; return; }
    ta.rows = 3;
    ta.style.height = 'auto';
    if (open || n <= 3) ta.style.height = `${ta.scrollHeight + 2}px`;
    else ta.style.height = `${3 * 20 + 26}px`; // 3 rindas (line-height 20px + polsteri)
  };
  toggle.addEventListener('click', () => { expanded[id] = !expanded[id]; fit(); });
  if (cache[key] == null) {
    call('lyrics:read', state.root, c).then((t) => { cache[key] = t; if (document.activeElement !== ta) { ta.value = t; fit(); } });
  } else ta.value = cache[key];
  const write = debounce(() => call('lyrics:write', state.root, c, ta.value).catch((e) => toast(e.message, 'danger')), 700);
  ta.addEventListener('input', () => { cache[key] = ta.value; if (lines() > 3) expanded[id] = true; fit(); write(); });
  ta.addEventListener('blur', () => write.flush());
  requestAnimationFrame(fit);
  const q = encodeURIComponent(`${c.artist || ''} ${c.title}`.trim());
  return h('section', { class: 'stack-2' },
    h('div', { class: 'row-gap' }, h('h3', { class: 'subtitle' }, 'Dziesmas teksts'), toggle, h('span', { style: { flex: 1 } }),
      h('span', { class: 'ui-muted small' }, 'Meklēt:'),
      state.data.settings.lyricsSearch.map((s) => btn(s.name, () => call('shell:external', s.url.replace('{query}', q)), { kind: 'ghost', size: 'sm' }))),
    ta);
}

// ---------- lauki ----------
function fieldKey(label) {
  return label.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'lauks';
}

// LTC Start / End (0.6.1). Parasti nāk no ielīmēta LTC saraksta Projekta datos; šeit — labošanai ar roku.
const TC_OK = /^\d{2}:\d{2}:\d{2}[:;]\d{2}$/;
function ltcFields(c) {
  const l = c.ltc || {};
  const set = (k, v) => {
    const next = { ...(c.ltc || {}), [k]: v.trim() || null, none: false };
    c.ltc = next.start || next.end ? next : null;
    saveSoon();
  };
  const tcInput = (k) => h('input', {
    class: 'ui-input ui-tc', value: l[k] || '', placeholder: 'HH:MM:SS:FF', disabled: !!l.none,
    onInput: (e) => { e.target.style.color = !e.target.value || TC_OK.test(e.target.value.trim()) ? '' : 'var(--danger)'; set(k, e.target.value); },
  });
  return [
    field('LTC Start', tcInput('start')),
    field('LTC End', tcInput('end')),
    field('LTC', h('label', { class: 'row-gap', style: { gap: 'var(--space-2)', minHeight: '36px' } },
      h('input', { type: 'checkbox', checked: !!l.none, onChange: (e) => { c.ltc = e.target.checked ? { none: true } : null; saveSoon(); render(); } }), 'No LTC')),
  ];
}

function fieldsSection(id) {
  const d = state.data;
  const c = d.cues[id];
  const ui = (state.ui.addField = state.ui.addField || {});
  const add = (ui[id] = ui[id] || { open: false, label: '', type: 'text' });
  const control = (f, { inherited = '' } = {}) => {
    const v = c.fields[f.key] ?? '';
    const set = (val) => { if (val === '' || val == null) delete c.fields[f.key]; else c.fields[f.key] = val; saveSoon(); };
    if (f.type === 'choice') {
      return h('select', { class: 'ui-input', onChange: (e) => set(e.target.value), style: { color: !v && inherited ? 'var(--ink-muted)' : null } },
        h('option', { value: '' }, inherited ? `${inherited} (no projekta)` : '—'),
        (f.options || []).map((o) => h('option', { value: o, selected: v === o }, o)));
    }
    return h('input', { class: 'ui-input', type: f.type === 'number' ? 'number' : 'text', value: v, onInput: (e) => set(f.type === 'number' && e.target.value !== '' ? Number(e.target.value) : e.target.value) });
  };
  // Ieteikumi: lauki, kas lietoti citos numuros (tikai ieteikums — citiem numuriem nekas netiek pievienots)
  const used = new Map();
  for (const other of Object.values(d.cues)) for (const f of other.customFields || []) used.set(f.label, f);
  const removeField = (f) => { c.customFields = c.customFields.filter((x) => x.key !== f.key); delete c.fields[f.key]; saveSoon(); render(); };
  return h('section', { class: 'stack-3' },
    h('h3', { class: 'subtitle' }, 'Lauki un piezīmes'),
    h('div', { class: 'grid-fields' },
      field('Nosaukums', h('input', { class: 'ui-input', value: c.title, onInput: (e) => { c.title = e.target.value; saveSoon(); } })),
      field('Izpildītājs', h('input', { class: 'ui-input', value: c.artist, onInput: (e) => { c.artist = e.target.value; saveSoon(); } })),
      field('Tips', h('select', { class: 'ui-input', onChange: (e) => { c.type = e.target.value; saveSoon(); } },
        ['dziesma', 'intro', 'pāreja', 'aina', 'pauze', 'runa', 'encore', 'cits'].map((t) => h('option', { value: t, selected: c.type === t }, t)))),
      d.settings.cueFields.map((f) => field(f.label, control(f, { inherited: (d.settings.cueDefaults || {})[f.key] || '' }))),
      ltcFields(c),
      (c.customFields || []).map((f) => h('div', { class: 'ui-field' },
        h('label', { class: 'row-gap', style: { gap: 'var(--space-1)' } }, f.label,
          h('button', { class: 'ui-btn ui-btn--icon ui-btn--sm ui-btn--ghost', type: 'button', style: { height: '18px', width: '18px' }, title: 'Noņemt lauku no šī numura', 'aria-label': `Noņemt lauku ${f.label}`, onClick: () => removeField(f) }, icon('x'))),
        control(f)))),
    h('div', { class: 'ui-field' }, h('label', null, 'Piezīmes'),
      h('textarea', { class: 'ui-input', rows: 3, style: { height: 'auto', padding: 'var(--space-2) var(--space-3)', resize: 'vertical' }, onInput: (e) => { c.notes = e.target.value; saveSoon(); } }, c.notes)),
    add.open
      ? h('div', { class: 'row-gap', style: { alignItems: 'flex-end' } },
        field('Jauna lauka nosaukums', h('div', null,
          h('input', { class: 'ui-input', value: add.label, list: `fields-${id}`, onInput: (e) => { add.label = e.target.value; const u = used.get(e.target.value); if (u) add.type = u.type; } }),
          h('datalist', { id: `fields-${id}` }, [...used.keys()].map((l) => h('option', { value: l }))))),
        field('Tips', h('select', { class: 'ui-input', onChange: (e) => { add.type = e.target.value; } },
          [['text', 'Teksts'], ['number', 'Skaitlis']].map(([v, l]) => h('option', { value: v, selected: add.type === v }, l)))),
        btn('Pievienot', () => {
          const label = add.label.trim();
          if (!label) return;
          const key = fieldKey(label);
          if (!c.customFields.some((f) => f.key === key) && !d.settings.cueFields.some((f) => f.key === key)) c.customFields.push({ key, label, type: add.type });
          Object.assign(add, { open: false, label: '', type: 'text' });
          saveSoon();
          render();
        }, { size: 'sm' }),
        btn('Atcelt', () => { add.open = false; render(); }, { kind: 'ghost', size: 'sm' }))
      : h('div', null, btn('Pievienot lauku šim numuram', () => { add.open = true; render(); }, { kind: 'ghost', size: 'sm', iconName: 'plus' })));
}

// ---------- faili (sakļauti) ----------
const KEEP_NEWEST = 3;

function cleanupCandidates(id) {
  const s = state.scan.cues[id];
  const out = [];
  for (const role of ['build', 'stage', 'server'].flatMap(roleKeys)) {
    // Aizsargāti: zvaigznīte un jebkad serveriem nodotie (nodošanas žurnāls; 0.5 — arī pārvietotie uz NODOTS)
    const delivered = new Set((state.deliv && state.deliv.sources) || []);
    const list = (s.roles[role] || []).filter((f) => !f.delivered && !delivered.has(f.rel));
    list.forEach((f, i) => { if (!f.final && i >= KEEP_NEWEST) out.push(f); });
  }
  return out;
}

function filesSection(id) {
  const c = state.data.cues[id];
  const s = state.scan.cues[id];
  const roles = ['build', 'stage', 'server', ...AUDIO_ROLES].flatMap(roleKeys).filter((r) => (s.roles[r] || []).length);
  const subs = Object.entries(s.materials);
  const count = roles.reduce((n, r) => n + s.roles[r].length, 0);
  const k = `files:${id}`;
  const open = (state.ui.open || {})[k];
  const extra = cleanupCandidates(id);
  const bytes = extra.reduce((n, f) => n + (f.size || 0), 0);
  const head = collapseHead(k, `Faili (${count})`, open, h('span', { class: 'row-gap', style: { marginLeft: 'auto' } },
    folderBtn(() => call('shell:openRel', state.root, c.folder), 'Atvērt numura mapi')));
  if (!open) return h('section', { class: 'stack-2' }, head);
  return h('section', { class: 'stack-2' }, head,
    h('div', { class: 'list' },
      roles.map((r) => {
        const [cur, ...old] = s.roles[r];
        const showOld = (state.ui.oldOpen || {})[`${id}:${r}`];
        return [
          fileRow(id, roleLabel(r), cur, s.active[r]),
          old.length ? h('button', { class: 'list-row list-row--sub', type: 'button', onClick: () => { state.ui.oldOpen = { ...(state.ui.oldOpen || {}), [`${id}:${r}`]: !showOld }; render(); } },
            icon(showOld ? 'chevronDown' : 'chevronRight'), h('span', { class: 'ui-muted small' }, `Vecākas versijas (${old.length})`)) : null,
          showOld ? old.map((f) => fileRow(id, '', f, s.active[r])) : null,
        ];
      }),
      subs.length ? h('div', { class: 'list-row', style: { cursor: 'default' } },
        h('span', { class: 'ui-overline', style: { width: '96px' } }, 'Materiāli'),
        h('span', { class: 'row-gap', style: { flex: 1 } }, subs.map(([sub, n]) => btn(`${sub} · ${n}`, () => call('shell:openRel', state.root, sub === '(mapē)' ? c.folder : `${c.folder}/${sub}`), { kind: 'ghost', size: 'sm' })))) : null),
    h('div', { class: 'row-gap' },
      btn(`Sakopt versijas…${extra.length ? ` (${filesWord(extra.length)}, ${fmtSize(bytes)})` : ''}`, () => trashFiles(extra.map((f) => f.rel), {
        title: `Sakopt versijas: ${c.title}?`,
        detail: `Paliek apstiprinātā versija (zvaigznīte), serveriem nodotās un ${KEEP_NEWEST} jaunākās katrai lomai (build, stage, server). Atbrīvos ${fmtSize(bytes)}. Audio netiek aiztikts.`,
      }), {
        size: 'sm', iconName: 'trash', disabled: !extra.length,
        title: `Pārvieto uz macOS miskasti šī numura vecās versijas${extra.length ? ` (${filesWord(extra.length)}, ${fmtSize(bytes)})` : ''}. `
          + `Paliek: apstiprinātā versija (★), serveriem nodotās un ${KEEP_NEWEST} jaunākās katrai lomai (build, stage, server). Audio netiek aiztikts. `
          + 'Pirms dzēšanas parādīs sarakstu un prasīs apstiprinājumu; failus var atgūt no miskastes.',
      }),
      h('span', { class: 'ui-muted small' }, extra.length ? '' : `Nav ko sakopt: katrai lomai ≤ ${KEEP_NEWEST} versijas.`)),
    (s.removedScreenFiles || []).length ? h('p', { class: 'ui-muted small', style: { margin: 0 } }, `Noņemtu ekrānu faili (diskā paliek): ${s.removedScreenFiles.map((f) => f.name).join(', ')}`) : null,
    hiddenList(id, s.hiddenFiles));
}

export function hiddenList(cueId, files, key = null) {
  if (!files.length) return null;
  const k = key || `hidden:${cueId || 'project'}`;
  const open = (state.ui.open || {})[k];
  return h('div', { class: 'stack-2' },
    h('button', { class: 'collapse-head', type: 'button', onClick: () => { state.ui.open = { ...(state.ui.open || {}), [k]: !open }; render(); } },
      icon(open ? 'chevronDown' : 'chevronRight', { style: { color: 'var(--ink-muted)' } }), h('span', { class: 'ui-muted small' }, `Noņemti no rīka (${files.length})`)),
    open ? h('div', { class: 'list' }, files.map((f) => h('div', { class: 'grid-row', style: { gridTemplateColumns: 'minmax(0,1fr) auto' } },
      h('span', { class: 'ui-tc ellipsis small', title: f.rel }, f.rel),
      btn('Atjaunot', () => unhideFile(cueId, f.rel), { size: 'sm' })))) : null);
}

function fileRow(id, label, f, active) {
  return h('div', { class: 'file-row', style: { gridTemplateColumns: '96px minmax(0, 1fr) 64px 56px 72px 32px 32px' } },
    h('span', { class: 'ui-overline ellipsis', title: label }, label),
    h('span', { class: 'row-gap', style: { gap: 'var(--space-2)', minWidth: 0 } },
      f.final ? icon('star', { filled: true, style: { color: 'var(--accent)' } }) : null,
      h('span', { class: 'ui-tc ellipsis', title: f.rel }, f.name),
      same(f, active) ? badge('aktīvā') : null,
      f.fromTests ? badge('TESTI') : null),
    h('span', { class: 'ui-tc ui-muted' }, f.meta && f.meta.duration ? fmtDur(f.meta.duration) : ''),
    h('span', { class: 'ui-tc ui-muted' }, fmtDate(f.mtime)),
    h('span', { class: 'ui-tc ui-muted', style: { textAlign: 'right' } }, fmtSize(f.size)),
    btn('', () => hideFile(id, f.rel), { kind: 'ghost', size: 'sm', iconName: 'eyeOff', title: 'Noņemt no rīka (fails diskā paliek)' }),
    folderBtn(() => showInFinder(f), 'Rādīt Finder'));
}

/**
 * J3 (0.9.4): īsais nosaukums maināms, kamēr numuram nav neviena faila ar lomu un nav AE kompozīcijas; pēc tam — slēgts
 * (pēc tā rīks atpazīst failus un AE kompozīcijas). Redzamo nosaukumu (title) var mainīt vienmēr.
 */
function shortNameControl(id) {
  const c = state.data.cues[id];
  const s = state.scan.cues[id];
  const inAe = !!(state.scan.aeComps && (state.scan.aeComps.cues || []).includes(id));
  const locked = Object.keys(s.roles).length > 0 || inAe;
  if (locked) {
    return h('span', { class: 'row-gap', style: { gap: 'var(--space-2)' } },
      h('span', { class: 'ui-tc chip', title: 'Īsais nosaukums ir slēgts: pēc tā rīks atpazīst šī numura failus un AE kompozīcijas' }, c.shortName),
      icon('lock', { style: { color: 'var(--ink-muted)' } }),
      h('span', { class: 'ui-muted small', title: 'Pēc īsā nosaukuma rīks atpazīst failus un AE kompozīcijas. Redzamo nosaukumu vari mainīt.' }, 'Īso nosaukumu vairs nevar mainīt'));
  }
  const clean = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  const input = h('input', { class: 'ui-input ui-input--tc', style: { width: '180px' }, value: c.shortName, 'aria-label': 'Īsais nosaukums', title: 'Maināms, kamēr numuram nav failu un AE kompozīciju',
    onChange: (e) => {
      const v = clean(e.target.value);
      const taken = Object.entries(state.data.cues).some(([k, o]) => k !== id && (o.shortName || '').toLowerCase() === v.toLowerCase());
      if (!v) { toast('Īsais nosaukums nevar būt tukšs.', 'danger'); e.target.value = c.shortName; return; }
      if (taken) { toast(`Īsais nosaukums "${v}" jau ir citam numuram.`, 'danger'); e.target.value = c.shortName; return; }
      c.shortName = v; e.target.value = v; saveSoon(); toast(`Īsais nosaukums: ${v}`);
    } });
  return h('span', { class: 'row-gap', style: { gap: 'var(--space-2)' } }, input, h('span', { class: 'ui-muted small' }, 'maināms, kamēr nav failu un AE kompozīciju'));
}

/** Numura saturs. page=true — atsevišķā lapā (ar "Atpakaļ"). */
export function cueContent(id, { page = false } = {}) {
  const c = state.data.cues[id];
  if (!state.scan || !state.scan.cues[id]) return h('p', { class: 'ui-muted' }, 'Nolasa failus…');
  const { order } = cueNumbers();
  const i = order.indexOf(id);

  const cv = isClient();
  if (!cv) markSeen(id); // 0.8: atverot numuru, jaunie klienta komentāri → redzēti (birka "jauns" šajā sesijā paliek)
  const top = h('div', { class: 'row-gap' },
    h('span', { class: 'ui-overline' }, 'Statuss'),
    cv ? badge(clientStatus(id).label, clientStatus(id).tone) : statusMenu(id),
    !cv && c.status === 'noae' ? aeRunButton(2, 'Izveidot AE comps', 'Izveido šim numuram kompozīcijas atvērtajā šova (SHOW) AE projektā. Esošo neaiztiek.', { cue: id, label: 'Izveidot AE comps' }) : null,
    cv ? null : h('span', { class: 'ui-overline', style: { marginLeft: 'var(--space-4)' } }, 'Īsais nosaukums'),
    cv ? null : shortNameControl(id),
    h('span', { style: { flex: 1 } }),
    page
      ? [btn('', () => navigate('cue', { cueId: order[i - 1] }), { kind: 'ghost', iconName: 'chevronLeft', title: 'Iepriekšējais numurs', disabled: i <= 0 }),
        btn('', () => navigate('cue', { cueId: order[i + 1] }), { kind: 'ghost', iconName: 'chevronRight', title: 'Nākamais numurs', disabled: i < 0 || i >= order.length - 1 }),
        btn('‹ Atpakaļ', () => navigate(state.returnTo?.view || 'setlist'))]
      : btn('Atvērt numura skatu', () => navigate('cue', { cueId: id })),
    linkButton(id),
    cv ? null : folderBtn(() => call('shell:openRel', state.root, c.folder), 'Atvērt numura mapi'));

  const root = h('div', { class: 'stack-6', onClick: () => { if (state.ui.menuOpen) closeMenus(); } },
    top,
    cv ? null : durationsRow(id),
    cv ? null : newerNotices(id),
    cv ? null : rerenderNotice(id),
    (() => {
      const players = {};
      const b = videoRole(id, 'build', players);
      const st = videoRole(id, 'stage', players);
      // kopīgais saraksts — vienreiz, numura video daļas apakšā (zem stage, ja tā nav — zem build)
      const cm = !(players.build || players.stage) ? null
        : cv ? commentsList(id, players, isWeb() ? null : h('span', { class: 'ui-muted small' }, 'Priekšskatījums: klients redz tikai savus komentārus; tavējie iekšējie nav redzami.'))
          : state.root ? commentsList(id, players, aeCommentsButton(id)) : null;
      // 0.8: klients apstiprina visu numuru (pie komentāriem — tur, kur viņš skatās)
      return h('div', { class: 'stack-8' }, b, st, cv ? approvalBar(id) : null, cm, cv ? null : serverLines(id));
    })(),
    (cv ? ['build'] : roleKeys('build')).some((k) => state.scan.cues[id].active[k]) || state.scan.cues[id].active.stage ? (cv ? clientRefsCollapsed(id, collapseHead) : refsCollapsed(id, collapseHead)) : null,
    cv ? null : audioSection(id),
    !cv && (c.type === 'dziesma' || c.type === 'encore') ? lyricsSection(id) : null,
    cv ? null : fieldsSection(id),
    cv ? null : filesSection(id));
  return dropTarget(root, id);
}

export function renderCuePage() {
  const id = state.cuePage;
  const c = state.data.cues[id];
  if (!c) { navigate('setlist'); return h('div'); }
  const { map } = cueNumbers();
  return h('div', { class: 'container stack-4' },
    h('div', { class: 'row-gap' },
      h('span', { class: 'ui-tc ui-muted', style: { fontSize: '20px' } }, map[id] || '—'),
      h('h1', { class: 'heading' }, c.title),
      c.artist ? h('span', { class: 'ui-muted' }, c.artist) : null,
      badge(c.type)),
    h('div', { class: 'panel' }, cueContent(id, { page: true })));
}

/** "1 fails", "21 fails", "5 faili" */
function filesWord(n) {
  return `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'fails' : 'faili'}`;
}
