// Cilne "Klientam" (0.8, -8 lēmums 2026-12-03): publicēšana šim projektam.
// Saite klientam (+ brīdinājums, ja lokāli ir jaunākas versijas nekā klients redz) · "Publicēt" · klienta komentāri
// ("Pārbaudīt tagad", pēdējā pārbaude) · klienta skata priekšskatījums · piekļuve (parole).
// 0.9.5 (-8 lēmums 2026-12-17): serveris (FTP, "Pārbaudīt serveri", "Projekti serverī") — Iestatījumi → Klienta skats web
// (vieni visiem projektiem); šeit tikai īss kopsavilkums un saite uz Iestatījumiem.
// 0.9: "Noņemt no servera" (atvērtais projekts; klienta komentārus vispirms ievelk) un Serveris → "Projekti serverī"
// (visi publicētie projekti; pasākums pirms 30+ dienām — sarkana rinda ar atgādinājumu; automātiski neko nedzēš).
// Komentārus te nerāda — tie ir pie numuriem. Klienta komentārus rīks ievelk pats: atverot projektu, atgriežoties
// rīka logā un ik pēc 5 min (viens mazs pieprasījums; bez interneta — klusē).
import { ver, h, btn, badge, fmtDateTime, fmtDay, fmtSize } from './dom.js';
import { state, call, render, requestRender, toast, notify, saveSoon, flushSave, navigate, setClientView, isWeb, openSettings } from './app.js';
import { loadComments, newItems, newSummary } from './comments.js';
import { cueNumbers } from './views/cue.js';

const ui = () => (state.ui.pub = state.ui.pub || { cfg: null, form: null, busy: null, progress: null, err: null, check: null });
const field = (label, input, help) => h('div', { class: 'ui-field' }, h('label', null, label), input, help ? h('span', { class: 'ui-help' }, help) : null);
/**
 * K7 (0.9.9): notiekošā publicēšana — viena visam rīkam, neatkarīga no atvērtā projekta (state.ui notīrās, atverot citu).
 * { root, title, progress } vai null.
 */
let job = null;
const pubText = () => (job ? job.progress : '');
/** Josla zem cilnēm jebkurā sadaļā, kamēr augšupielādē. Cilnē Klientam gaita jau ir redzama pie pogas. */
export function pubStrip() {
  if (!job || (state.view === 'klientam' && state.root === job.root)) return null;
  return h('div', { class: 'pub-strip', role: 'status' },
    h('span', { class: 'pub-strip__dot', 'aria-hidden': 'true' }),
    h('span', { style: { fontWeight: 500 } }, `Publicē klientam: ${job.title}`),
    h('span', { class: 'ui-muted small ellipsis', 'data-pub-progress': '' }, pubText()));
}
const isPublished = () => !!(state.data && state.data.publish && state.data.publish.lastAt);

async function ensureCfg() {
  const u = ui();
  if (u.cfg || u.cfgLoading) return;
  u.cfgLoading = true;
  try { u.cfg = await call('publish:config'); } catch (e) { u.err = e.message; }
  u.cfgLoading = false;
  render();
}

// ---------- klienta komentāri no servera ----------
let pulling = false;
let lastPull = 0;
/** Klienta komentāri no servera → komentari/klients.jsonl. quiet — bez paziņojumiem, ja nekas jauns / nav interneta. */
export async function pullComments({ quiet = false } = {}) {
  if (!isPublished() || !state.root || isWeb() || pulling) return;
  pulling = true;
  const before = new Set(newItems().map((x) => x.id));
  try {
    const r = await call('publish:pull', state.root, state.data);
    state.pullAt = Date.now();
    state.pullErr = null;
    if (r.changed) await loadComments();
    const added = newItems().filter((x) => !before.has(x.id));
    if (added.length) {
      const { order, map } = cueNumbers();
      const s = newSummary(order, map);
      if (s) notify(s.text, { action: s.first ? 'Atvērt' : null, onClick: s.first ? () => navigate('cue', { cueId: s.first }) : null });
    } else if (!quiet) toast(r.changed ? 'Klienta komentāri atjaunināti' : 'Jaunu klienta komentāru nav');
  } catch (e) {
    state.pullErr = e.message;
    if (!quiet) toast(e.message, 'danger');
  } finally {
    pulling = false;
    lastPull = Date.now();
    requestRender(); // 0.9.2: ja -8 raksta komentāru — pārzīmē pēc tam (nevis pazaudē fokusu)
  }
  authorSync();
}
export function autoPull() { pullComments({ quiet: true }); }

// ---------- 0.9.2: -8 izmaiņas klienta komentāros → klientam automātiski (a.json) ----------
// Galvenais process augšupielādē pats ~5 s pēc izmaiņas; te — atkārtojums kopā ar ievilkšanu (atverot projektu, atgriežoties
// rīka logā, ik 5 min), ja iepriekš nebija interneta. Ja nekas nav mainījies — serverim nepieslēdzas.
async function authorSync() {
  if (!isPublished() || !state.root || isWeb()) return;
  try { await call('publish:authorSync', state.root); } catch { /* statuss pienāk ar notikumu publish:authorSync */ }
}
if (!(window.cuerator && window.cuerator.web)) {
  window.cuerator.on('publish:authorSync', (r) => {
    if (!r || r.root !== state.root) return;
    state.authorSync = r.ok ? { ok: true, at: r.at } : { ok: false, error: r.error, at: Date.now() };
    if (state.view === 'klientam') requestRender();
  });
}

// Atgriežoties rīka logā (ne biežāk kā reizi 30 s) un ik pēc 5 min
// (moduļa ielādē — app.js eksporti vēl nav gatavi, tāpēc tieši window.cuerator)
if (!(window.cuerator && window.cuerator.web)) {
  window.addEventListener('focus', () => { if (Date.now() - lastPull > 30000) autoPull(); });
  setInterval(autoPull, 5 * 60 * 1000);
}

/** Progress no galvenā procesa. */
if (window.cuerator && window.cuerator.on) {
  window.cuerator.on('publish:sitesProgress', (p) => {
    const u = ui();
    u.sitesProgress = `Nolasa ${p.i + 1}/${p.n}: ${p.name}`;
    const el = document.querySelector('[data-sites-progress]');
    if (el) el.textContent = u.sitesProgress;
  });
  window.cuerator.on('publish:progress', (p) => {
    if (!job || (p.root && p.root !== job.root)) return;
    job.progress = p.phase === 'web' ? `Web kopija ${p.i + 1}/${p.n}: ${p.name}`
      : p.phase === 'upload' ? `Augšupielādē ${p.i + 1}/${p.n}: ${p.name}${p.size > 2e6 ? ` (${(p.size / 1e6).toFixed(0)} MB)` : ''} · kopā ${(p.done / 1e6).toFixed(1)} / ${(p.total / 1e6).toFixed(1)} MB` : 'Pabeidz…';
    document.querySelectorAll('[data-pub-progress]').forEach((el) => { el.textContent = job.progress; });
  });
}

// ---------- publicēšana ----------
async function doPublish() {
  if (job) return;
  const { root, data } = state;
  const title = data.project.title || root.split('/').pop();
  const open = () => state.root === root && !!state.data; // vai šis projekts joprojām (vai atkal) ir atvērts
  ui().err = null;
  job = { root, title, progress: 'Sagatavo…' };
  render();
  let err = null;
  try {
    await flushSave();
    const r = await call('publish:run', root, data);
    // projekta failā to jau ierakstījis galvenais process (publish.saveResult); te — atvērtajam projektam
    if (open()) {
      state.data.publish = { ...r.publish, password: (state.data.publish || {}).password || null };
      saveSoon();
      if (ui().sites) ui().sites = null; // saraksts "Projekti serverī" vairs nav aktuāls
    }
    if (r.check && r.check !== 'ok') err = r.check;
    else toast(`Publicēts${open() ? '' : ` "${title}"`}: ${r.uploaded.length} faili augšupielādēti${r.removed.length ? `, ${r.removed.length} veci noņemti` : ''}${r.webMade ? `, ${r.webMade} jaunas web kopijas` : ''}.`);
    if (r.warnings && r.warnings.length) toast(r.warnings.join(' '), 'warning');
  } catch (e) { err = e.message; }
  job = null;
  document.querySelectorAll('.pub-strip').forEach((el) => el.remove()); // uzreiz — pārzīmēšana var tikt atlikta (video, rakstīšana)
  if (err) {
    if (open()) ui().err = err;
    if (!open() || state.view !== 'klientam') notify(`"${title}" publicēšana neizdevās: ${err}`, open() ? { action: 'Atvērt Klientam', onClick: () => navigate('klientam') } : {});
  }
  requestRender();
}

/** Kur lokāli ir jaunāka versija nekā klients redz: [{ nr, title, text }]. */
function staleList() {
  const p = state.data.publish || {};
  if (!p.lastAt || !p.versions || !state.scan) return [];
  const { order, map } = cueNumbers();
  const out = [];
  for (const id of order) {
    const s = state.scan.cues[id];
    if (!s) continue;
    const seen = p.versions[id];
    const parts = [];
    for (const role of ['build', 'stage']) {
      const f = s.active[role];
      if (!f) continue;
      const v = f.version || 1;
      if (!seen || seen[role] == null) parts.push(`${role} ${ver(v)} — klients vēl neredz`);
      else if (v !== seen[role]) parts.push(`${role} ${ver(v)} — klients redz ${ver(seen[role])}`);
    }
    if (parts.length) out.push({ nr: map[id], title: state.data.cues[id].title, text: parts.join(' · ') });
  }
  return out;
}

// ---------- 0.9: noņemt no servera, projekti serverī ----------
/**
 * Noņem projekta mapi serverī. dir — no saraksta "Projekti serverī"; bez dir — atvērtais projekts.
 * Apstiprinājums (nosaukums, izmērs) — galvenā procesa logā. Atvērtajam projektam klienta komentārus vispirms ievelk;
 * pēc tam publicēšanas dati tiek notīrīti (nākamā publicēšana — jauna saite). Parole (ja bija ieslēgta) paliek iestatījumos.
 */
async function removeFromServer(dir = null) {
  const u = ui();
  u.busy = dir ? `rm:${dir}` : 'remove'; u.err = null; render();
  try {
    await flushSave();
    const r = await call('publish:remove', state.root, state.data, dir);
    if (!r.canceled) {
      if (r.current) {
        const pw = (state.data.publish || {}).password || null;
        state.data.publish = pw ? { password: pw } : {};
        saveSoon();
        await loadComments();
      }
      if (u.sites) u.sites = u.sites.filter((x) => x.dir !== r.dir);
      const n = r.pulled && !r.pulled.none ? r.pulled.count : 0;
      if (r.missing) toast(`Serverī mapes ${r.dir} jau nav${r.current ? ' — publicēšanas dati notīrīti; "Publicēt" izveidos jaunu saiti' : ''}.`, 'warning');
      else toast(`Noņemts no servera: ${(r.info && r.info.title) || r.dir}${r.info && r.info.size ? ` (≈ ${fmtSize(r.info.size)})` : ''}.${r.current ? ` Klienta komentāri rīkā: ${n}.` : ''}`);
    }
  } catch (e) { u.err = e.message; }
  u.busy = null; render();
}

async function loadSites() {
  const u = ui();
  u.busy = 'sites'; u.err = null; u.sitesProgress = 'Pieslēdzas…'; render();
  try { u.sites = await call('publish:sites'); u.sitesAt = Date.now(); } catch (e) { u.err = e.message; }
  u.busy = null; u.sitesProgress = null; render();
}

/** Cik kalendāra dienas kopš datuma (tas pats, kas core/publish.js daysSince). */
function daysSince(iso) {
  if (!iso) return null;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00`) : new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  d.setHours(0, 0, 0, 0);
  const t = new Date(); t.setHours(0, 0, 0, 0);
  return Math.round((t - d) / 86400000);
}
/** Atgādinājums (tikai šajā sarakstā, -8 lēmums): pasākums pirms 30+ dienām; bez datuma — pēc pēdējās publicēšanas. */
function staleNote(x) {
  const ev = daysSince(x.eventDate);
  if (ev != null) return ev >= 30 ? `Pasākums bija pirms ${ev} dienām (${fmtDay(x.eventDate)}). Ja klientam saite vairs nav vajadzīga — noņem.` : null;
  const pb = daysSince(x.publishedAt);
  return pb != null && pb >= 30 ? `Nav pasākuma datuma; pēdējo reizi publicēts pirms ${pb} dienām.` : null;
}

function sitesList() {
  const u = ui();
  if (u.busy === 'sites') return h('p', { class: 'ui-muted small', 'data-sites-progress': '', style: { margin: 0 } }, u.sitesProgress || 'Nolasa…');
  if (!u.sites) return null;
  const key = state.data.publish && state.data.publish.key;
  const list = [...u.sites].sort((a, b) => (!!staleNote(b) - !!staleNote(a)) || String(b.eventDate || b.publishedAt || '').localeCompare(String(a.eventDate || a.publishedAt || '')));
  const total = list.reduce((a, x) => a + (x.size || 0), 0);
  return h('div', { class: 'stack-2' },
    h('div', { class: 'row-gap' },
      h('span', { class: 'ui-overline' }, `Projekti serverī · ${list.filter((x) => x.cuerator).length}`),
      total ? h('span', { class: 'ui-muted small' }, `kopā ≈ ${fmtSize(total)}`) : null,
      h('span', { class: 'ui-muted small' }, `· nolasīts ${fmtDateTime(u.sitesAt).split(' ').pop()}`)),
    list.length ? h('div', { class: 'sites' },
      h('div', { class: 'sites__head' }, ['Projekts', 'Pasākums', 'Publicēts', 'Izmērs', ''].map((x) => h('span', { class: 'ui-overline' }, x))),
      list.map((x) => {
        const note = x.cuerator ? staleNote(x) : null;
        const mine = !!(key && x.dir.endsWith(`-${key}`));
        return h('div', { class: `sites__row ${note ? 'is-stale' : ''} ${x.cuerator ? '' : 'is-other'}` },
          h('span', { class: 'stack-0', style: { minWidth: 0 } },
            h('span', { class: 'row-gap', style: { gap: 'var(--space-2)', flexWrap: 'nowrap' } },
              h('span', { class: 'ellipsis', style: { fontWeight: 500 } }, x.title || x.dir), mine ? badge('atvērts', 'accent') : null, x.password ? badge('parole') : null),
            h('span', { class: 'ui-tc ui-muted small ellipsis', title: x.dir }, x.dir)),
          h('span', { class: 'ui-tc' }, x.eventDate ? fmtDay(x.eventDate) : '—'),
          h('span', { class: 'ui-tc ui-muted' }, x.publishedAt ? fmtDateTime(Date.parse(x.publishedAt)) : '—'),
          h('span', { class: 'ui-tc ui-muted', style: { textAlign: 'right' } }, x.size != null ? `≈ ${fmtSize(x.size)}` : '—'),
          x.cuerator ? btn(u.busy === `rm:${x.dir}` ? 'Noņem…' : 'Noņemt', () => removeFromServer(x.dir), { size: 'sm', kind: note ? '' : 'ghost', iconName: 'trash', disabled: !!u.busy || !!job, title: mine ? 'Noņemt no servera (klienta komentārus vispirms ievelk)' : 'Noņemt no servera — projekts nav atvērts, klienta komentārus ievilkt nevarēs' })
            : h('span'),
          note ? h('span', { class: 'sites__note' }, note) : null,
          x.cuerator ? null : h('span', { class: 'sites__note sites__note--muted' }, 'Nav Cuerator projekts (nav pub.json) — rīks to neaiztiek.'));
      }))
      : h('p', { class: 'ui-muted small', style: { margin: 0 } }, 'Serverī nav neviena publicēta projekta.'),
    h('p', { class: 'ui-muted small', style: { margin: 0 } }, 'Izmērs ≈ — video, kadri un bildes. Sarkans — pasākums bija pirms 30+ dienām. Rīks pats neko nedzēš.'));
}

// ---------- serveris ----------
const STEPS = [
  ['cPanel → FTP Accounts → jauns konts.', ' Laukā "Directory" ieraksti ', h('code', null, 'public_html/cuerator'), '. cPanel pats piedāvā citu mapi (piem. /home/…/cuerator) — tā nederēs, pārbaudi.'],
  ['Ieraksti konta datus zemāk un spied "Saglabāt".', ' Parole glabājas macOS Keychain.'],
  ['Rīks pats pārbaudīs serveri:', ' FTP, adresi, PHP, video pārlēkšanu un slēgtās mapes (testa failus pēc tam izdzēš). Ja kaut kas nav kārtībā, tas pateiks, ko darīt.'],
];

function serverForm({ setup }) {
  const u = ui();
  const f = (u.form = u.form || { host: (u.cfg && u.cfg.host) || '', port: (u.cfg && u.cfg.port) || 21, user: (u.cfg && u.cfg.user) || '', baseUrl: (u.cfg && u.cfg.baseUrl) || '', password: '', secure: u.cfg ? u.cfg.secure !== false : true });
  const inp = (k, attrs = {}) => h('input', { class: 'ui-input', value: f[k], onInput: (e) => { f[k] = e.target.value; }, ...attrs });
  const save = async () => {
    u.busy = 'save'; u.err = null; render();
    try {
      const cfg = { host: f.host.trim(), port: Number(f.port) || 21, user: f.user.trim(), baseUrl: f.baseUrl.trim(), secure: !!f.secure };
      u.cfg = await call('publish:saveConfig', cfg, f.password || null);
      f.password = '';
      u.form = null; u.editServer = false;
    } catch (e) { u.err = e.message; u.busy = null; render(); return; }
    u.busy = null;
    await checkServer(); // pēc saglabāšanas — uzreiz pārbauda (3. solis)
    setTimeout(() => { const el = document.querySelector('[data-server]'); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 50);
  };
  return h('div', { class: 'stack-3' },
    setup ? h('ol', { class: 'steps' }, STEPS.map((s) => h('li', null, h('strong', null, s[0]), s.slice(1)))) : null,
    h('div', { class: 'form-grid' },
      field('FTP serveris', inp('host', { placeholder: 'piem. ftp.domens.lv' })),
      field('Lietotājs', inp('user', { placeholder: 'piem. cuerator@domens.lv' })),
      field('Parole', inp('password', { type: 'password', placeholder: u.cfg && u.cfg.hasPassword ? 'saglabāta — atstāj tukšu' : '' })),
      field('Adrese pārlūkā', inp('baseUrl', { placeholder: 'piem. https://domens.lv/cuerator' }), 'FTP konta mape internetā: public_html/cuerator → https://domens.lv/cuerator')),
    h('label', { class: 'row-gap', style: { gap: 'var(--space-2)' } },
      h('input', { type: 'checkbox', checked: f.secure, onChange: (e) => { f.secure = e.target.checked; } }), 'Šifrēts savienojums (FTPS) — ieteicams'),
    h('div', { class: 'row-gap' },
      btn(u.busy === 'save' ? 'Saglabā…' : 'Saglabāt', save, { kind: 'primary', size: 'sm', disabled: !!u.busy }),
      u.cfg && u.cfg.host && u.cfg.hasPassword ? btn('Atcelt', () => { u.form = null; u.editServer = false; render(); }, { size: 'sm', kind: 'ghost' }) : null));
}

async function checkServer() {
  const u = ui();
  u.busy = 'check'; u.err = null; u.check = null; render();
  try {
    u.check = { at: Date.now(), items: await call('publish:check') };
    u.cfg = await call('publish:config');
  } catch (e) { u.err = e.message; }
  u.busy = null; render();
}

function checkResults() {
  const c = ui().check;
  if (!c) return null;
  const bad = c.items.filter((x) => x.ok === false);
  return h('div', { class: 'stack-2' },
    h('div', { class: 'row-gap' },
      badge(bad.length ? `${bad.length} ${bad.length === 1 ? 'problēma' : 'problēmas'}` : 'Serveris gatavs', bad.length ? 'danger' : 'success'),
      h('span', { class: 'ui-muted small' }, `Pārbaudīts ${fmtDateTime(c.at)}`)),
    h('div', { class: 'checks' }, c.items.map((x) => h('div', { class: `check ${x.ok === true ? 'is-ok' : x.ok === false ? 'is-bad' : 'is-skip'}` },
      h('span', { class: 'check__mark', 'aria-hidden': 'true' }, x.ok === true ? '✓' : x.ok === false ? '✕' : '–'),
      h('span', { class: 'check__label' }, x.label),
      h('span', { class: 'check__detail' }, x.detail)))));
}

// ---------- skats ----------
function previewPanelEl() {
  return panel('Klienta skats',
    h('p', { class: 'ui-muted small', style: { margin: 0 } }, 'Tas pats, ko redzēs klients: Setlist (ar pasākuma datiem un skatuves bildēm, bez operatora kontakta) un Storyboard, build un stage video, tikai klienta komentāri. Noder pirms pirmās publicēšanas.'),
    h('div', null, btn('Priekšskatīt klienta skatu', () => setClientView(true), { size: 'sm', iconName: 'external' })));
}
const panel = (title, ...body) => h('section', { class: 'panel stack-3', 'data-server': title === 'Serveris' ? '' : null }, h('h2', { class: 'title' }, title), ...body);

export function renderKlientam() {
  const u = ui();
  if (!u.cfg) { ensureCfg(); return h('div', { class: 'container' }, h('p', { class: 'ui-muted' }, 'Ielādē…')); }
  const configured = u.cfg.host && u.cfg.hasPassword;
  const errBox = u.err ? h('div', { class: 'notice' }, badge('Kļūda', 'danger'), h('span', null, u.err)) : null;
  const intro = h('div', { class: 'stack-1' },
    h('h1', { class: 'heading' }, 'Klientam'),
    h('p', { class: 'ui-muted', style: { margin: 0 } }, 'Klients skatās build un stage aktīvās versijas web lapā bez konta un komentē tur. Komentāri parādās pie numuriem.'));

  if (!configured) {
    return h('div', { class: 'container stack-6' }, intro, errBox,
      panel('Serveris nav iestatīts',
        h('p', { class: 'ui-muted small', style: { margin: 0 } }, 'Lai publicētu, vajag hostingu ar FTP (vēlams FTPS) un PHP — der gandrīz jebkurš cPanel hostings. Servera datus ieraksti vienreiz — Iestatījumos (tie der visiem projektiem).'),
        h('div', null, btn('Atvērt iestatījumus', () => openSettings(), { kind: 'primary', size: 'sm', iconName: 'gear' }))),
      previewPanelEl());
  }

  const p = state.data.publish || {};
  const url = p.url || null;
  const stale = staleList();
  const clientN = (state.comments || []).filter((c) => c.author === 'klients' && c.state !== 'hidden').length;
  const newN = newItems().length;
  const mine = !!job && job.root === state.root;

  const linkPanel = panel('Saite klientam',
    url ? h('div', { class: 'row-gap', style: { flexWrap: 'nowrap' } },
      h('code', { class: 'ellipsis link-box', title: url }, url),
      btn('Kopēt', async () => { try { await navigator.clipboard.writeText(url); toast('Saite nokopēta'); } catch { toast(url); } }, { size: 'sm', iconName: 'copy' }),
      btn('Atvērt', () => call('shell:external', url), { size: 'sm', kind: 'ghost', iconName: 'external' }))
      : h('p', { class: 'ui-muted small', style: { margin: 0 } }, 'Vēl nav publicēts. "Publicēt" izveido web kopijas (video 1920 px, skatuves bildes; mapē RENDER/WEB) un augšupielādē klienta skatu. Saiti, ko nevar uzminēt, iedosi klientam.'),
    p.lastAt ? h('span', { class: 'ui-muted small' }, `Publicēts ${fmtDateTime(Date.parse(p.lastAt))}.`) : null,
    stale.length ? h('div', { class: 'notice notice--warn stack-1' },
      h('strong', null, `Lokāli ir jaunākas versijas nekā klients redz (${stale.length})`),
      h('ul', { class: 'plain' }, stale.slice(0, 8).map((x) => h('li', null, h('span', { class: 'ui-tc' }, `${x.nr}. `), `${x.title} — ${x.text}`))),
      stale.length > 8 ? h('span', { class: 'ui-muted small' }, `… un vēl ${stale.length - 8}`) : null) : null,
    mine ? h('p', { class: 'ui-muted small', 'data-pub-progress': '', style: { margin: 0 } }, pubText()) : job ? h('p', { class: 'ui-muted small', style: { margin: 0 } }, `Vispirms jāpabeidz "${job.title}" publicēšana.`) : null,
    h('div', { class: 'row-gap' },
      btn(mine ? 'Publicē…' : url ? 'Publicēt atkārtoti' : 'Publicēt', doPublish, { kind: 'primary', size: 'sm', iconName: 'upload', disabled: !!u.busy || !!job }),
      h('span', { class: 'ui-muted small' }, 'Augšupielādē tikai to, kas mainījies.'),
      h('span', { style: { flex: 1 } }),
      url ? btn(u.busy === 'remove' ? 'Noņem…' : 'Noņemt no servera', () => removeFromServer(), { size: 'sm', kind: 'ghost', iconName: 'trash', disabled: !!u.busy || !!job,
        title: 'Vispirms ievelk klienta komentārus (paliek rīkā), tad serverī dzēš visu projekta mapi. Saite pārstāj strādāt; vēlāk var publicēt no jauna (jauna saite).' }) : null));

  const commentsPanel = url ? panel('Klienta komentāri',
    h('p', { class: 'ui-muted small', style: { margin: 0 } }, 'Rīks tos ievelk pats: atverot projektu, atgriežoties rīka logā un ik pēc 5 min. Jaunie — ciāns skaitlis Setlist pie numura.'),
    h('div', { class: 'row-gap' },
      btn(pulling ? 'Pārbauda…' : 'Pārbaudīt tagad', () => pullComments(), { size: 'sm', iconName: 'refresh', disabled: pulling }),
      h('span', { class: 'ui-muted small' }, state.pullAt ? `Pēdējo reizi pārbaudīts ${fmtDateTime(state.pullAt).split(' ').pop()}` : 'Šajā sesijā vēl nav pārbaudīts'),
      state.pullErr ? badge('Nav savienojuma', 'warning') : null),
    h('span', { class: 'ui-muted small' }, `${clientN} klienta komentāri${newN ? ` · ${newN} jauni` : ''}`),
    // 0.9.2: tavas izmaiņas klienta komentāros (izdzēsts / atjaunots / ✓ / atbilde) klients redz pats, bez "Publicēt"
    state.authorSync ? (state.authorSync.ok
      ? h('span', { class: 'ui-muted small' }, `Tavas izmaiņas klienta komentāros klientam nosūtītas ${fmtDateTime(Date.parse(state.authorSync.at)).split(' ').pop()}.`)
      : h('span', { class: 'small', style: { color: 'var(--warning)' } }, `Tavas izmaiņas klienta komentāros vēl nav nosūtītas (${state.authorSync.error}). Rīks mēģinās vēlreiz pats.`))
      : h('span', { class: 'ui-muted small' }, 'Tavas izmaiņas klienta komentāros (izdzēsts, ✓, atbilde) klients redz pats ~5 s laikā — "Publicēt" nav vajadzīgs.')) : null;

  const previewPanel = previewPanelEl();

  const accessPanel = panel('Piekļuve',
    h('label', { class: 'row-gap', style: { gap: 'var(--space-2)' } },
      h('input', { type: 'checkbox', checked: !!p.password, onChange: (e) => { state.data.publish = { ...p, password: e.target.checked ? (p.lastPassword || Math.random().toString(36).slice(2, 8)) : null }; saveSoon(); render(); } }),
      'Saite ar paroli'),
    p.password ? field('Parole klientam (lietotājs: klients)', h('input', { class: 'ui-input', style: { maxWidth: '240px' }, value: p.password, onInput: (e) => { state.data.publish = { ...state.data.publish, password: e.target.value.trim() || null }; saveSoon(); } }), 'Iedod klientam kopā ar saiti. Stāsies spēkā pēc "Publicēt".')
      : h('span', { class: 'ui-muted small' }, 'Bez paroles — saiti nevar uzminēt, bet to var pārsūtīt tālāk.'));

  const serverLine = h('div', { class: 'row-gap' },
    h('span', { class: 'ui-muted small' }, `Serveris: ${u.cfg.user} @ ${u.cfg.host}${u.cfg.secure ? ' · FTPS' : ''}`),
    btn('Iestatījumi', () => openSettings(), { size: 'sm', kind: 'ghost', iconName: 'gear', title: 'Servera dati, "Pārbaudīt serveri", "Projekti serverī"' }));

  return h('div', { class: 'container stack-6' }, intro, errBox, linkPanel, commentsPanel, previewPanel, accessPanel, serverLine);
}

/**
 * 0.9.5: Iestatījumi → "Klienta skats web": servera dati (vienreiz), "Pārbaudīt serveri", "Projekti serverī".
 * Vieni visiem projektiem (publicesana.json lietotnes datu mapē; parole — macOS Keychain).
 */
export function renderServerSettings() {
  const u = ui();
  if (!u.cfg) { ensureCfg(); return h('p', { class: 'ui-muted' }, 'Ielādē…'); }
  const configured = u.cfg.host && u.cfg.hasPassword;
  const errBox = u.err ? h('div', { class: 'notice' }, badge('Kļūda', 'danger'), h('span', null, u.err)) : null;
  if (!configured || u.editServer) {
    return h('div', { class: 'stack-3', 'data-server': '' }, errBox,
      configured ? null : h('p', { class: 'ui-muted small', style: { margin: 0 } }, 'Klients skatās build un stage video web lapā tavā hostingā (bez konta) un komentē tur. Vajag hostingu ar FTP (vēlams FTPS) un PHP — der gandrīz jebkurš cPanel hostings. Serverī ar roku neko nav jāliek: rīks pats augšupielādē visu.'),
      serverForm({ setup: !configured }),
      configured ? h('div', { class: 'row-gap' }, btn(u.busy === 'check' ? 'Pārbauda…' : 'Pārbaudīt serveri', checkServer, { size: 'sm', disabled: !!u.busy })) : null,
      checkResults());
  }
  return h('div', { class: 'stack-3', 'data-server': '' }, errBox,
    h('dl', { class: 'dl' },
      h('dt', { class: 'ui-overline' }, 'FTP'), h('dd', { class: 'ui-tc' }, `${u.cfg.user} @ ${u.cfg.host}${u.cfg.secure ? ' · FTPS' : ''}`),
      h('dt', { class: 'ui-overline' }, 'Adrese'), h('dd', { class: 'ui-tc' }, u.cfg.baseUrl || '—')),
    h('div', { class: 'row-gap' },
      btn('Mainīt', () => { u.form = null; u.editServer = true; render(); }, { size: 'sm', kind: 'ghost' }),
      btn(u.busy === 'check' ? 'Pārbauda…' : 'Pārbaudīt serveri', checkServer, { size: 'sm', disabled: !!u.busy }),
      btn(u.busy === 'sites' ? 'Nolasa…' : u.sites ? 'Atjaunot sarakstu' : 'Projekti serverī', loadSites, { size: 'sm', iconName: u.sites ? 'refresh' : null, disabled: !!u.busy,
        title: 'Visi projekti, kas publicēti šajā serverī (arī tie, kuru projektu rīkā vairs neatver) — ar izmēru un iespēju noņemt' })),
    checkResults(),
    sitesList());
}
