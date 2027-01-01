// Lietotnes stāvoklis, navigācija un kopējais rāmis (zīmola rinda, cilnes, veselība).
import { h, icon, badge, btn, debounce } from './dom.js';
import { renderStart, renderBootstrap } from './views/start.js';
import { renderIevade } from './views/ievade.js';
import { renderSetlist } from './views/setlist.js';
import { renderCuePage } from './views/cue.js';
import { renderStoryboard } from './views/storyboard.js';
import { renderVideotiem } from './views/videotiem.js';
import { healthIssues } from './health.js';
import * as history from './history.js';
import { renderKlientam, autoPull, pubStrip } from './publish.js';
import { startLinks, syncUrl } from './links.js';
import { renderSettings } from './views/iestatijumi.js';
import { loadComments, newCount, startPolling } from './comments.js';

const api = window.cuerator;

export const state = {
  view: 'start',
  root: null,
  data: null,
  scan: null,
  warnings: [],
  needsBootstrap: false,
  recent: [],
  bins: null,
  expanded: null, // atvērtā rinda setlist sarakstā
  cuePage: null, // numura lapas ID
  returnTo: null, // { view, scrollY }
  ui: {}, // skatu īslaicīgais stāvoklis
  healthOpen: false,
  saving: false,
  pendingRender: false,
  draft: false, // jauns projekts, kuram vēl nav mapes (dati lietotnes melnrakstā)
  comments: [], // komentāri ar taimkodu (no komentari/*.jsonl)
  approvals: {}, // klienta apstiprinājumi numuriem (0.8)
  deliv: null, // { deliveries, now, sources } — nodošanas žurnāls
};

/** Web skatītājs klientam (0.7) — tas pats interfeiss, dati no publicētā pub.json. */
export const isWeb = () => !!(api && api.web);

/**
 * 0.9.5: logo — pēc noklusējuma Cuerator; savu logo ieliek Iestatījumi → Autors (rīkā), klienta lapā — publicētāja logo (pub.json).
 */
const DEFAULT_LOGO = { src: '../assets/logo-cuerator.png', alt: 'Cuerator' };
const logoUrl = () => (isWeb() ? state.webLogo : state.settings && state.settings.logoUrl) || null;
const CREDIT_URL = 'https://www.minus8.lv';

/**
 * 0.9.5: komentētāja identitāte — rīkā no iestatījumiem (Iestatījumi → Autors: id = komentāru fails komentari/<id>.jsonl,
 * vārds — redzams komentāros); web skatītājā — "Klients" (serverī).
 */
export const me = () => (isWeb() ? { id: 'klients', name: 'Klients' } : (state.settings && state.settings.author) || { id: 'autors', name: '' });
/** Autora vārds komentāros: projekta autoru saraksts (project.json "authors") → savs vārds → id. */
export const authorName = (a) => {
  if (a === 'klients') return 'Klients';
  const names = (state.data && state.data.authors) || {};
  if (names[a]) return names[a];
  const m = !isWeb() && state.settings && state.settings.author;
  if (m && m.id === a && m.name) return m.name;
  return a || '';
};

/** 0.9.5: savu vārdu ieraksta atvērtā projekta autoru sarakstā (lai to redz klienta lapā, AE marķieros un kolēģi). */
export function syncAuthorName() {
  if (isWeb() || !state.data || (!state.root && !state.draft)) return;
  const m = me();
  if (!m.name) return;
  const cur = state.data.authors || {};
  if (cur[m.id] === m.name) return;
  state.data.authors = { ...cur, [m.id]: m.name };
  saveSoon();
}

/** 0.9.5: iestatījumi (autors, logo) — vieni visiem projektiem. */
export async function loadSettings() {
  if (isWeb()) return;
  try { state.settings = await call('settings:get'); } catch { state.settings = null; }
}

export async function call(channel, ...args) {
  return api.call(channel, ...args);
}

// ---------- saglabāšana ----------
// Saglabāšanas notiek viena pēc otras (ķēde), un darbības, kas pašas raksta project.json
// (setlist, materiāli), vispirms sagaida flushSave() — lai divi raksti nekad nesakrīt.
let saveChain = Promise.resolve();
const doSave = async () => {
  if (!state.data || isWeb()) return;
  state.saving = true;
  history.commit(state.data);
  try {
    if (state.root) await call('project:save', state.root, state.data);
    else if (state.draft) await call('draft:save', state.data);
  } catch (err) {
    toast(`Neizdevās saglabāt: ${err.message}`, 'danger');
  } finally {
    state.saving = false;
  }
};
const saveNow = () => { saveChain = saveChain.then(doSave, doSave); return saveChain; };
export const saveSoon = debounce(saveNow, 500);
export async function flushSave() {
  saveSoon.flush();
  await saveChain;
}
window.addEventListener('beforeunload', () => saveSoon.flush());
// Aizverot lietotni: galvenais process gaida, kamēr saglabāšana beigusies (maks. 3 s)
api.on('app:willClose', async () => { try { await flushSave(); } finally { api.flushed(); } });

// ---------- atsaukt / atkārtot (⌘Z, ⌘Y / ⌘⇧Z) ----------
function editingText() {
  const a = document.activeElement;
  return a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'range'].includes(a.type)));
}
async function stepHistory(dir) {
  // Rakstot laukā — vispirms paša lauka teksta atsaukšana (kā visur macOS)
  if (editingText()) { document.execCommand(dir === 'undo' ? 'undo' : 'redo'); return; }
  if (!state.data || (!state.root && !state.draft)) return;
  saveSoon.cancel && saveSoon.cancel();
  const r = dir === 'undo' ? history.undo(state.data) : history.redo(state.data);
  if (!r) { toast(dir === 'undo' ? 'Nav ko atsaukt' : 'Nav ko atkārtot'); return; }
  state.data = r.data;
  try {
    if (state.root) await call('project:save', state.root, state.data);
    else if (state.draft) await call('draft:save', state.data);
  } catch (err) { toast(`Neizdevās saglabāt: ${err.message}`, 'danger'); }
  toast(`${dir === 'undo' ? 'Atsaukts' : 'Atkārtots'}: ${r.label}`);
  render();
  rescan();
}
api.on('menu:undo', () => stepHistory('undo'));
api.on('menu:redo', () => stepHistory('redo'));

// ---------- projekts ----------
export async function openProject(root) {
  try {
    const r = await call('project:open', root);
    if (r.emptyFolder) {
      // Tukša mape: tā pati plūsma kā "Jauns projekts" — dati → "Izveidot mapju struktūru" (tieši šajā mapē)
      await newDraft({ target: r.root });
      toast('Mape ir tukša — ievadi projekta datus; mapes tiks izveidotas tieši šajā mapē.');
      return;
    }
    state.root = r.root;
    state.data = r.data;
    state.draft = false;
    state.warnings = r.warnings || [];
    state.needsBootstrap = !!r.needsBootstrap;
    state.scan = null;
    state.comments = [];
    state.approvals = {};
    state.pullAt = null;
    state.pullErr = null;
    state.authorSync = null;
    state.deliv = null;
    state.expanded = null;
    state.ui = {};
    if (state.needsBootstrap) {
      state.view = 'bootstrap';
      render();
      return;
    }
    syncAuthorName(); // 0.9.5: savs vārds projekta autoru sarakstā (ja vēl nav) — pirms ⌘Z vēstures sākuma
    history.resetHistory(state.data);
    state.view = Object.keys(state.data.cues).length ? 'setlist' : 'ievade';
    render();
    await rescan();
    autoPull(); // publicētam projektam — klienta komentāri no servera (klusi; bez interneta — nekas)
  } catch (err) {
    toast(err.message, 'danger');
  }
}

export async function confirmBootstrap() {
  state.data = await call('project:bootstrap', state.root, state.data);
  history.resetHistory(state.data);
  state.needsBootstrap = false;
  state.view = 'setlist';
  toast('Projekta fails izveidots: PROJEKTI/Cuerator/project.json');
  render();
  await rescan();
}

/** "Nav AE" → "Nav sākts", kad 2. skripts ziņo, ka numuram AE kompozīcijas ir (ae-comps.json). Ar roku mainītu statusu neaiztiek. */
function applyAeComps(scan) {
  const list = scan && scan.aeComps && scan.aeComps.cues;
  if (!list || !state.data) return;
  const have = new Set(list);
  let changed = 0;
  for (const [id, c] of Object.entries(state.data.cues)) if (c.status === 'noae' && have.has(id)) { c.status = 'red'; changed++; }
  if (changed) saveSoon();
}

let scanning = false;
let rescanAgain = false;
export async function rescan({ quiet = true } = {}) {
  if (!state.root || !state.data || state.needsBootstrap || isWeb()) return;
  if (scanning) { rescanAgain = true; return; } // 0.9.7: izmaiņa skenēšanas laikā nedrīkst palikt neredzēta
  scanning = true;
  try {
    const [scan, , deliv] = await Promise.all([
      call('project:scan', state.root, state.data),
      loadComments().catch(() => state.comments),
      call('delivery:list', state.root, state.data).catch(() => state.deliv),
    ]);
    state.scan = scan;
    applyAeComps(scan);
    state.deliv = deliv;
    requestRender();
    if (!quiet) toast('Projekts pārskenēts');
  } catch (err) {
    toast(`Skenēšana neizdevās: ${err.message}`, 'danger');
  } finally {
    scanning = false;
    if (rescanAgain) { rescanAgain = false; rescan(); }
  }
}

api.on('disk:changed', (p) => { if (p.root === state.root) rescan(); });
api.on('media:updated', (p) => { if (p.root === state.root) rescan(); });

/** Jauns projekts: Projekta dati ar melnrakstu (mapes vēl netiek veidotas). */
export async function newDraft({ resume = false, target = null } = {}) {
  await flushSave();
  const d = resume ? await call('draft:load') : null;
  state.data = d || await call('draft:new');
  if (target && !state.data.project.title) state.data.project.title = target.split('/').pop().replace(/^\d{4}-\d{2}_/, '').replace(/_/g, ' ');
  state.root = null;
  state.draft = true;
  state.draftTarget = target; // null → mapes vietu jautās, spiežot "Izveidot mapju struktūru"
  state.scan = null;
  state.ui = {};
  state.warnings = [];
  state.view = 'ievade';
  if (!resume) await call('draft:save', state.data);
  history.resetHistory(state.data);
  render();
  window.scrollTo(0, 0);
}

/** Melnraksts → mapes uz diska. */
export async function createFromDraft() {
  await flushSave();
  const r = await call('project:create', state.data, state.draftTarget || null);
  if (!r) return null;
  state.root = r.root;
  state.data = r.data;
  state.draft = false;
  state.draftTarget = null;
  history.resetHistory(state.data);
  state.ui = { justCreated: true };
  const ir = r.intakeResult;
  toast(`Mapju struktūra izveidota: ${r.root.split('/').pop()}`
    + (ir ? ` · nokopēti ${ir.done.length} materiāli${ir.skipped.length ? `, ${ir.skipped.length} izlaisti` : ''}` : ''));
  if (ir && ir.errors.length) toast(`Neizdevās nokopēt: ${ir.errors.map((x) => x.name).join(', ')} (oriģināls pārvietots vai disks atvienots?)`, 'danger');
  render();
  await rescan();
  return r;
}

// ---------- navigācija ----------
export function navigate(view, opts = {}) {
  if (isClient() && ['ievade', 'videotiem', 'klientam'].includes(view)) view = 'setlist';
  if (opts.cueId) state.cuePage = opts.cueId;
  if (view === 'cue') state.returnTo = { view: state.view === 'cue' ? state.returnTo?.view || 'setlist' : state.view, scrollY: window.scrollY };
  const back = view !== 'cue' && state.view === 'cue' && state.returnTo && state.returnTo.view === view ? state.returnTo.scrollY : null;
  state.view = view;
  state.healthOpen = false;
  state.projectsOpen = false;
  render({ keepScroll: false });
  window.scrollTo(0, back ?? 0);
  if (isWeb() && !opts.fromUrl) syncUrl();
}

// ---------- zīmēšana ----------
/** Ja autors raksta laukā vai skatās video — pārzīmē vēlāk, lai nepazūd darbs. */
export function requestRender() {
  const a = document.activeElement;
  const typing = a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT');
  const playing = [...document.querySelectorAll('video, audio')].some((v) => !v.paused);
  // telefona paša pilnekrāns (K8): pārzīmēšana video izņemtu no lapas un pilnekrāns aizvērtos
  const nativeFs = [...document.querySelectorAll('video')].some((v) => v.webkitDisplayingFullscreen);
  if (typing || playing || nativeFs || document.fullscreenElement) {
    state.pendingRender = true;
    return;
  }
  render();
}
document.addEventListener('focusout', () => setTimeout(() => { if (state.pendingRender) requestRender(); }, 50));
// Izejot no pilnekrāna — atliktā pārzīmēšana (piem. pilnekrānā pievienoti komentāri)
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && state.pendingRender) setTimeout(requestRender, 0); });
document.addEventListener('pause', () => { if (state.pendingRender) requestRender(); }, true);
document.addEventListener('webkitendfullscreen', () => { if (state.pendingRender) setTimeout(requestRender, 0); }, true);

export function render({ keepScroll = true } = {}) {
  state.pendingRender = false;
  const y = window.scrollY;
  const anchor = keepScroll && y > 0 ? scrollAnchor() : null;
  // Saglabā video pozīcijas, lai pārzīmēšana tās neatiestata
  const times = {};
  document.querySelectorAll('video[data-key]').forEach((v) => { times[v.dataset.key] = v.currentTime; });

  const app = document.getElementById('app');
  const main = h('main', { class: 'page' });
  let view;
  switch (state.view) {
    case 'start': view = renderStart(); break;
    case 'bootstrap': view = renderBootstrap(); break;
    case 'ievade': view = renderIevade(); break;
    case 'setlist': view = renderSetlist(); break;
    case 'cue': view = renderCuePage(); break;
    case 'storyboard': view = renderStoryboard(); break;
    case 'videotiem': view = renderVideotiem(); break;
    case 'klientam': view = renderKlientam(); break;
    case 'iestatijumi': view = renderSettings(); break;
    case 'webError': view = h('div', { class: 'container' }, h('p', { class: 'ui-muted' }, state.webError || 'Neizdevās ielādēt projektu.')); break;
    default: view = renderPlaceholder();
  }
  main.appendChild(view);
  app.replaceChildren(...[brandRow(), (state.root || state.draft) && !['start', 'bootstrap', 'webError'].includes(state.view) ? topBar() : null, isWeb() ? null : pubStrip(), main, creditRow(), toastHost].filter(Boolean));

  // 0.9.2: parasti tas pats video elements (player.js to nepārveido) — pozīcija jau ir; jaunam video — pēc metadatiem
  // un vēlreiz, kad var atskaņot (Safari "#t=" var pārrakstīt pirmo atjaunošanu)
  document.querySelectorAll('video[data-key]').forEach((v) => {
    const t = times[v.dataset.key];
    if (!t || v.readyState >= 1) return;
    v.addEventListener('loadedmetadata', () => { v.currentTime = t; }, { once: true });
    v.addEventListener('canplay', () => { if (Math.abs(v.currentTime - t) > 0.1 && v.paused) v.currentTime = t; }, { once: true });
  });
  if (keepScroll) {
    window.scrollTo(0, y);
    const at = anchor && document.querySelector(anchor.sel);
    if (at) window.scrollBy(0, at.getBoundingClientRect().top - anchor.top);
  }
}

/**
 * K6 (0.9.9): pārzīmējot paliek uz vietas tas, uz ko skatās, arī ja virs tā kaut kas pienāk klāt vai pazūd
 * (piem. paziņojums "Ir jaunāka versija"). Enkurs — redzamais bloks ar data-anchor, kas sākas vistuvāk loga augšai.
 */
function scrollAnchor() {
  let best = null;
  for (const el of document.querySelectorAll('[data-anchor]')) {
    const r = el.getBoundingClientRect();
    if (r.bottom <= 60 || r.top >= window.innerHeight) continue;
    if (!best || Math.abs(r.top) < Math.abs(best.top)) best = { sel: `[data-anchor="${CSS.escape(el.dataset.anchor)}"]`, top: r.top };
  }
  return best;
}

/** Zīmola rinda: logo pa kreisi (0.9.5: Cuerator vai savs no Iestatījumiem), vidū nosaukums, pa labi — Iestatījumi (zobrats). */
function brandRow() {
  const custom = logoUrl();
  const src = custom || new URL(DEFAULT_LOGO.src, import.meta.url).href;
  return h('div', { class: 'brand' },
    h('button', { class: 'brand__logo', type: 'button', onClick: isWeb() ? null : goHome, 'aria-label': 'Sākums', title: isWeb() ? null : 'Sākums', style: isWeb() ? { cursor: 'default' } : null },
      h('img', { src, alt: custom ? 'Logo' : DEFAULT_LOGO.alt, width: 64, height: 64, 'data-logo': custom ? 'custom' : 'cuerator', style: custom ? { objectFit: 'contain' } : null })),
    h('span', { class: 'brand__name' }, 'Cuerator'),
    isWeb() || isClient() ? h('span') : h('div', { class: 'brand__actions' },
      h('button', {
        class: `ui-btn ui-btn--sm ui-btn--icon ${state.view === 'iestatijumi' ? '' : 'ui-btn--ghost'}`, type: 'button', title: 'Iestatījumi',
        'aria-label': 'Iestatījumi', 'aria-pressed': String(state.view === 'iestatijumi'), 'data-settings': '', onClick: () => openSettings(),
      }, icon('gear')),
      state.settings && !state.settings.saved ? h('span', { class: 'brand__dot', title: 'Iestatījumi: ieraksti savu vārdu' })
        : updateAvailable() ? h('span', { class: 'brand__dot brand__dot--update', 'data-update-dot': '', title: `Pieejama jauna versija ${state.update.last.manifest.version} — Iestatījumi → Atjauninājumi` }) : null));
}

/** 0.9.6 (ideja 11): pieejams atjauninājums (koda pakete vai visa lietotne) — atzīme pie zobrata. */
export function updateAvailable() {
  const u = state.update;
  return !!(u && u.last && (u.last.status === 'code' || u.last.status === 'app') && !(u.installed && u.installed.version === u.last.manifest.version));
}
async function loadUpdate() {
  if (isWeb()) return;
  try { state.update = await call('update:status'); } catch { state.update = null; }
}
if (!isWeb() && api && api.on) {
  api.on('update:status', (u) => {
    const before = updateAvailable();
    state.update = u;
    if (state.view === 'iestatijumi' || before !== updateAvailable()) requestRender();
  });
}

/** Iestatījumi — no jebkura skata; "Atpakaļ" atgriež turp, no kurienes atnāca. */
export function openSettings() {
  if (state.view === 'iestatijumi') { closeSettings(); return; }
  state.settingsReturn = state.view;
  navigate('iestatijumi');
}
export function closeSettings() {
  const back = state.settingsReturn && state.settingsReturn !== 'iestatijumi' ? state.settingsReturn : (state.root || state.draft ? 'setlist' : 'start');
  state.settingsReturn = null;
  navigate(back);
}

/**
 * 0.9.3: kājene rīkā un klienta lapā — "Tool Cuerated by -8 www.minus8.lv" (rīka autors; paliek arī publiskajā kodā, -8 2026-12-17). Saite rīkā atveras ārējā pārlūkā
 * (shell.openExternal), klienta lapā — jaunā cilnē.
 */
function creditRow() {
  return h('footer', { class: 'credit' }, 'Tool Cuerated by -8 ',
    h('a', {
      class: 'credit__link', href: CREDIT_URL, target: '_blank', rel: 'noopener',
      onClick: isWeb() ? null : (e) => { e.preventDefault(); call('shell:external', CREDIT_URL).catch((err) => toast(err.message, 'danger')); },
    }, 'www.minus8.lv'));
}

/**
 * Klienta skata priekšskatījums (0.6, klientu daļas pamati): tas pats interfeiss, bet tikai tas, ko redzēs klients —
 * Setlist un Storyboard, numura video; bez Projekta datiem, Videotiem, failu ceļiem, iekšējiem komentāriem un statusiem.
 */
export const isClient = () => !!state.clientView;
export function setClientView(on) {
  state.clientView = !!on;
  if (on) {
    state.preClientView = state.view;
    if (['ievade', 'videotiem', 'klientam'].includes(state.view)) state.view = 'setlist';
  } else if (state.preClientView) { state.view = state.preClientView; state.preClientView = null; }
  state.healthOpen = false;
  render();
  window.scrollTo(0, 0);
}
/** Klientam rādāmais statuss (autora "Procesā" klients neredz). 0.8: ar klienta apstiprinājumu. */
export function clientStatus(cueId) {
  const s = state.scan && state.scan.cues[cueId];
  const has = s && (s.active.build || s.active.stage);
  if (!has) return { label: 'Vēl nav video', tone: 'neutral' };
  const a = (state.approvals || {})[cueId];
  const cur = {};
  for (const r of ['build', 'stage']) if (s.active[r]) cur[r] = s.active[r].version || 1;
  const changed = a && Object.entries(cur).some(([r, v]) => a.versions && a.versions[r] != null && v > a.versions[r]);
  if (a && !changed) return a.state === 'approved' ? { label: 'Apstiprināts', tone: 'success' } : { label: 'Vajag labojumus', tone: 'warning' };
  return { label: changed ? 'Jauna versija' : 'Gaida apstiprinājumu', tone: changed ? 'accent' : 'neutral' };
}

/** Koncertam un nezināmam tipam — "Setlist"; tikai izrādei/operai — "Cue list". */
export function typeLabel(data = state.data) {
  const t = data && data.project && data.project.type;
  return t === 'izrade' || t === 'opera' ? 'Cue list' : 'Setlist';
}

function topBar() {
  const tabs = isClient() ? [['setlist', typeLabel()], ['storyboard', 'Storyboard']] : [
    ['ievade', 'Projekta dati'], ['setlist', typeLabel()], ['storyboard', 'Storyboard'], ['klientam', 'Klientam'], ['videotiem', 'Videotiem'],
  ];
  // 0.8: Setlist cilnei — ciāns jauno klienta komentāru skaits
  const newTotal = isClient() || !state.data ? 0 : Object.keys(state.data.cues).reduce((a, id) => a + newCount(id), 0);
  const cur = state.view === 'cue' ? state.returnTo?.view || 'setlist' : state.view;
  const issues = state.scan ? healthIssues(state) : [];
  if (isWeb()) {
    return h('header', { class: 'ui-topbar topbar' },
      h('div', { class: 'ellipsis', style: { justifySelf: 'start', fontWeight: 500 } }, state.data.project.title),
      h('nav', { class: 'ui-tabs', role: 'tablist', 'aria-label': 'Skats' }, tabs.map(([id, label]) => h('button', {
        class: 'ui-tab', role: 'tab', 'aria-selected': String(cur === id), type: 'button', onClick: () => navigate(id),
      }, label))),
      h('div', { class: 'ui-topbar__actions', style: { justifySelf: 'end' } },
        btn('', async () => { try { await loadComments(); render(); toast('Atjaunināts'); } catch (e) { toast(e.message, 'danger'); } }, { kind: 'ghost', size: 'sm', iconName: 'refresh', title: 'Ielādēt jaunākos komentārus' })));
  }
  return h('header', { class: 'ui-topbar topbar' },
    projectsMenu(),
    h('nav', { class: 'ui-tabs', role: 'tablist', 'aria-label': 'Skats' },
      tabs.map(([id, label]) => {
        const soon = false;
        const off = state.draft && id !== 'ievade';
        return h('button', {
          class: 'ui-tab', role: 'tab', 'aria-selected': String(cur === id), type: 'button',
          title: soon ? 'Nākamajā prototipa solī' : off ? 'Pieejams pēc mapju struktūras izveides' : null, disabled: off,
          style: off ? { opacity: 0.45, cursor: 'default' } : null,
          onClick: () => navigate(id),
        }, label, id === 'setlist' && newTotal ? h('span', { class: 'cnt cnt--new cnt--tab', title: `${newTotal} jauni klienta komentāri` }, String(newTotal)) : null);
      })),
    isClient() ? h('div', { class: 'ui-topbar__actions', style: { justifySelf: 'end' } },
      badge('Klienta skats — priekšskatījums', 'accent'),
      h('button', { class: 'ui-btn ui-btn--sm', type: 'button', title: 'Atpakaļ uz autora skatu', onClick: () => setClientView(false) }, icon('x'), 'Iziet'))
    : h('div', { class: 'ui-topbar__actions', style: { justifySelf: 'end', position: 'relative' } },
      state.draft ? badge('Melnraksts — mapes vēl nav', 'warning') : null,
      state.draft ? null : h('button', { class: 'ui-btn ui-btn--ghost', type: 'button', 'aria-expanded': String(state.healthOpen), onClick: () => { state.healthOpen = !state.healthOpen; render(); } },
        badge(issues.length ? `Veselība · ${issues.length}` : 'Veselība · kārtībā', issues.length ? 'warning' : 'success')),
      state.healthOpen ? healthPanel(issues) : null));
}

// ---------- "Projekti ▾": nesen atvērtie, atvērt citu, jauns ----------
function projectsMenu() {
  const open = state.projectsOpen;
  const cur = state.data && state.data.project.title;
  return h('div', { style: { justifySelf: 'start', position: 'relative' } },
    h('button', {
      class: 'ui-btn ui-btn--ghost', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': String(!!open),
      title: 'Pārslēgt projektu: nesen atvērtie, atvērt citu, jauns projekts',
      onClick: async () => {
        if (!open) { try { state.recent = await call('recent:list'); state.hasDraft = !!(await call('draft:load')); } catch { /* nav kritiski */ } }
        state.projectsOpen = !open; state.healthOpen = false; render();
      },
    }, icon('folder'), h('span', null, 'Projekti'), icon('chevronDown')),
    open ? h('div', { class: 'popover', role: 'menu', style: { left: 0, top: '40px', width: '360px' } },
      cur ? h('div', { class: 'popover__head' }, h('span', { class: 'ui-overline ellipsis' }, `Atvērts: ${cur}`)) : null,
      state.recent.filter((r) => r.root !== state.root).length ? [
        h('div', { class: 'popover__head' }, h('span', { class: 'ui-overline' }, 'Nesen atvērti')),
        state.recent.filter((r) => r.root !== state.root).slice(0, 8).map((r) => h('button', {
          class: 'popover__opt', type: 'button', role: 'menuitem', title: r.root,
          onClick: async () => { state.projectsOpen = false; await flushSave(); openProject(r.root); },
        }, h('span', { class: 'ellipsis' }, r.title || r.root.split('/').pop()))),
      ] : null,
      h('div', { class: 'popover__sep' }),
      h('button', {
        class: 'popover__opt', type: 'button', role: 'menuitem',
        onClick: async () => { state.projectsOpen = false; render(); await flushSave(); const p = await call('project:choose'); if (p) openProject(p); },
      }, h('span', null, 'Atvērt citu…')),
      h('button', {
        class: 'popover__opt', type: 'button', role: 'menuitem',
        onClick: async () => { state.projectsOpen = false; try { await newDraft(); } catch (e) { toast(e.message, 'danger'); } },
      }, h('span', null, 'Jauns projekts'), icon('plus')),
      state.hasDraft && !state.draft ? h('button', {
        class: 'popover__opt', type: 'button', role: 'menuitem',
        onClick: async () => { state.projectsOpen = false; try { await newDraft({ resume: true }); } catch (e) { toast(e.message, 'danger'); } },
      }, h('span', null, 'Turpināt melnrakstu')) : null) : null);
}

function healthPanel(issues) {
  return h('div', { class: 'popover', style: { right: 0, top: '40px', width: '440px' }, role: 'dialog', 'aria-label': 'Veselības pārbaude' },
    h('div', { class: 'popover__head' }, h('span', { class: 'ui-overline' }, 'Veselības pārbaude'), h('span', { style: { flex: 1 } }),
      btn('', () => { state.healthOpen = false; render(); }, { kind: 'ghost', size: 'sm', iconName: 'x', title: 'Aizvērt' })),
    issues.length
      ? issues.map((it) => h('div', { class: 'health-item' },
        badge(it.label, it.tone || 'warning'),
        h('p', { style: { margin: 0 } }, it.text),
        it.action ? h('div', null, btn(it.action.label, () => { state.healthOpen = false; it.action.run(); }, { size: 'sm' })) : null))
      : h('p', { class: 'ui-muted', style: { margin: 0, padding: 'var(--space-3)' } }, 'Viss kārtībā: faili atrasti, ilgumi sakrīt.'));
}

function renderPlaceholder() {
  return h('div', { class: 'container' }, h('p', { class: 'ui-muted' }, 'Šis skats būs nākamajā prototipa solī.'));
}

// ---------- paziņojumi ----------
const toastHost = h('div', { class: 'toasts', 'aria-live': 'polite' });
export function toast(text, tone = '') {
  const el = h('div', { class: `toast ${tone ? 'toast--' + tone : ''}` }, text);
  toastHost.appendChild(el);
  setTimeout(() => el.remove(), tone === 'danger' ? 7000 : 3500);
}
/** Paziņojums, kas paliek, līdz to aizver vai uzklikšķina (0.8: jauni klienta komentāri). */
export function notify(text, { action = null, onClick = null } = {}) {
  toastHost.querySelectorAll('.toast--notify').forEach((x) => x.remove()); // viens vienlaikus — jaunākais
  const close = () => el.remove();
  const el = h('div', { class: 'toast toast--client toast--notify', role: 'status' },
    h('span', { class: 'toast__text' }, text),
    action && onClick ? h('button', { class: 'ui-btn ui-btn--sm', type: 'button', onClick: () => { close(); onClick(); } }, action) : null,
    h('button', { class: 'ui-btn ui-btn--sm ui-btn--ghost ui-btn--icon', type: 'button', 'aria-label': 'Aizvērt', title: 'Aizvērt', onClick: close }, icon('x')));
  toastHost.appendChild(el);
}

// ---------- īsinājumtaustiņi ----------
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && (state.healthOpen || state.projectsOpen)) { state.healthOpen = false; state.projectsOpen = false; render(); }
});
document.addEventListener('mousedown', (e) => {
  if (state.projectsOpen && !e.target.closest('.topbar > div:first-child')) { state.projectsOpen = false; render(); }
});
api.on('menu:rescan', () => rescan({ quiet: false }));
api.on('menu:home', () => goHome());

export async function goHome() {
  await flushSave();
  await loadSettings();
  try {
    state.recent = await call('recent:list');
    state.hasDraft = !!(await call('draft:load'));
  } catch { /* nav kritiski */ }
  state.view = 'start';
  render();
}

// ---------- references no starpliktuves (⌘V uz atvērta numura) ----------
document.addEventListener('paste', async (e) => {
  const a = document.activeElement;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return;
  const cueId = state.view === 'cue' ? state.cuePage : state.view === 'setlist' ? state.expanded : null;
  if (!cueId || !state.root || isWeb()) return;
  e.preventDefault();
  const files = [...(e.clipboardData?.files || [])].map((f) => api.pathForFile(f)).filter(Boolean);
  try {
    await flushSave();
    if (files.length) {
      const r = await call('cue:drop', state.root, state.data, cueId, files, { target: 'references' }); // 0.9.4: ⌘V ar kopētu failu → references/
      dropReport(r);
    } else {
      await call('cue:pasteIdea', state.root, state.data, cueId);
      toast('Reference pievienota numuram');
    }
    rescan();
  } catch (err) { toast(err.message, 'danger'); }
});

/** 0.9.7: nokopētā audio loma un versija (fails paliek ar oriģinālo nosaukumu) → project.json. Izsauc pirms rescan(). */
export function applyPins(r) {
  const pins = (r.done || []).map((x) => x.pin).filter(Boolean);
  for (const p of pins) {
    const c = state.data.cues[p.cue];
    if (c) (c.pinnedFiles = c.pinnedFiles || {})[p.rel] = { role: p.role, version: p.version };
  }
  if (pins.length) saveSoon();
}

export function dropReport(r) {
  applyPins(r);
  const parts = [];
  if (r.done.length) parts.push(`Pievienoti ${r.done.length}`);
  if (r.skipped && r.skipped.length) parts.push(`${r.skipped.length} jau bija projektā — izlaisti`);
  if (r.refused && r.refused.length) parts.push(`${r.refused.length} nav bilde/audio/video — ievelc Projekta datos`);
  if (r.errors && r.errors.length) parts.push(`Kļūdas: ${r.errors.map((x) => x.name).join(', ')}`);
  toast(parts.join(' · ') || 'Nekas netika pievienots', r.errors && r.errors.length ? 'danger' : '');
}

// ---------- starts ----------
(async function boot() {
  if (isWeb()) {
    document.documentElement.classList.add('is-web'); // telefona izkārtojums (app.css) — tikai klienta lapai
    try {
      const r = await call('web:load');
      state.data = r.data; state.scan = r.scan; state.comments = r.comments || []; state.approvals = r.approvals || {};
      state.webLogo = r.logo || null; // 0.9.5: publicētāja logo
      state.root = 'web'; state.clientView = true; state.view = 'setlist';
      document.title = `${r.data.project.title} — Cuerator`;
      history.resetHistory(state.data);
      startPolling(); // 0.9.2: komentāri (arī -8 izmaiņas) — ik ~30 s un atgriežoties cilnē
      if (startLinks()) return; // 0.9.9: saite uz konkrētu numuru (…/#Saule) — skatu jau uzzīmējis navigate()
    } catch (e) { state.view = 'webError'; state.webError = `Neizdevās ielādēt projektu (${e.message}).`; }
    render();
    return;
  }
  await loadSettings();
  try {
    state.recent = await call('recent:list');
    state.hasDraft = !!(await call('draft:load'));
    const info = await call('app:info');
    state.bins = info.bins;
    state.appInfo = info;
  } catch { /* nav kritiski */ }
  await loadUpdate();
  render();
  // 0.9.6: saskarne ielādējusies → ielādētājs jauno koda versiju atzīmē kā derīgu (pārbaudes režīms beidzas)
  call('app:ready').catch(() => {});
  const n = state.update && state.update.notice;
  if (n && n.text) notify(n.text, { action: 'Iestatījumi', onClick: () => openSettings() });
})();
