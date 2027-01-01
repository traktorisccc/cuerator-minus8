// Komentāri ar taimkodu: viens saraksts numuram (kopīgs build un stage). Glabājas komentari/<autors>.jsonl (tikai pievieno).
// 0.8 (kā Frame.io, -8 lēmums 2026-12-03): komentāram ○ → ✓ (izdarīts; vēlreiz — atsaukt) · Atbildēt · Dzēst.
// Komentārs tiek piesaistīts kadram, ko rāda atskaņotājs brīdī, kad spied "Pievienot" — taimkoda lodziņa nav.
// Klienta jaunie komentāri: "redzētie" id glabājas project.json (clientSeen); klients apstiprina visu numuru.
// 0.9.2: sūtīšana droša — teksts paliek laukā līdz saglabāšanai, "Sūta…", kļūda pie paša lauka ar "Mēģināt vēlreiz";
// rīkā ar "Rādīt izdarītos" redzami arī izdzēstie (sarkana svītra, "izdzēsts", "Atjaunot"); viens marķieris kadram;
// klienta lapa komentārus pārlādē pati (ik ~30 s un atgriežoties cilnē).
import { ver, h, icon, badge, btn, fmtTC, fmtDate, fmtDateTime, isSubmitKey, autoGrow, ENTER_HINT, TOUCH } from './dom.js';
import { state, call, render, requestRender, toast, saveSoon, me, authorName, isClient, isWeb } from './app.js';

const live = (c) => c.state !== 'hidden';
const isOpen = (c) => c.state === 'open';
const isDone = (c) => c.state === 'done';
import { isMulti } from './screens.js';

const ROLE_SHORT = { build: 'build', stage: 'stage' };
const isClientC = (c) => c.author === 'klients';
// 0.9.6 (ideja 13): komentāri pie referencēm (skicēm) — role 'ref', file = oriģinālais references/… ceļš (arī klienta lapā,
// caur origRel). Katrai referencei savs saraksts; build/stage sarakstā un AE marķieros tie neparādās.
export const isRefC = (c) => c.role === 'ref';
/** Reference faila atslēga komentāriem: oriģinālais rel (klienta lapā web kopijai — origRel). */
export const refKey = (file) => (file && (file.origRel || file.rel)) || '';
const isRefFile = (file) => !!file && file.role === 'ref';
/** Saraksta / atlases atslēga: numurs (video) vai numurs + reference. */
const listKey = (cueId, file) => (isRefFile(file) ? `${cueId}:ref:${refKey(file)}` : cueId);
/** Fails, pie kura komentārs rakstīts, šis ir? (arī pēc pārvietošanas — origRel) */
const onFile = (c, file) => !!file && (isRefFile(file) ? c.file === refKey(file) : (c.file === file.rel || (file.origRel && c.file === file.origRel)
  // klienta komentāri rakstīti pie web kopijas — tā pati loma un versija (0.7)
  || (isClientC(c) && c.role === file.role && Number(c.version) === Number(file.version))));

// ---------- ielāde ----------
/** Komentāri + klienta apstiprinājumi (no diska Cuerator; no servera web skatītājā). */
let loadSeq = 0;
let appliedSeq = 0;
export async function loadComments() {
  const my = ++loadSeq;
  const r = await call('comments:loadAll', state.root);
  // 0.9.2: vecāks pieprasījums (piem. automātiskā pārlāde, kas sākās pirms komentāra pievienošanas) atbildēja vēlāk —
  // tā rezultāts jaunāko nepārraksta (citādi tikko pievienotais komentārs uz brīdi pazustu)
  if (my < appliedSeq) return state.comments;
  appliedSeq = my;
  state.comments = r.comments || [];
  state.approvals = r.approvals || {};
  // Pirmā reize ar 0.8: līdz šim ievilktie klienta komentāri skaitās redzēti (citādi visi būtu "jauni")
  if (state.data && !isWeb() && !state.draft && !Array.isArray(state.data.clientSeen)) {
    state.data.clientSeen = allClientItems().map((x) => x.id);
    saveSoon();
  }
  return state.comments;
}

// ---------- jaunie klienta komentāri (0.8) ----------
/** Klienta notikumi numuram: komentāri, atbildes un apstiprinājums (katram savs id). cueId null — visi. */
function allClientItems(cueId = null) {
  const out = [];
  for (const c of state.comments || []) {
    if ((cueId && c.cue !== cueId) || !live(c)) continue;
    if (isClientC(c)) out.push({ id: c.id, cue: c.cue, kind: 'comment' });
    for (const r of c.replies || []) if (r.author === 'klients' && r.id) out.push({ id: r.id, cue: c.cue, kind: 'reply' });
  }
  for (const [cue, a] of Object.entries(state.approvals || {})) {
    if ((!cueId || cue === cueId) && a.author === 'klients' && a.id) out.push({ id: a.id, cue, kind: 'approval' });
  }
  return out;
}
const seenSet = () => new Set((state.data && state.data.clientSeen) || []);

/** Vēl neapskatītie klienta notikumi (tikai Cuerator; klienta skatā — nekad). */
export function newItems(cueId = null) {
  if (isWeb() || isClient() || !state.data || !Array.isArray(state.data.clientSeen)) return [];
  const seen = seenSet();
  return allClientItems(cueId).filter((x) => !seen.has(x.id));
}
export const newCount = (cueId) => newItems(cueId).length;

/** Atverot numuru: jaunie → redzēti (project.json); šajā sesijā tie vēl rāda birku "jauns". */
export function markSeen(cueId) {
  const ids = newItems(cueId).map((x) => x.id);
  if (!ids.length) return;
  state.ui.fresh = { ...(state.ui.fresh || {}), ...Object.fromEntries(ids.map((id) => [id, true])) };
  state.data.clientSeen = [...state.data.clientSeen, ...ids];
  saveSoon();
}
/** Birka "jauns": vēl neapskatīts vai apskatīts tikai tagad. */
function isFresh(id) {
  if (isWeb() || isClient()) return false;
  return !!(state.ui.fresh || {})[id] || (Array.isArray(state.data.clientSeen) && !seenSet().has(id));
}
const newTag = () => h('span', { class: 'tag-new' }, 'jauns');

/** Paziņojuma teksts: "9 jauni klienta komentāri: 1. All We Ever Had (4) · 3. Vējš (2)" + pirmais numurs. */
export function newSummary(order, numbers) {
  const items = newItems();
  if (!items.length) return null;
  const by = {};
  for (const x of items) (by[x.cue] = by[x.cue] || []).push(x);
  const cues = order.filter((id) => by[id]);
  const appr = items.filter((x) => x.kind === 'approval').map((x) => state.approvals[x.cue]);
  const nC = items.length - appr.length;
  const parts = [];
  if (nC) parts.push(`${nC} ${nC === 1 ? 'jauns klienta komentārs' : 'jauni klienta komentāri'}`);
  const ok = appr.filter((a) => a.state === 'approved').length;
  const ch = appr.length - ok;
  if (ok) parts.push(`${ok} ${ok === 1 ? 'numurs apstiprināts' : 'numuri apstiprināti'}`);
  if (ch) parts.push(`${ch} ${ch === 1 ? 'numuram vajag labojumus' : 'numuriem vajag labojumus'}`);
  const list = cues.slice(0, 4).map((id) => `${numbers[id]}. ${state.data.cues[id].title} (${by[id].length})`).join(' · ') + (cues.length > 4 ? ' · …' : '');
  return { text: `${parts.join(', ')}: ${list}`, first: cues[0] || null, n: items.length };
}

// ---------- apstiprinājums (klients — visam numuram) ----------
const activeVersions = (cueId) => {
  const s = state.scan && state.scan.cues[cueId];
  const v = {};
  for (const r of ['build', 'stage']) if (s && s.active[r]) v[r] = s.active[r].version || 1;
  return v;
};
/** Klienta apstiprinājums numuram + vai kopš tā ir jaunāka versija (changed). */
export function approvalOf(cueId) {
  const a = (state.approvals || {})[cueId];
  if (!a) return null;
  const cur = activeVersions(cueId);
  const changed = Object.entries(cur).some(([r, v]) => a.versions && a.versions[r] != null && v > a.versions[r]);
  return { ...a, changed };
}
/** Setlist rindā: "✓ klients" / "↺ labojumi" (+ "mainījies"). */
export function approvalChip(cueId) {
  const a = approvalOf(cueId);
  if (!a) return null;
  const ok = a.state === 'approved';
  return h('span', { class: `ap-chip ${ok ? 'is-ok' : 'is-changes'}${a.changed ? ' is-stale' : ''}`,
    title: `${ok ? 'Klients apstiprināja' : 'Klients prasa labojumus'} ${fmtDateTime(Date.parse(a.at))}${a.changed ? ' — kopš tā ir jaunāka versija' : ''}` },
  ok ? '✓ klients' : '↺ labojumi', a.changed ? h('span', { class: 'ap-chip__stale' }, ' · mainījies') : null);
}

/** Klienta skatā: "✓ Apstiprināt" / "Vajag labojumus" visam numuram. */
export function approvalBar(cueId) {
  const a = approvalOf(cueId);
  const has = Object.keys(activeVersions(cueId)).length;
  if (!has) return null;
  const preview = isClient() && !isWeb();
  const set = (st) => {
    if (preview) { toast('Priekšskatījumā apstiprināt nevar — klients to darīs publicētajā saitē.'); return; }
    addQuiet({ type: 'approval', cue: cueId, state: st, versions: activeVersions(cueId) });
  };
  const cur = a && !a.changed ? a.state : null;
  return h('div', { class: 'ap-bar' },
    h('span', { class: 'ui-muted small' },
      !a ? 'Vai šis numurs ir gatavs?'
        : a.changed ? `Kopš ${a.state === 'approved' ? 'apstiprināšanas' : 'labojumu lūguma'} (${fmtDate(Date.parse(a.at))}) ir jauna versija — apskati un apstiprini vēlreiz.`
          : a.state === 'approved' ? `Tu apstiprināji ${fmtDateTime(Date.parse(a.at))}.` : `Tu prasīji labojumus ${fmtDateTime(Date.parse(a.at))}.`),
    h('span', { style: { flex: 1 } }),
    h('button', { class: `ui-btn ui-btn--sm ${cur === 'approved' ? 'ap-btn--on-ok' : ''}`, type: 'button', 'aria-pressed': String(cur === 'approved'), onClick: () => set('approved') }, icon('check'), 'Apstiprināt'),
    h('button', { class: `ui-btn ui-btn--sm ${cur === 'changes' ? 'ap-btn--on-ch' : ''}`, type: 'button', 'aria-pressed': String(cur === 'changes'), onClick: () => set('changes') }, 'Vajag labojumus'));
}

// ---------- saraksti un skaitļi ----------
/**
 * 0.5 (autora lēmums 2026-12-01): komentārs pieder numuram + taimkodam, nevis lomai — build un stage ir viena garuma,
 * tāpēc komentārs redzams abu video taimlainos un vienā sarakstā. Pie komentāra — kur rakstīts ("build v5").
 */
export function cueComments(cueId, ref = null) {
  // Klienta skatā (web un priekšskatījums) — tikai klienta komentāri; autora iekšējie klientam nav redzami (0.7)
  const f = isClient() ? 'klients' : ((state.ui.cmtFilter || {})[cueId] || 'all');
  return (state.comments || []).filter((c) => c.cue === cueId && live(c) && inScope(c, ref) && (f === 'all' || c.author === f));
}
/** 0.9.6: ref null — video komentāri (build/stage); ref — vienas references komentāri. */
const inScope = (c, ref) => (ref ? isRefC(c) && c.file === ref : !isRefC(c));
/** 0.9.6: neatrisinātie vienai referencei (miniatūras skaitlim). */
export function refOpenCount(cueId, rel) {
  return (state.comments || []).filter((c) => c.cue === cueId && c.state === 'open' && isRefC(c) && c.file === rel && (!isClient() || isClientC(c))).length;
}
/** 0.9.6: komentāri pie referencēm, kuru rīkā vairs nav (noņemtas no rīka vai fails pazudis) — nezūd. */
export function orphanRefComments(cueId, rels) {
  const have = new Set(rels);
  return (state.comments || []).filter((c) => c.cue === cueId && isRefC(c) && c.state !== 'hidden' && !have.has(c.file));
}

/** Neatrisināto (bez ✓) skaits numuram (Setlist, Storyboard). */
export function openCount(cueId) {
  return (state.comments || []).filter((c) => c.cue === cueId && c.state === 'open').length;
}

/** Setlist / Storyboard: ciāns — jauni klienta; citādi pelēks ar apmali — neatrisinātie. */
export function countChip(cueId) {
  if (isClient()) return null;
  const n = newCount(cueId);
  if (n) return h('span', { class: 'cnt cnt--new', title: `${n} jauni klienta komentāri — pazūd, kad atver numuru` }, String(n));
  const o = openCount(cueId);
  return o ? h('span', { class: 'cnt cnt--open', title: `${o} neatrisināti komentāri (bez ✓)` }, String(o)) : null;
}

/** Kur rakstīts: "build v5". */
export function whereLabel(c) {
  if (isRefC(c)) return isClient() ? 'skice' : 'reference';
  // vairāki ekrāni: "build MAIN v5" (klients ekrānus neizšķir)
  const s = !isClient() && isMulti() && state.scan && state.scan.cues[c.cue];
  const f = s && c.file ? Object.values(s.roles).flat().find((x) => x.rel === c.file || x.origRel === c.file) : null;
  return `${ROLE_SHORT[c.role] || c.role || ''}${f && f.screenName ? ` ${f.screenName}` : ''} ${ver(c.version || 1)}`.trim();
}

let afterAdd = null; // pilnekrānā: atjaunināt atzīmes vietā (pārzīmēšana izietu no pilnekrāna)

/**
 * Viens notikums → serveris (klienta skatā) / disks (rīkā). 0.9.2: kļūdu izmet (komentāra lauks to rāda pie sevis un teksts
 * paliek); onSaved(e) — uzreiz pēc saglabāšanas, pirms pārzīmēšanas (lauka iztukšošanai). Ja pēc saglabāšanas sarakstu
 * ielādēt neizdodas (tīkls), saglabātais notikums tiek pievienots uz vietas — tas jau ir serverī.
 */
async function addEvent(event, { onSaved = null } = {}) {
  if (isClient() && !isWeb()) { toast('Priekšskatījumā komentēt nevar — klients komentēs publicētajā saitē.'); return null; }
  const saved = await call('comments:add', state.root, me().id, event);
  if (onSaved) onSaved(saved);
  try { await loadComments(); } catch { mergeLocal(saved); }
  refreshAfterChange();
  return saved;
}
/** Pēc izmaiņas: pilnekrānā — marķieri un kartītes uz vietas (pārzīmēšana izietu no pilnekrāna); citādi — pārzīmē. */
function refreshAfterChange() {
  if (document.fullscreenElement) {
    state.pendingRender = true;
    if (afterAdd) afterAdd();
    const pl = document.fullscreenElement.player;
    if (pl && pl.refreshMarkers) pl.refreshMarkers();
  } else render();
}
/** Saglabāts, bet saraksts nav ielādēts: notikumu pievieno uz vietas (tas pats salikums, kas fold()). */
function mergeLocal(e) {
  if (!e || !e.type) return;
  const list = state.comments || [];
  if (e.type === 'comment' && e.id && !list.some((c) => c.id === e.id)) state.comments = [...list, { ...e, state: 'open', doneBy: null, doneAt: null, replies: [], history: [] }];
  else if (e.type === 'reply') { const c = list.find((x) => x.id === e.replyTo); if (c && !c.replies.some((x) => x.id === e.id)) c.replies = [...c.replies, { id: e.id, text: e.text, author: e.author, at: e.at }]; }
  else if (e.type === 'state') {
    const c = list.find((x) => x.id === e.comment);
    if (c) {
      c.state = e.state === 'hidden' ? 'hidden' : e.state === 'open' ? 'open' : 'done';
      if (c.state === 'done') { c.doneBy = e.author; c.doneAt = e.at; } else if (c.state === 'open') { c.doneBy = null; c.doneAt = null; }
      c.history = [...(c.history || []), { state: c.state, author: e.author, at: e.at }];
    }
  } else if (e.type === 'approval') state.approvals = { ...(state.approvals || {}), [e.cue]: { id: e.id || null, state: e.state, versions: e.versions || {}, at: e.at, author: e.author } };
}
/** ○/✓, dzēst, atjaunot, apstiprinājums: kļūda — paziņojums (te nav teksta, ko pazaudēt). */
async function addQuiet(event) {
  try { return await addEvent(event); } catch (err) { toast(`Neizdevās: ${err.message}`, 'danger'); return null; }
}

export function setState(c, st) { return addQuiet({ type: 'state', comment: c.id, state: st }); }

/** Jauns komentārs no atskaņotāja (arī pilnekrānā). t — kadrs brīdī, kad spiests "Pievienot". Kļūdu izmet (0.9.2). */
export function addComment(cueId, role, file, fps, tIn, tOut, text, opts = {}) {
  const ev = { type: 'comment', cue: cueId, role, file: file.origRel || file.rel, version: file.version || 1, fps, tcIn: Math.round(tIn * fps), text, visibility: isWeb() ? 'client' : 'internal' };
  if (tOut != null && tOut > tIn) ev.tcOut = Math.round(tOut * fps); // 0.8: jauni diapazonu neveido; vecie rādās kā līdz šim
  return addEvent(ev, opts);
}

// ---------- 0.9.2: klienta lapa komentārus pārlādē pati ----------
let polling = false;
let lastPoll = 0;
const commentsSig = () => JSON.stringify([(state.comments || []).map((c) => [c.id, c.state, c.text, (c.replies || []).length]), state.approvals || {}]);
/** Komentāri no servera; ja kaut kas mainījies — marķieri uz vietas un pārzīmēšana (ja raksta / atskaņo — vēlāk). */
export async function pollComments() {
  if (polling || !isWeb() || !state.root) return;
  polling = true;
  const before = commentsSig();
  try { await loadComments(); } catch { /* nav savienojuma — nākamreiz */ } finally { polling = false; lastPoll = Date.now(); }
  if (commentsSig() === before) return;
  document.querySelectorAll('.player').forEach((el) => { if (el.player && el.player.refreshMarkers) el.player.refreshMarkers(); });
  if (document.fullscreenElement) { state.pendingRender = true; return; }
  requestRender();
}
/** Klienta skatā: ik ~30 s (kamēr cilne redzama) un atgriežoties cilnē. */
export function startPolling(every = 30000) {
  if (!isWeb()) return;
  setInterval(() => { if (document.visibilityState !== 'hidden') pollComments(); }, every);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - lastPoll > 5000) pollComments(); });
  window.addEventListener('focus', () => { if (Date.now() - lastPoll > 5000) pollComments(); });
}

/** Atzīmes taimlainam: visi numura atvērtie + šajā failā rakstītie izdarītie. */
const markerShown = (cueId, file) => {
  const showDone = !!((state.ui.cmtList || {})[listKey(cueId, file)] || {}).showClosed;
  return (c) => isOpen(c) || (showDone && onFile(c, file));
};
/** Kartītes ieraksts (pilnekrānā un, pavelkot peli virs marķiera, arī ārpus tā). */
const cardItem = (c, fps) => {
  const f = c.fps || fps;
  const at = c.tcIn / f;
  return { id: c.id, t: at, text: c.text, meta: `${authorName(c.author)} · ${whereLabel(c)} · ${fmtTC(at, f)}`, state: c.state, client: isClientC(c) && !isClient() };
};
/**
 * 0.9.2: viens marķieris kadram (ja tajā 2+ komentāri — skaitlis virs tā); items — šī kadra komentāri kartītei.
 * Krāsa — pēc atvērtā (ja tāds ir), citādi izdarītā. Uzspiežot — pirmais (vai izvēlētais) šī kadra komentārs.
 */
export function markersFor(cueId, role, file, fps, onPick) {
  const sel = (state.ui.cmtSel || {})[listKey(cueId, file)];
  const at = (c) => c.tcIn / (c.fps || fps);
  const list = cueComments(cueId, isRefFile(file) ? refKey(file) : null).filter(markerShown(cueId, file)).sort((a, b) => at(a) - at(b) || String(a.at).localeCompare(String(b.at)));
  const groups = [];
  for (const c of list) {
    const key = `${Math.round(at(c) * fps)}:${c.tcOut != null ? Math.round((c.tcOut / (c.fps || fps)) * fps) : ''}`;
    let g = groups.find((x) => x.key === key);
    if (!g) groups.push((g = { key, items: [] }));
    g.items.push(c);
  }
  return groups.map(({ items }) => {
    const c0 = items.find(isOpen) || items[0];
    const other = items.every((c) => !onFile(c, file));
    const n = items.length;
    const t = at(items[0]);
    return {
      id: items[0].id, // 0.9.1: pilnekrāna kartīte atrod savu marķieri
      ids: items.map((c) => c.id),
      count: n,
      items: items.map((c) => cardItem(c, fps)),
      t, tOut: items[0].tcOut != null ? items[0].tcOut / (items[0].fps || fps) : null,
      cls: `m-${c0.state}${other ? ' m-carried' : ''}${items.some((c) => c.id === sel) ? ' m-sel' : ''}${isClientC(c0) && !isClient() ? ' m-client' : ''}`,
      label: `${fmtTC(t, items[0].fps || fps)} — ${n === 1 ? items[0].text.slice(0, 80) : `${n} komentāri`}`,
      onClick: () => onPick(items.find((c) => c.id === sel) || items[0]),
    };
  });
}

/**
 * Komentāri pilnekrānā (0.9.1 — kartīte virs sava marķiera):
 * - apturēts tieši komentāra kadrā (uzspiests marķieris vai tikko pievienots) → tikai šī kadra komentāri (arī izdarītie,
 *   ja tie redzami taimlainā);
 * - citādi (atskaņo) → atvērtie komentāri, kuru vietu atskaņošana šķērso (diapazons vai ~3 s pēc punkta).
 * [{ id, t, text, meta: "autors · versija · taimkods", state, client }]
 */
export function subtitlesAt(cueId, t, fps, { paused = false, file = null } = {}) {
  const at = (c) => c.tcIn / (c.fps || fps);
  const item = (c) => cardItem(c, fps);
  const list = cueComments(cueId, isRefFile(file) ? refKey(file) : null);
  if (paused) {
    const here = list.filter(markerShown(cueId, file)).filter((c) => Math.abs(at(c) - t) < 0.5 / (c.fps || fps));
    if (here.length) return here.map(item);
  }
  return list.filter((c) => isOpen(c)).filter((c) => {
    const a = at(c);
    const b = c.tcOut != null ? c.tcOut / (c.fps || fps) : a + 3;
    return t >= a - 0.02 && t <= b;
  }).map(item);
}

export function setAfterAdd(fn) { afterAdd = fn; }

const uiKey = (cueId, role, file = null) => (role === 'ref' ? `${cueId}:ref:${refKey(file)}` : `${cueId}:${role}`);
function inputUi(key) {
  const all = (state.ui.cmt = state.ui.cmt || {});
  return (all[key] = all[key] || { text: '', sending: false, error: null, errT: null, retry: null });
}

/** 0.9.2: zem lauka — "Sūta…" vai kļūda (sarkana) ar servera atbildi un "Mēģināt vēlreiz". */
export function sendStatus(ui) {
  if (ui.sending) return [h('span', { class: 'cmt-status__busy' }, 'Sūta…')];
  if (!ui.error) return [];
  return [
    h('span', { class: 'cmt-status__err', role: 'alert' }, `Nav nosūtīts: ${ui.error}. Teksts saglabāts laukā.`),
    ui.retry ? h('button', { class: 'ui-btn ui-btn--sm cmt-status__retry', type: 'button', onClick: () => ui.retry() }, 'Mēģināt vēlreiz') : null,
  ];
}
/** Lauka stāvoklis uz vietas (bez pārzīmēšanas — fokuss paliek); atrod lauku arī pēc pārzīmēšanas. */
function paintInput(key) {
  const box = document.querySelector(`.cmt-new[data-cmt-box="${CSS.escape(key)}"]`);
  const ui = (state.ui.cmt || {})[key];
  if (!box || !ui) return;
  const ta = box.querySelector('textarea');
  if (ta) { ta.readOnly = !!ui.sending; if (ta.value !== ui.text) { ta.value = ui.text; autoGrow(ta); } }
  const b = box.querySelector('.cmt-new__send');
  if (b) b.disabled = !!ui.sending;
  box.setAttribute('aria-busy', String(!!ui.sending));
  const st = box.querySelector('.cmt-status');
  if (st) { st.replaceChildren(...sendStatus(ui)); st.hidden = !ui.sending && !ui.error; }
}

/**
 * Komentāra lauks zem atskaņotāja (0.8): bez taimkoda lodziņa. Uzklikšķinot — video apstājas; komentārs tiek
 * piesaistīts kadram, ko rāda atskaņotājs brīdī, kad spied Enter / "Pievienot" (0.9: Enter — pievienot, ⇧Enter — jauna
 * rinda, ⌘Enter — arī pievienot). Kadru precizē taimlainā, ar ← → (kamēr lauks tukšs) vai ⌥← / ⌥→ (rakstot); ⇧ — pa sekundei.
 * 0.9.2: teksts paliek laukā, līdz serveris apstiprinājis; kamēr sūta — "Sūta…"; kļūda — pie lauka ar "Mēģināt vēlreiz"
 * (tajā pašā kadrā, kur rakstīts).
 * getPlayer — funkcija, kas atgriež atskaņotāja api (atskaņotājs tiek izveidots pēc lauka).
 */
export function commentInput(cueId, role, file, getPlayer, { still = false, fps: fpsIn = null } = {}) {
  const fps = fpsIn || state.data.tech.fps || 25;
  const key = uiKey(cueId, role, file);
  const ui = inputUi(key);
  const p = () => (still ? null : getPlayer && getPlayer());
  const send = async (tFixed = null) => {
    const text = (ui.text || '').trim();
    if (!text || ui.sending) return;
    const t = still ? 0 : tFixed != null ? tFixed : (p() ? p().time() : 0); // 0.9.6: bildei — par visu bildi (taimkoda nav)
    ui.sending = true;
    ui.error = null;
    ui.errT = t;
    paintInput(key);
    try {
      await addComment(cueId, role, file, fps, t, null, text, {
        onSaved: () => { ui.text = ''; ui.sending = false; ui.error = null; ui.errT = null; paintInput(key); },
      });
    } catch (err) {
      ui.sending = false;
      ui.error = err.message;
      paintInput(key);
    }
  };
  ui.retry = () => send(ui.errT);
  const ta = h('textarea', {
    class: 'ui-input cmt-ta', rows: 1, 'data-cmt': key,
    placeholder: TOUCH ? (still ? 'Komentārs par šo bildi…' : 'Komentārs šajā kadrā…') : still ? `Komentārs par šo bildi… · ${ENTER_HINT}` : `Komentārs šajā kadrā… (C) · ${ENTER_HINT}`,
    'aria-label': still ? 'Komentārs par bildi' : `Komentārs šajā kadrā (${role === 'ref' ? 'reference' : role})`,
    title: still ? `Komentārs par visu bildi. ${ENTER_HINT}.` : `Komentārs tiek piesaistīts kadram, ko rāda atskaņotājs, kad spied Enter. ${ENTER_HINT}. Kadru maina: ← → (tukšā laukā), ⌥← / ⌥→ (rakstot), ⇧ — pa sekundei.`,
    onFocus: () => { if (p()) p().pause(); },
    onInput: (e) => { ui.text = e.target.value; autoGrow(e.target); },
    onKeydown: (e) => {
      if (isSubmitKey(e)) { e.preventDefault(); send(); return; }
      if (e.key === 'Escape') { if (ui.sending) return; ui.text = ''; ui.error = null; e.target.value = ''; autoGrow(e.target); paintInput(key); e.target.blur(); return; }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && p() && !e.metaKey && !e.ctrlKey && (e.altKey || !e.target.value)) {
        e.preventDefault();
        const n = e.shiftKey ? p().fps : 1;
        p().step(e.key === 'ArrowLeft' ? -n : n);
      }
    },
  });
  ta.value = ui.text;
  ta.readOnly = !!ui.sending;
  if (ui.text) requestAnimationFrame(() => autoGrow(ta));
  const sendBtn = h('button', { class: 'ui-btn ui-btn--sm cmt-new__send', type: 'button', title: still ? 'Pievienot komentāru par bildi (Enter)' : 'Pievienot komentāru šajā kadrā (Enter)', disabled: !!ui.sending, onClick: () => send() }, icon('comment'), 'Pievienot');
  return h('div', { class: 'cmt-new', 'data-cmt-box': key, 'aria-busy': String(!!ui.sending) },
    ta,
    sendBtn,
    h('div', { class: 'cmt-status', 'aria-live': 'polite', hidden: !ui.sending && !ui.error }, sendStatus(ui)));
}

/** No atskaņotāja (taustiņš C vai labais klikšķis uz taimlaina): atskaņotājs jau ir vietā — fokuss komentāra laukā. */
export function startComment(cueId, role, file = null) {
  focusComment(cueId, role, file);
}

/**
 * Kopīgais komentāru saraksts numura apakšā (0.6) — viens visiem video. players — { build, stage } atskaņotāju elementi
 * (klikšķis uz taimkoda pāriet uz vietu tajā video, kur komentārs rakstīts). extra — papildu pogas virsrakstā.
 */
export function commentsList(cueId, players, extra = null, opts = {}) {
  // 0.9.6 (ideja 13): opts.ref — vienas references saraksts (fails ar role 'ref'); opts.still — bilde (bez taimkoda);
  // opts.orphans — komentāri pie referencēm, kuru rīkā vairs nav (opts.note(c) — piezīme pie katra)
  const { ref = null, still = false, orphans = null, note = null, title = null } = opts;
  const fps = state.data.tech.fps || 25;
  const scope = ref ? refKey(ref) : null;
  const k = orphans ? `${cueId}:orphans` : listKey(cueId, ref);
  const lui = ((state.ui.cmtList = state.ui.cmtList || {})[k] = (state.ui.cmtList || {})[k] || { showClosed: false, reply: null });
  const flt = (state.ui.cmtFilter || {})[cueId] || 'all';
  const fShow = (c) => (isClient() ? isClientC(c) : flt === 'all' || c.author === flt);
  const all = orphans ? orphans.filter((c) => live(c) && fShow(c)) : cueComments(cueId, scope);
  const inHere = (c) => (orphans ? orphans.includes(c) : c.cue === cueId && inScope(c, scope));
  const anyClient = !isClient() && (state.comments || []).some((c) => inHere(c) && live(c) && isClientC(c));
  // 0.9.2: izdzēstie — tikai rīkā (ar "Rādīt izdarītos"): sarkana svītra, "izdzēsts", "Atjaunot"
  const deleted = isClient() ? [] : (state.comments || []).filter((c) => inHere(c) && c.state === 'hidden' && (flt === 'all' || c.author === flt));
  if (!all.length && !deleted.length && !extra && !anyClient && !isClient() && !ref) return null;
  const noTc = (c) => still || (orphans && isRefC(c) && !/\.(mp4|mov|m4v|webm|mkv|avi|mxf)$/i.test(c.file || ''));
  const seek = (c) => {
    state.ui.cmtSel = { ...(state.ui.cmtSel || {}), [k]: c.id };
    if (noTc(c) || orphans) { render(); return; }
    const pl = (players[c.role] || players.build || players.stage);
    if (pl && pl.player) { pl.player.pause(); pl.player.seekTo(c.tcIn / (c.fps || fps)); pl.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    render();
  };
  const openN = all.filter(isOpen).length;
  const done = all.filter(isDone);
  const shown = all.filter((c) => isOpen(c) || lui.showClosed).concat(lui.showClosed ? deleted : [])
    .sort((a, b) => a.tcIn / (a.fps || fps) - b.tcIn / (b.fps || fps));
  const mine = (c) => !isClient() || isClientC(c); // dzēst: -8 — jebkuru; klients — savus
  // 0.9.6: bildei taimkoda nav — "bilde"; video — taimkods (klikšķis pāriet uz vietu)
  const tcCell = (c, t) => (noTc(c)
    ? h('span', { class: 'cmt__tc cmt__tc--still', title: 'Par visu bildi' }, orphans && !still ? '—' : 'bilde')
    : h('button', { class: 'cmt__tc', type: 'button', title: 'Pāriet uz šo vietu', onClick: () => seek(c) },
      fmtTC(t, c.fps || fps), c.tcOut != null ? h('span', { class: 'ui-muted', style: { display: 'block' } }, `– ${fmtTC(c.tcOut / (c.fps || fps), c.fps || fps)}`) : null));

  const row = (c) => {
    const r = lui.reply && lui.reply.id === c.id ? lui.reply : null;
    const t = c.tcIn / (c.fps || fps);
    if (c.state === 'hidden') return deletedRow(c, t);
    const doneInfo = isDone(c) ? `✓ ${authorName(c.doneBy) || ''}${c.doneAt ? `, ${fmtDateTime(Date.parse(c.doneAt))}` : ''}` : null;
    // ○ / ✓ — atzīmē -8 (darbs ir viņa); klients redz, kas un kad atzīmēja
    const check = isClient()
      ? h('span', { class: `cmt__check ${isDone(c) ? 'is-done' : ''}`, title: doneInfo || 'Vēl nav izdarīts', 'aria-label': doneInfo || 'Vēl nav izdarīts' }, isDone(c) ? icon('check') : null)
      : h('button', { class: `cmt__check ${isDone(c) ? 'is-done' : ''}`, type: 'button', 'aria-pressed': String(isDone(c)),
        title: isDone(c) ? `${doneInfo} — klikšķis, lai atsauktu` : 'Atzīmēt kā izdarītu',
        onClick: () => setState(c, isDone(c) ? 'open' : 'done') }, isDone(c) ? icon('check') : null);
    const acts = [
      btn('', () => { lui.reply = r ? null : { id: c.id, text: '' }; render(); }, { size: 'sm', kind: 'ghost', iconName: 'reply', title: 'Atbildēt' }),
      mine(c) ? btn('', () => {
        if (isClient() && !window.confirm('Dzēst šo komentāru?')) return;
        setState(c, 'hidden');
      }, { size: 'sm', kind: 'ghost', iconName: 'trash', title: isClient() ? 'Dzēst savu komentāru' : 'Dzēst komentāru (failā paliek vēsturē)' }) : null,
    ];
    const sel = (state.ui.cmtSel || {})[k] === c.id;
    // 0.9.2: atbilde paliek laukā, līdz saglabāta; kļūda — pie lauka ar "Mēģināt vēlreiz"
    const sendReply = async () => {
      const text = (r.text || '').trim();
      if (!text || r.sending) return;
      r.sending = true;
      r.error = null;
      render();
      try {
        await addEvent({ type: 'reply', replyTo: c.id, text }, { onSaved: () => { if (lui.reply === r) lui.reply = null; } });
      } catch (err) {
        r.sending = false;
        r.error = err.message;
        render();
        const el = document.querySelector(`textarea[data-reply="${CSS.escape(c.id)}"]`);
        if (el) el.focus();
      }
    };
    if (r) r.retry = sendReply;
    return h('div', { class: `cmt ${sel ? 'is-sel' : ''} ${isDone(c) ? 'is-done' : ''} ${isClientC(c) && !isClient() ? 'cmt--client' : ''}` },
      check,
      tcCell(c, t),
      h('div', { class: 'cmt__body' },
        h('span', { class: 'cmt__text' }, c.text),
        h('span', { class: 'cmt__meta' },
          isClientC(c) && isFresh(c.id) ? newTag() : null,
          `${authorName(c.author)} · ${orphans ? (c.file || '').split('/').pop() : whereLabel(c)} · ${fmtDate(Date.parse(c.at))}`,
          note ? [' · ', h('span', { class: 'cmt__label' }, note(c))] : null,
          isDone(c) ? [' · ', h('span', { class: 'cmt__label is-done' }, 'izdarīts'),
            h('span', { class: 'cmt__done' }, ` ${authorName(c.doneBy) || ''}${c.doneAt ? `, ${fmtDateTime(Date.parse(c.doneAt))}` : ''}`)] : null),
        c.replies.map((x) => h('div', { class: 'cmt__reply' },
          h('span', { class: 'cmt__text' }, x.text),
          h('span', { class: 'cmt__meta' }, x.author === 'klients' && isFresh(x.id) ? newTag() : null, ` — ${authorName(x.author)}, ${fmtDate(Date.parse(x.at))}`))),
        r ? h('div', { class: 'stack-1', style: { marginTop: 'var(--space-1)' } },
          h('div', { class: 'row-gap' },
            h('textarea', { class: 'ui-input cmt-ta', rows: 1, style: { flex: 1 }, placeholder: 'Atbilde… · Enter — nosūtīt, ⇧Enter — jauna rinda', 'aria-label': 'Atbilde', 'data-reply': c.id,
              readOnly: r.sending ? true : null,
              onInput: (e) => { r.text = e.target.value; autoGrow(e.target); },
              onKeydown: (e) => { if (isSubmitKey(e)) { e.preventDefault(); sendReply(); } if (e.key === 'Escape' && !r.sending) { lui.reply = null; render(); } } }, r.text),
            btn(r.sending ? 'Sūta…' : 'Atbildēt', sendReply, { size: 'sm', disabled: !!r.sending })),
          r.sending || r.error ? h('div', { class: 'cmt-status', 'aria-live': 'polite' }, sendStatus(r)) : null) : null),
      h('div', { class: 'cmt__acts' }, acts));
  };

  // 0.9.2: izdzēstais (rīkā): sarkana svītra, "izdzēsts · kas, kad" un "Atjaunot" (atkal atvērts — arī klientam)
  function deletedRow(c, t) {
    const del = [...(c.history || [])].reverse().find((x) => x.state === 'hidden');
    return h('div', { class: `cmt is-deleted ${isClientC(c) ? 'cmt--client' : ''}` },
      h('span', { class: 'cmt__check is-deleted', 'aria-hidden': 'true' }),
      tcCell(c, t),
      h('div', { class: 'cmt__body' },
        h('span', { class: 'cmt__text' }, c.text),
        h('span', { class: 'cmt__meta' },
          `${authorName(c.author)} · ${whereLabel(c)} · ${fmtDate(Date.parse(c.at))} · `,
          h('span', { class: 'cmt__label is-deleted' }, 'izdzēsts'),
          del ? ` ${authorName(del.author)}, ${fmtDateTime(Date.parse(del.at))}` : null),
        c.replies.map((x) => h('div', { class: 'cmt__reply' }, h('span', { class: 'cmt__text' }, x.text), h('span', { class: 'cmt__meta' }, ` — ${authorName(x.author)}, ${fmtDate(Date.parse(x.at))}`)))),
      h('div', { class: 'cmt__acts' },
        btn('Atjaunot', () => setState(c, 'open'), { size: 'sm', iconName: 'refresh', title: isClientC(c) ? 'Atjaunot komentāru (atkal atvērts — klients to atkal redzēs)' : 'Atjaunot komentāru (atkal atvērts)' })));
  }

  return h('section', { class: 'cmts', 'aria-label': title || 'Komentāri', 'data-cmts': ref ? `ref:${scope}` : orphans ? 'orphans' : 'video' },
    h('div', { class: 'row-gap' },
      h('span', { class: 'ui-overline' }, `${title || 'Komentāri'}${all.length ? ` (${all.length})` : ''}${openN ? ` · ${openN} neizdarīti` : ''}`),
      h('span', { class: 'ui-muted small' }, orphans ? 'references, kuru rīkā vairs nav' : ref ? (still ? (isClient() ? 'par šo skici' : 'par šo bildi') : (isClient() ? 'šai skicei' : 'šai referencei')) : 'kopīgi build un stage'),
      h('span', { style: { flex: 1 } }),
      anyClient ? h('div', { class: 'seg', role: 'group', 'aria-label': 'Kuru komentāri' }, [['all', 'Visi'], [me().id, authorName(me().id) || 'Mani'], ['klients', 'Klients']].map(([key, l]) => h('button', {
        class: `ui-btn ui-btn--sm ${flt === key ? '' : 'ui-btn--ghost'}`, type: 'button', 'aria-pressed': String(flt === key),
        onClick: () => { state.ui.cmtFilter = { ...(state.ui.cmtFilter || {}), [cueId]: key }; render(); },
      }, l))) : null,
      extra,
      done.length || deleted.length ? h('label', { class: 'switch small', title: deleted.length ? 'Izdarītie (✓) un izdzēstie pēc noklusējuma paslēpti' : 'Izdarītie (✓) pēc noklusējuma paslēpti' },
        h('input', { type: 'checkbox', checked: !!lui.showClosed, onChange: (e) => { lui.showClosed = e.target.checked; render(); } }),
        `Rādīt izdarītos (${done.length})${deleted.length ? ` · izdzēstos (${deleted.length})` : ''}`) : null),
    shown.length ? h('div', { class: 'cmts' }, shown.map((c) => row(c)))
      : h('span', { class: 'ui-muted small' }, all.length ? 'Viss izdarīts.' : isWeb() && !still ? 'Komentāru vēl nav. Spied C vai uzklikšķini laukā zem video.' : 'Komentāru vēl nav.'));
}

/** Fokuss konkrētā video komentāra laukā. */
export function focusComment(cueId, role, file = null) {
  const el = document.querySelector(`textarea[data-cmt="${CSS.escape(uiKey(cueId, role, file))}"]`);
  if (el) { el.focus(); el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
}
