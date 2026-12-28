// Videotiem: nodošana mediju servera operatoram + "Serverī tagad" + gala komplekts + nodošanu žurnāls.
// 0.5: nododamos server failus rīks pārvieto uz RENDER/SERVERIEM/NODOTS/<Projekts>_nodots_<NN>_<datums>/
// (numurēti) — SERVERIEM paliek tikai vēl nenodotie renderi. Darba faili (AE, audio, build/stage) netiek aiztikti.
import { ver, h, icon, badge, btn, fmtSize } from '../dom.js';
import { state, call, render, rescan, toast, flushSave, navigate } from '../app.js';
import { isMulti, screenList, roleKey } from '../screens.js';

const api = window.cuerator;
let progress = null;
api.on('delivery:progress', (p) => { progress = p; const el = document.getElementById('dl-progress'); if (el) el.textContent = `${p.i}/${p.n}: ${p.name}`; });

async function loadPlan() {
  const ui = state.ui.dl;
  ui.loading = true;
  render();
  try {
    await flushSave();
    ui.plan = await call('delivery:plan', state.root, state.data);
    ui.sel = Object.fromEntries(ui.plan.rows.map((r) => [r.key, r.select]));
  } catch (e) { toast(e.message, 'danger'); }
  ui.loading = false;
  render();
}

async function doCreate(method) {
  const ui = state.ui.dl;
  const ids = ui.plan.rows.filter((r) => ui.sel[r.key] && r.file).map((r) => r.key);
  if (!ids.length) return;
  ui.busy = true;
  progress = null;
  render();
  try {
    ui.result = await call('delivery:create', state.root, state.data, ids, { method, note: ui.note || '' });
    ui.note = '';
    toast(method === 'folder' ? `Nodots: ${ui.result.folder.split('/').pop()}` : 'Atzīmēts kā nodots');
    await rescan();
    await loadPlan();
  } catch (e) { toast(e.message, 'danger'); }
  ui.busy = false;
  render();
}

async function doUndo() {
  const ui = state.ui.dl;
  ui.busy = true;
  render();
  try {
    const r = await call('delivery:undo', state.root, state.data);
    if (!r.canceled) {
      ui.result = null;
      toast(`Nodošana atsaukta: ${r.moved.length} faili atpakaļ SERVERIEM${r.trashed === false ? ` (mapi neizdevās pārvietot uz miskasti: ${r.trashError})` : ''}`);
      await rescan();
      await loadPlan();
    }
  } catch (e) { toast(e.message, 'danger'); }
  ui.busy = false;
  render();
}

async function doGala() {
  const ui = state.ui.dl;
  ui.busy = true;
  progress = null;
  render();
  try {
    await flushSave();
    const r = await call('delivery:gala', state.root, state.data);
    ui.gala = r;
    toast(`Gala komplekts: ${r.folder.split('/').pop()} (${r.items.length} faili)`);
    await rescan();
    await loadPlan();
    ui.galaClean = await call('delivery:galaCleanup', state.root, state.data);
  } catch (e) { toast(e.message, 'danger'); }
  ui.busy = false;
  render();
}

async function loadGalaClean() {
  const ui = state.ui.dl;
  try { ui.galaClean = await call('delivery:galaCleanup', state.root, state.data); } catch { ui.galaClean = { gala: null, files: [] }; }
  render();
}

async function doGalaClean() {
  const ui = state.ui.dl;
  const files = (ui.galaClean && ui.galaClean.files) || [];
  if (!files.length) return;
  const bytes = files.reduce((n, f) => n + (f.size || 0), 0);
  const r = await call('files:trash', state.root, files.map((f) => f.rel), {
    title: `Sakopt ${files.length} vecās nodotās versijas?`,
    detail: `Paliek gala komplekts (${ui.galaClean.gala}) un vēl nenodotie renderi. Līdz ${fmtSize(bytes)} (APFS klonu vieta ir kopīga — atbrīvojas tikai tā, kas nav arī gala komplektā).`,
  });
  if (r && r.trashed && r.trashed.length) toast(`Uz miskasti: ${r.trashed.length} faili`);
  await rescan();
  await loadGalaClean();
}

export function renderVideotiem() {
  const ui = (state.ui.dl = state.ui.dl || { plan: null, sel: {}, note: '', result: null, busy: false, loading: false, galaClean: null });
  if (!ui.plan && !ui.loading && state.root) setTimeout(loadPlan, 0);
  if (!ui.galaClean && state.root) { ui.galaClean = { gala: null, files: [] }; setTimeout(loadGalaClean, 0); }
  return h('div', { class: 'container container--wide stack-8' },
    h('div', { class: 'stack-1' },
      h('h1', { class: 'heading' }, 'Videotiem'),
      h('p', { class: 'ui-muted', style: { margin: 0 } }, 'Nodošana mediju servera operatoram. Rīks pārbauda failus un pārvieto nododamos uz jaunu mapi RENDER/SERVERIEM/NODOTS/ (numurēti: 001_saule_v04.mov) ar izmainas.txt un cue sheet. SERVERIEM paliek tikai vēl nenodotie renderi. AE, audio, build un stage faili netiek aiztikti.')),
    ui.result ? resultBlock(ui) : null,
    deliverBlock(ui),
    nowBlock(ui),
    galaBlock(ui),
    historyBlock(ui));
}

const LEVEL = { error: 'danger', warn: 'warning', info: '' };
const CHANGE = { jauns: ['Jauns', 'accent'], aizstāt: ['Aizstāt', 'warning'], pārnumurēts: ['Pārnumurēts', 'warning'] };

/** Tehniskā rinda: kodeks · izmērs · fps · alfa · ilgums · faila izmērs · audio. Nesakrītošais — oranžs ar gaidīto. */
function techLine(t) {
  if (!t) return null;
  const chip = (x, title) => {
    if (!x || !x.v) return null;
    const bad = x.ok === false;
    return h('span', { class: `tech ${bad ? 'is-bad' : x.ok ? 'is-ok' : ''}`, title: title || (bad && x.want ? `Gaidīts: ${x.want}` : null) },
      x.v, bad && x.want ? h('span', { class: 'tech__want' }, ` (${x.want})`) : null);
  };
  return h('span', { class: 'tech-line' },
    chip(t.codec, t.codec && t.codec.want ? `Projektā: ${t.codec.want}` : null),
    chip(t.size),
    chip(t.fps),
    chip({ ...t.alpha, v: `${t.alpha.v} · ${t.alpha.how}` }, `${t.alpha.how}${t.alpha.ok === false ? ` — ${t.alpha.want}` : ''}`),
    chip(t.duration),
    t.bytes ? h('span', { class: 'tech' }, fmtSize(t.bytes)) : null,
    t.audio ? h('span', { class: 'tech' }, t.audio) : null);
}

/** "Saule" vai "Saule · MAIN". */
const ttl = (r) => `${r.title}${r.screenName ? ` · ${r.screenName}` : ''}`;

function deliverBlock(ui) {
  const pl = ui.plan;
  const head = h('div', { class: 'row-gap' },
    h('h2', { class: 'title', style: { flex: 1 } }, 'Nodot operatoram'),
    btn('Pārbaudīt vēlreiz', loadPlan, { iconName: 'refresh', disabled: ui.loading || ui.busy, title: 'Nolasīt server failus un pārbaudīt no jauna' }));
  if (!pl) return h('section', { class: 'panel stack-4' }, head, h('p', { class: 'ui-muted' }, ui.loading ? 'Pārbauda server failus (kodeks, izmērs, fps, alfa, ilgums)…' : 'Nolasa…'));
  const chosen = pl.rows.filter((r) => ui.sel[r.key] && r.file);
  const bytes = chosen.reduce((n, r) => n + (r.file.size || 0), 0);
  const warnN = chosen.reduce((n, r) => n + r.checks.filter((c) => c.level !== 'info').length, 0);
  const again = chosen.filter((r) => r.file.delivered).length;
  const cols = '28px 44px minmax(130px,0.8fr) minmax(320px,2.6fr) 110px minmax(120px,0.8fr)';
  const all = pl.rows.filter((r) => r.file);
  return h('section', { class: 'panel stack-4' }, head,
    h('p', { class: 'ui-muted small', style: { margin: 0 } }, 'Pēc noklusējuma atzīmēti numuri, kuru server fails (★ vai jaunākais) vēl nav pie operatora vai kuriem mainījies numurs. Oranžs — nesakrīt ar projektu (iekavās — gaidītais).'),
    h('div', { class: 'list' },
      h('div', { class: 'dl-row grid-head', style: { gridTemplateColumns: cols } },
        h('input', { type: 'checkbox', 'aria-label': 'Atzīmēt visus', checked: all.length && all.every((r) => ui.sel[r.key]), onChange: (e) => { all.forEach((r) => { ui.sel[r.key] = e.target.checked; }); render(); } }),
        ['Nr.', 'Numurs', 'Nodotais fails un tehniskie dati', 'Serverī tagad', 'Pārbaude'].map((x) => h('span', { class: 'ui-overline' }, x))),
      pl.rows.map((r) => {
        const [cl, ct] = r.change ? CHANGE[r.change] : [null, null];
        const probs = r.checks.filter((c) => c.level !== 'info');
        const infos = r.checks.filter((c) => c.level === 'info' && c.kind !== 'codec'); // kodeks redzams tehniskajā rindā
        return h('div', { class: `dl-row ${ui.sel[r.key] ? '' : 'is-off'}`, style: { gridTemplateColumns: cols } },
          h('input', { type: 'checkbox', checked: !!ui.sel[r.key], disabled: !r.file, 'aria-label': `Nodot ${ttl(r)}`, onChange: (e) => { ui.sel[r.key] = e.target.checked; render(); } }),
          h('span', { class: 'ui-tc' }, r.nr),
          h('button', { class: 'ui-link ellipsis', type: 'button', style: { textAlign: 'left', color: 'var(--ink)' }, title: 'Atvērt numuru', onClick: () => navigate('cue', { cueId: r.cue }) }, ttl(r)),
          h('span', { class: 'stack-1', style: { minWidth: 0 } },
            r.name ? h('span', { class: 'ui-tc ellipsis', title: `← ${r.file.rel}` }, r.name) : h('span', { class: 'ui-muted' }, '—'),
            r.file ? h('span', { class: 'ui-muted small ellipsis', title: r.file.rel }, `${r.file.final ? '★ ' : ''}${r.file.name}${r.file.delivered ? ` · jau mapē ${r.file.delivered}` : ''}`) : null,
            techLine(r.tech)),
          h('span', { class: 'stack-0' },
            r.prev ? h('span', { class: 'ui-tc small' }, `${ver(r.prev.version)}${r.prev.number !== r.nr ? ` (${r.prev.number})` : ''}`) : h('span', { class: 'ui-muted small' }, 'nav'),
            cl ? badge(cl, ct) : r.file ? h('span', { class: 'ui-muted small' }, 'aktuāls') : null),
          h('span', { class: 'dl-checks' },
            !r.file ? r.checks.map((c) => badge(c.text, LEVEL[c.level]))
              : probs.length ? h('span', { title: probs.map((c) => c.text).join('\n') }, badge(`${probs.length} ${probs.length === 1 ? 'brīdinājums' : 'brīdinājumi'}`, 'warning'))
                : badge('Kārtībā', 'success'),
            infos.map((c) => h('span', { class: 'ui-muted small' }, c.text))));
      })),
    pl.removed.length ? h('div', { class: 'notice' }, badge('Vairs nav projektā', 'warning'),
      h('span', null, `Serverī vēl ir: ${pl.removed.map((r) => `${r.prev.number} ${r.title}`).join(', ')} — izmainas.txt to pieminēs.`)) : null,
    h('div', { class: 'row-gap' },
      h('input', { class: 'ui-input', style: { flex: '1 1 260px' }, placeholder: 'Piezīme operatoram (neobligāti)', value: ui.note || '', 'aria-label': 'Piezīme operatoram', onInput: (e) => { ui.note = e.target.value; } }),
      btn(ui.busy ? 'Nodod…' : `Nodot (${chosen.length} · ${fmtSize(bytes)})`, () => doCreate('folder'), { kind: 'primary', iconName: 'folder', disabled: ui.busy || !chosen.length,
        title: 'Pārvieto izvēlētos server failus uz jaunu mapi RENDER/SERVERIEM/NODOTS/<projekts>_nodots_<NN>_<datums>/ (numurēti) + izmainas.txt, cue_sheet.csv. Tajā pašā diskā — uzreiz, bez papildu vietas. Atsaukt var ar "Atsaukt nodošanu".' }),
      btn('Atzīmēt kā nodotu', () => doCreate('manual'), { kind: 'ghost', disabled: ui.busy || !chosen.length, title: 'Ja failus aizsūtīji garām rīkam: tikai ieraksta žurnālā (faili paliek, kur ir).' })),
    again && pl.canClone === false ? h('p', { class: 'small', style: { margin: 0, color: 'var(--warning)' } },
      `${again} jau nodoti faili (piem. pārnumurēti): disks neprot APFS klonus (exFAT?) — tos pārvietos no vecās nodošanas mapes uz jauno (vēsture paliek žurnālā).`) : null,
    ui.busy ? h('p', { id: 'dl-progress', class: 'ui-muted small', style: { margin: 0 } }, progress ? `${progress.i}/${progress.n}: ${progress.name}` : 'Sāk…') : null,
    warnN ? h('p', { class: 'small', style: { margin: 0, color: 'var(--warning)' } }, `Izvēlētajiem failiem ${warnN} brīdinājumi — pārbaudi pirms nodošanas (nodot var arī tā).`) : null);
}

function resultBlock(ui) {
  const r = ui.result;
  const latest = ((state.deliv && state.deliv.deliveries) || []).slice(-1)[0];
  const isLatest = latest && r.folder.endsWith(latest.folder);
  return h('section', { class: 'panel stack-3' },
    h('div', { class: 'row-gap' },
      badge('Nodots', 'success'),
      h('span', { class: 'ui-tc' }, r.folder),
      h('span', { style: { flex: 1 } }),
      btn('Atvērt mapi', () => call('shell:openRel', state.root, r.folder), { iconName: 'folder' }),
      isLatest ? btn('Atsaukt nodošanu', doUndo, { kind: 'ghost', disabled: ui.busy, title: 'Faili atpakaļ uz SERVERIEM ar sākotnējiem nosaukumiem; mape — uz miskasti (ar apstiprinājumu).' }) : null,
      btn('', () => { ui.result = null; render(); }, { kind: 'ghost', iconName: 'x', title: 'Aizvērt' })),
    r.tagged === false ? h('span', { class: 'ui-muted small' }, 'Finder birku neizdevās uzlikt (jaunākā mape ir pēdējā sarakstā).') : null,
    h('pre', { class: 'structure-list', style: { maxHeight: '260px', overflow: 'auto' } }, r.changesText));
}

function galaBlock(ui) {
  const galas = (state.deliv && state.deliv.galas) || [];
  const last = galas[galas.length - 1];
  const delivered = Object.keys((state.deliv && state.deliv.now) || {}).length;
  const gc = ui.galaClean || { files: [] };
  const bytes = gc.files.reduce((n, f) => n + (f.size || 0), 0);
  return h('section', { class: 'panel stack-3' },
    h('div', { class: 'row-gap' },
      h('h2', { class: 'title', style: { flex: 1 } }, 'Gala komplekts'),
      btn(ui.busy ? 'Veido…' : 'Izveidot gala komplektu', doGala, { iconName: 'folder', disabled: ui.busy || !delivered,
        title: 'Katra numura pēdējā nodotā versija vienā mapē RENDER/SERVERIEM/GALA_<projekts>_<datums>/ pēc pašreizējās secības + cue_sheet.csv. APFS — kloni (vietu neaizņem); citādi — pārvieto.' })),
    h('p', { class: 'ui-muted small', style: { margin: 0 } }, 'Pirms arhivēšanas: visi pēdējie nodotie faili vienuviet. Nodošanas mapes un vēsture paliek. Pēc tam vecās nodotās versijas var sakopt (uz miskasti).'),
    last ? h('div', { class: 'row-gap' },
      badge('Pēdējais', 'success'), h('span', { class: 'ui-tc' }, last.folder),
      h('span', { class: 'ui-muted small' }, `${(last.items || []).length} faili${(last.missing || []).length ? ` · nav nodoti: ${last.missing.join(', ')}` : ''}`),
      h('span', { style: { flex: 1 } }),
      btn('', () => call('shell:openRel', state.root, last.rel), { size: 'sm', kind: 'ghost', iconName: 'folder', title: 'Atvērt mapi' })) : null,
    ui.gala && ui.gala.moved ? h('p', { class: 'small', style: { margin: 0, color: 'var(--warning)' } }, `${ui.gala.moved} faili pārvietoti (disks neprot klonus) — nodošanas mapēs tos vairs neatradīsi, tie ir gala komplektā.`) : null,
    last ? h('div', { class: 'row-gap' },
      btn(`Sakopt vecās nodotās versijas…${gc.files.length ? ` (${gc.files.length} · līdz ${fmtSize(bytes)})` : ''}`, doGalaClean, { size: 'sm', iconName: 'trash', disabled: ui.busy || !gc.files.length,
        title: 'Nodotās versijas, kas nav jaunākajā gala komplektā → macOS miskaste (ar sarakstu un apstiprinājumu). Gala komplekts un vēl nenodotie renderi paliek.' }),
      gc.files.length ? null : h('span', { class: 'ui-muted small' }, 'Nav ko sakopt.')) : null);
}

function nowBlock() {
  const d = state.data;
  const now = (state.deliv && state.deliv.now) || {};
  const order = d.setlists.find((s) => s.id === d.activeSetlist).order.filter((id) => d.cues[id]);
  const cols = '56px minmax(160px,1fr) minmax(200px,1.4fr) 120px minmax(200px,1.2fr)';
  const fmtD = (iso) => { const x = new Date(iso); return `${String(x.getDate()).padStart(2, '0')}.${String(x.getMonth() + 1).padStart(2, '0')}.${x.getFullYear()}`; };
  return h('section', { class: 'panel stack-4' },
    h('div', { class: 'row-gap' },
      h('h2', { class: 'title', style: { flex: 1 } }, 'Serverī tagad'),
      btn('Eksportēt sarakstu (CSV)', async () => {
        try { const f = await call('delivery:exportNow', state.root, state.data); call('shell:show', f); toast(`Saglabāts: ${f.split('/').pop()}`); } catch (e) { toast(e.message, 'danger'); }
      }, { iconName: 'upload', title: 'Operatoram salīdzināšanai: kurš fails pašlaik ir serverī' })),
    Object.keys(now).length ? h('div', { class: 'list' },
      h('div', { class: 'dl-row grid-head', style: { gridTemplateColumns: cols } }, ['Nr.', 'Numurs', 'Serverī', 'Nodots', 'Stāvoklis'].map((x) => h('span', { class: 'ui-overline' }, x))),
      order.flatMap((id, i) => screenList().map((scr) => ({ id, i, scr }))).map(({ id, i, scr }) => {
        const n = now[scr.index ? `${id}@${scr.id}` : id];
        const s = state.scan && state.scan.cues[id];
        const act = s && s.active[roleKey('server', scr)];
        const nr = String(i + 1).padStart(3, '0');
        let st;
        if (!n) st = act ? badge('Nav nodots', 'danger') : h('span', { class: 'ui-muted small' }, 'nav server faila');
        else if (act && (act.origRel || act.rel) !== n.source) st = badge(`${act.final ? 'Gala' : 'Jaunākā'} ${ver(act.version)} — nav nodota`, 'warning');
        else if (n.number !== nr) st = badge(`Numurs mainījies: ${n.number} → ${nr}`, 'warning');
        else st = badge('Aktuāls', 'success');
        return h('div', { class: 'dl-row', style: { gridTemplateColumns: cols } },
          h('span', { class: 'ui-tc' }, n ? n.number : nr),
          h('span', { class: 'ellipsis' }, `${d.cues[id].title}${isMulti() ? ` · ${scr.name}` : ''}`),
          h('span', { class: 'ui-tc ellipsis small', title: n ? `← ${n.source}` : '' }, n ? n.file : '—'),
          h('span', { class: 'ui-muted small' }, n ? `${fmtD(n.deliveredAt)}${n.method === 'manual' ? ' (ar roku)' : ''}` : ''),
          st);
      })) : h('p', { class: 'ui-muted', style: { margin: 0 } }, 'Vēl nekas nav nodots.'));
}

function historyBlock(ui) {
  const list = ((state.deliv && state.deliv.deliveries) || []).slice().reverse();
  if (!list.length) return null;
  const k = 'dl:hist';
  const open = (state.ui.open || {})[k];
  const fmt = (iso) => { const x = new Date(iso); return `${String(x.getDate()).padStart(2, '0')}.${String(x.getMonth() + 1).padStart(2, '0')}.${x.getFullYear()} ${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`; };
  return h('section', { class: 'stack-2' },
    h('button', { class: 'collapse-head', type: 'button', 'aria-expanded': String(!!open), onClick: () => { state.ui.open = { ...(state.ui.open || {}), [k]: !open }; render(); } },
      icon(open ? 'chevronDown' : 'chevronRight', { style: { color: 'var(--ink-muted)' } }), h('h3', { class: 'subtitle' }, `Nodošanu žurnāls (${list.length})`)),
    open ? h('div', { class: 'list' }, list.map((d, i) => h('div', { class: 'dl-row', style: { gridTemplateColumns: 'minmax(220px,1.2fr) 130px 110px minmax(0,1.6fr) auto auto' } },
      h('span', { class: 'ui-tc ellipsis', title: d.rel }, d.folder),
      h('span', { class: 'ui-muted small' }, fmt(d.createdAt)),
      h('span', { class: 'ui-muted small' }, d.method === 'manual' ? 'atzīmēts ar roku' : `${(d.items || []).length} faili`),
      h('span', { class: 'ui-muted small ellipsis' }, [(d.items || []).map((x) => x.file).join(', '), d.note].filter(Boolean).join(' · ')),
      i === 0 ? btn('Atsaukt', doUndo, { size: 'sm', kind: 'ghost', disabled: ui.busy, title: 'Atsaukt pēdējo nodošanu: faili atpakaļ uz SERVERIEM ar sākotnējiem nosaukumiem; mape — uz miskasti (ar apstiprinājumu).' }) : h('span'),
      btn('', () => call('shell:openRel', state.root, d.rel), { size: 'sm', kind: 'ghost', iconName: 'folder', title: 'Atvērt mapi' })))) : null);
}
