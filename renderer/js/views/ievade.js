// Projekta dati (agrāk "Ievade", "Projekts"): pasākums, setlist ielīmēšana, tehniskie dati, materiālu ievilkšana,
// jaunam projektam — poga "Izveidot mapju struktūru", pēc tam — pamācība "Kas tālāk".
import { h, btn, badge, field, icon, folderBtn, fmtDur, parseDur, fmtSize, debounce } from '../dom.js';
import { missingFoldersNotice } from '../health.js';
import { state, call, saveSoon, flushSave, render, rescan, toast, navigate, createFromDraft, applyPins } from '../app.js';
import { isMulti, screenList, fileBase } from '../screens.js';
import { MAX_SCREENS, toFileName, checkFileName, sameFileName } from '../screen-rules.js';
import { cueNumbers } from './cue.js';
import { aeRunButton, installAePanel, AE_LABELS, AE_ORDER } from '../ae.js';

const TYPES = [['koncerts', 'Koncerts'], ['izrade', 'Izrāde'], ['opera', 'Opera'], ['cits', 'Cits']];
const CUE_TYPES = ['dziesma', 'intro', 'pāreja', 'aina', 'pauze', 'runa', 'encore', 'cits'];
const FPS = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60];
const CODECS = ['DXV3', 'DXV3 HQ', 'HAP', 'HAP Alpha', 'HAP Q', 'HAP Q Alpha', 'ProRes 422 HQ', 'ProRes 4444', 'H.264', 'H.265', 'NotchLC', 'Cits'];
const SERVERS = ['Resolume Arena', 'disguise', 'Pixera', 'Watchout', 'Millumin', 'QLab', 'Hippotizer', 'Modulo Pi', 'Madrix'];
// Sinhronizācija: populārākie + "Cits" (brīvs teksts). Taimkods → numuru Trigger pēc noklusējuma "timecode".
const SYNC = [
  ['LTC taimkods', 'timecode'], ['MIDI taimkods (MTC)', 'timecode'], ['Manuāli (operators, GO)', 'manuāli'],
  ['Click / playback', 'click'], ['OSC', 'OSC'], ['MIDI notes / Program change', 'MIDI'], ['Art-Net / DMX', ''],
];

function input(obj, key, opts = {}) {
  const { type = 'text', parse = (v) => v, cls = '', placeholder = null, onChange = null, list = null } = opts;
  return h('input', {
    class: `ui-input ${cls}`, type, value: obj[key] ?? '', placeholder, list,
    onInput: (e) => { obj[key] = parse(e.target.value); saveSoon(); if (onChange) onChange(); },
  });
}

function select(obj, key, options, { parse = (v) => v, onChange = null } = {}) {
  return h('select', {
    class: 'ui-input',
    onChange: (e) => { obj[key] = parse(e.target.value); saveSoon(); if (onChange) onChange(); },
  }, options.map((o) => {
    const [v, l] = Array.isArray(o) ? o : [o, o];
    return h('option', { value: v, selected: String(obj[key]) === String(v) }, l);
  }));
}

function section(nr, title, badges, ...body) {
  return h('section', { class: 'panel stack-4', id: `sec-${nr}` },
    h('div', { class: 'row-gap' },
      h('span', { class: 'ui-tc ui-muted' }, String(nr)),
      h('h2', { class: 'title', style: { flex: 1 } }, title),
      badges),
    ...body);
}

export function renderIevade() {
  const d = state.data;
  return h('div', { class: 'container stack-6' },
    h('div', { class: 'row-gap', style: { alignItems: 'flex-end' } },
      h('div', { class: 'stack-1', style: { flex: '1 1 520px' } },
        h('h1', { class: 'heading' }, 'Projekta dati'),
        h('p', { class: 'ui-muted', style: { margin: 0 } }, state.draft
          ? 'Ievadi pasākumu, setlist un tehniskos datus. Kad gatavs — apakšā "Izveidot mapju struktūru". Līdz tam uz diska nekas netiek veidots; melnraksts saglabājas automātiski.'
          : 'Viss sākotnējais materiāls vienā vietā: pasākums, setlist, tehniskie dati un faili. Vēlāk šeit var iemest arī jaunus materiālus. Izmaiņas saglabājas automātiski.')),
      h('div', { class: 'row-gap' }, badge('Tu — tavs darbs'), badge('Auto — izdara rīks', 'accent'))),
    state.draft ? null : missingFoldersNotice(state),
    eventSection(d),
    setlistSection(d),
    techSection(d),
    materialsSection(d),
    state.draft ? createSection(d) : guideSection());
}

// ---------- jauns projekts: mapju struktūra ----------
function createSection(d) {
  const p = d.project;
  const month = (p.event.date || '').slice(0, 7) || new Date().toISOString().slice(0, 7);
  const short = (p.title || 'Projekts').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'Projekts';
  const order = d.setlists.find((s) => s.id === d.activeSetlist).order.filter((id) => d.cues[id]);
  const cueLines = order.length
    ? order.slice(0, 8).map((id) => `    ${d.cues[id].folder.split('/').pop()}/   audio/ bildes/ prerender/ stock/ references/`).join('\n') + (order.length > 8 ? `\n    … un vēl ${order.length - 8} numuri` : '')
    : '    (numuru mapes — kad būs setlist)';
  const target = state.draftTarget;
  const tree = [
    target ? `${target.split('/').pop()}/` : `${month}_${short}/`,
    '  MATERIALI/',
    '    _kopejie/      audio/ bildes/ prerender/ stock/',
    '    _references/',
    cueLines,
    '  PROJEKTI/',
    '    AE/            6 AE skripti (AE projekti — ar skriptiem)',
    '    Cuerator/      projekta fails (project.json), rezerves kopijas',
    '  RENDER/',
    '    BUILD/  STAGE/  SERVERIEM/',
    '  SKATUVE/',
    '    3D/  bildes/  mapping/  rasejumi/',
  ].join('\n');
  const ready = !!(p.title || '').trim();
  const ask = state.ui.createAsk;
  return h('section', { class: 'panel stack-4', id: 'create-section' },
    h('div', { class: 'row-gap' }, h('span', { class: 'ui-tc ui-muted' }, '5'), h('h2', { class: 'title', style: { flex: 1 } }, 'Mapju struktūra'), badge('Auto', 'accent')),
    h('p', { style: { margin: 0 } }, target
      ? `Kad pamatdati ievadīti — rīks izveidos šādu struktūru tieši izvēlētajā mapē (${target}). AE projektus rīks neveido; AE skripti tiek ielikti PROJEKTI/AE (pamācība parādīsies šeit pēc izveides).`
      : 'Kad pamatdati ievadīti, izvēlies vietu diskā — rīks izveidos šādu struktūru. Esošus failus tas neaiztiek. AE projektus rīks neveido; AE skripti tiek ielikti PROJEKTI/AE (pamācība parādīsies šeit pēc izveides).'),
    h('pre', { class: 'structure-list' }, tree),
    h('div', { class: 'row-gap' },
      btn('Izveidot mapju struktūru', async () => {
        // 0.9.4 (K1): ielīmēts, bet neapstiprināts setlist → jautā, vai izveidot arī numurus
        const sl = state.ui.sl;
        if (sl && (sl.rows || []).some((r) => r.include) && !state.ui.createAsk) { state.ui.createAsk = true; render(); return; }
        try { await createFromDraft(); } catch (e) { toast(e.message, 'danger'); }
      }, { kind: 'primary', size: 'lg', iconName: 'folder', disabled: !ready, id: 'create-btn' }),
      h('span', { class: 'row-gap', id: 'create-hint', style: { display: ready ? 'none' : '' } },
        h('span', { class: 'ui-muted small' }, 'Vispirms ieraksti projekta nosaukumu (1. sadaļa, "Nosaukums").'),
        btn('Uz nosaukumu', () => { const el = document.querySelector('.grid-fields input'); if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); } }, { size: 'sm', kind: 'ghost' }))),
    ask ? h('div', { class: 'box row-gap', role: 'alert' },
      h('span', { style: { flex: 1 } }, 'Setlist ir ielīmēts, bet nav apstiprināts. Izveidot arī numurus (mapes katram)?'),
      btn('Jā, izveidot numurus', async () => {
        try {
          const sl = state.ui.sl;
          const r = await call('setlist:apply', null, state.data, sl.rows, 'merge');
          state.data = r.data; sl.text = ''; sl.rows = []; state.ui.createAsk = false;
          await createFromDraft();
        } catch (e) { toast(e.message, 'danger'); }
      }, { size: 'sm', kind: 'primary' }),
      btn('Tikai mapes', async () => { state.ui.createAsk = false; try { await createFromDraft(); } catch (e) { toast(e.message, 'danger'); } }, { size: 'sm' }),
      btn('Atcelt', () => { state.ui.createAsk = false; render(); }, { size: 'sm', kind: 'ghost' })) : null);
}

/** K1 (0.9.4): poga "Izveidot mapju struktūru" kļūst aktīva uzreiz, kad nosaukums ievadīts (iepriekš — tikai pēc kāda cita pārzīmējuma). */
function refreshCreate() {
  const ok = !!((state.data && state.data.project.title) || '').trim();
  const b = document.getElementById('create-btn');
  if (b) b.disabled = !ok;
  const t = document.getElementById('create-hint');
  if (t) t.style.display = ok ? 'none' : '';
}

// ---------- 5. sadaļa "Tālākās darbības: After Effects" (0.6.1, -8 lēmums 2026-12-02) ----------
// Soļi pēc darba gaitas bez virsrakstiem (darbības nosaukums ir uz pogas); pogas gar labo malu; tie paši nosaukumi, secība un
// skaidrojumi kā AE panelī. step — skripta numurs mapē PROJEKTI/AE (secība sarakstā ir cita).
const aeSteps = () => [
  { step: 1, label: AE_LABELS[1], text: ['Šī poga tukšā AE projektā izveidos mapping kompozīcijas pēc izmēriem, ko esi ievadījis projekta datos. Uzbūvē ekrānus pēc mapping. ', h('code', null, 'MAPPING_stage'), ' ieliec skatuves bildi un uzliec ekrānus savās vietās. Ja render mapping ir atsevišķs, ekrānus saliec arī ', h('code', null, 'MAPPING_server'), '. Saglabā.'] },
  { step: 2, label: AE_LABELS[2], text: ['Izveido jaunu AE projektu. Šī poga izveidos kompozīcijas katram numuram tavā AE projektā. Animācijas veido ', h('code', null, '_build'), ' kompozīcijās. Katra numura ', h('code', null, '_stage'), ' ir tava ', h('code', null, 'MAPPING_stage'), ' kopija ar šī numura video.'] },
  { step: 3, label: AE_LABELS[3], text: 'Šī poga nosūtīs iezīmētās AE kompozīcijas uz Render Queue. Faili tiks renderēti attiecīgajās mapēs ar nākamo versijas numuru. Servera faili ir bez skaņas.' },
  { step: 4, label: AE_LABELS[4], text: 'Sūta komentārus no rīka uz AE. Tavi komentāri kļūst par sarkaniem marķieriem, pasūtītāja par ciāniem; izdarīto (✓) marķierus noņem.' },
  { step: 5, label: AE_LABELS[5], text: ['Ja vēlāk maini mapping, šī poga atjauno numurus; izvēlies, kuriem. ', h('code', null, '_build'), ' mainās tikai izmērs, tavas animācijas paliek. ', h('code', null, '_server'), ' un ', h('code', null, '_stage'), ' uztaisa no jauna, vecās paliek AE projektā. Pie numuriem ar veciem renderiem rīks rādīs "renderē no jauna".'] },
  { step: 6, label: AE_LABELS[6], text: 'Ieliek AE projektā numuru failus no mapes MATERIALI, un audio uzreiz nonāk build kompozīcijā. Kad pienāk jauni faili, spied vēlreiz: esošos nedublē.' },
];

/** 2 (0.9.4): AE "Mapping projekts" izmērus ņem no Tehniskajiem datiem; ja to nav — 1920×1080. Poga netiek bloķēta. */
function mappingSizeWarning() {
  const t = state.data.tech;
  const multi = isMulti();
  const lack = (o) => !(o.width && o.height);
  const miss = multi ? screenList().flatMap((s) => [lack(s.output) ? s.name : null, s.compact && lack(s.serverOutput) ? `${s.name} render mapping` : null]).filter(Boolean) : [];
  if (!multi && !(t.output && t.output.width && t.output.height)) miss.push('Build');
  if (!multi && state.data.settings.serverMapping === 'compact' && !(t.serverOutput && t.serverOutput.width && t.serverOutput.height)) miss.push('Server');
  if (!miss.length) return null;
  return h('div', { class: 'notice', role: 'status' }, badge('Izmēri', 'warning'),
    h('span', null, `${multi ? `${miss.join(', ')}:` : miss.join(' un ')} izmērs nav ievadīts — mapping kompozīcijas būs 1920×1080.`),
    btn('Ievadīt izmērus', () => { const el = document.getElementById('sec-3'); if (el) el.scrollIntoView({ block: 'start' }); }, { size: 'sm', kind: 'ghost' }));
}

function guideSection() {
  const scripts = (state.scan && state.scan.aeScripts) || [];
  const ae = state.data.settings.folders.ae;
  const missing = [1, 2, 3, 4, 5, 6].some((n) => !scripts.find((x) => x.step === n));
  const outdated = scripts.filter((x) => x.outdated);
  return section(5, 'Tālākās darbības: After Effects', folderBtn(() => call('shell:openRel', state.root, ae), 'Atvērt AE mapi'),
    missing && state.scan ? h('div', { class: 'notice' }, badge('Trūkst skriptu', 'warning'),
      h('span', null, `Mapē ${ae} nav visu 6 AE skriptu.`), h('span', { style: { flex: 1 } }),
      btn('Ielikt AE skriptus mapē', async () => {
        try {
          await flushSave();
          const c = await call('project:ensureAeScripts', state.root, state.data);
          toast(c.length ? `Ielikts: ${c.map((x) => x.split('/').pop()).join(', ')}` : 'Skripti jau ir mapē');
          rescan();
        } catch (e) { toast(e.message, 'danger'); }
      }, { size: 'sm', iconName: 'plus', title: 'Nokopē rīka AE skriptus uz PROJEKTI/AE. Esošos failus neaiztiek.' })) : null,
    outdated.length ? h('div', { class: 'notice' }, badge('Jaunāka versija', 'warning'),
      h('span', null, `Rīkam ir jaunāki skripti: ${outdated.map((x) => `${x.name} (mapē v${x.version}, rīkā v${x.bundledVersion})`).join(', ')}.`),
      h('span', { style: { flex: 1 } }),
      btn('Atjaunināt', async () => {
        try {
          await flushSave();
          const r = await call('files:trash', state.root, outdated.map((x) => x.rel), { title: 'Atjaunināt AE skriptus?', detail: 'Vecās versijas aizies uz macOS miskasti, to vietā ieliks rīka jaunākās. Ja vecajā skriptā biji mainījis iestatījumus (piem. veidņu nosaukumus), pārnes tos.' });
          if (r && r.trashed && r.trashed.length) {
            const c = await call('project:ensureAeScripts', state.root, state.data);
            toast(`Atjaunināts: ${c.map((x) => x.split('/').pop()).join(', ')}`);
          }
          rescan();
        } catch (e) { toast(e.message, 'danger'); }
      }, { size: 'sm', title: 'Vecos skriptus — uz miskasti (ar apstiprinājumu), jaunos — mapē PROJEKTI/AE' })) : null,
    h('div', { class: 'guide' },
      AE_ORDER.map((n) => aeSteps().find((x) => x.step === n)).map((s, i) => h('div', { class: 'guide__row' },
        h('span', { class: 'guide__nr' }, `${i + 1}.`),
        h('div', { class: 'guide__text' }, h('p', { style: { margin: 0 } }, s.text), s.step === 1 ? mappingSizeWarning() : null),
        aeRunButton(s.step, s.label))),
      h('div', { class: 'guide__row guide__row--panel' },
        icon('grid'),
        h('div', { class: 'guide__text' },
          h('strong', null, 'Cuerator panelis After Effects'),
          h('div', null, 'Tās pašas 6 pogas pašā AE: Window → Cuerator. Vienreiz, visām AE versijām.')),
        btn('Uzstādīt paneli AE', installAePanel, { size: 'sm', title: 'Iekopē paneli visās instalētajās AE versijās (macOS var prasīt paroli — vienu reizi visām)' }))),
    h('p', { class: 'ui-muted small', style: { margin: 0 } }, 'Pirmajā reizē macOS jautās, vai Cuerator drīkst vadīt AE. Atļauj.'));
}

// ---------- 1. Pasākums ----------
function eventSection(d) {
  const p = d.project;
  const mainLabel = p.type === 'koncerts' ? 'Koncerts' : 'Pirmizrāde';
  return section(1, 'Pasākums', badge('Tu · ~1 min'),
    h('div', { class: 'grid-fields' },
      field('Nosaukums', input(p, 'title', { onChange: refreshCreate })),
      field('Tips', select(p, 'type', TYPES, { onChange: () => render() })),
      field('Vieta', input(p, 'venue')),
      field('Klients', input(p, 'client'))),
    h('div', { class: 'row-gap', style: { alignItems: 'flex-end' } },
      field(`${mainLabel} — datums`, input(p.event, 'date', { type: 'date' })),
      field('Sākums', input(p.event, 'time', { type: 'time', cls: 'ui-input--tc' }))),
    rehearsals(d),
    // 1 (0.9.4): projekta piezīmes (brīvs teksts; autosave) — rāda Setlist pasākuma blokā; klientam nerāda
    h('div', { class: 'ui-field' },
      h('label', { for: 'proj-notes' }, 'Piezīmes'),
      h('textarea', { id: 'proj-notes', class: 'ui-input', rows: 3, placeholder: 'Piemēram: kontakti, loģistika, ko nedrīkst aizmirst', onInput: (e) => { p.notes = e.target.value; saveSoon(); } }, p.notes || '')));
}

function rehearsals(d) {
  const list = d.project.rehearsals;
  const ui = (state.ui.reh = state.ui.reh || { open: null });
  const fmt = (iso) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}` : '—');
  const range = list.length ? `${fmt(list.map((r) => r.from).filter(Boolean).sort()[0])}–${fmt(list.map((r) => r.to || r.from).filter(Boolean).sort().pop())}` : '';
  return h('div', { class: 'stack-2' },
    h('span', { class: 'ui-overline' }, `Mēģinājumi · ${list.length}${range ? ' · ' + range : ''}`),
    list.length ? h('div', { class: 'list' }, list.map((r, i) => {
      const open = ui.open === i;
      const label = r.to && r.to !== r.from ? `${fmt(r.from)}–${fmt(r.to)}` : fmt(r.from);
      return h('div', { class: `reh ${open ? 'is-open' : ''}` },
        h('button', { class: 'reh__row', type: 'button', 'aria-expanded': String(open), onClick: () => { ui.open = open ? null : i; render(); } },
          h('span', { class: 'ui-tc' }, label),
          h('span', { class: 'ui-tc ui-muted' }, r.timeFrom || r.timeTo ? `${r.timeFrom || ''}–${r.timeTo || ''}` : 'visu dienu'),
          h('span', { class: 'ellipsis' }, r.note || h('span', { class: 'ui-muted' }, 'bez piezīmes')),
          icon(open ? 'chevronDown' : 'chevronRight', { style: { color: 'var(--ink-muted)' } })),
        open ? h('div', { class: 'reh__edit' },
          h('label', { class: 'row-gap', style: { gap: 'var(--space-2)', height: 'var(--control-md)', alignSelf: 'end' } },
            h('input', { type: 'checkbox', checked: r.to != null, onChange: (e) => { r.to = e.target.checked ? (r.from || '') : null; saveSoon(); render(); } }),
            'Vairākas dienas'),
          field(r.to != null ? 'No' : 'Datums', input(r, 'from', { type: 'date' })),
          r.to != null ? field('Līdz', input(r, 'to', { type: 'date' })) : h('span'),
          field('Laiks no', input(r, 'timeFrom', { type: 'time', cls: 'ui-input--tc' })),
          field('Līdz', input(r, 'timeTo', { type: 'time', cls: 'ui-input--tc' })),
          field('Piezīme', input(r, 'note')),
          btn('', () => { list.splice(i, 1); ui.open = null; saveSoon(); render(); }, { kind: 'ghost', iconName: 'trash', title: 'Dzēst mēģinājumu' })) : null);
    })) : null,
    h('div', { class: 'row-gap' },
      btn('Pievienot mēģinājumu', () => {
        const last = list[list.length - 1];
        list.push({ from: last ? last.to || last.from : '', to: null, timeFrom: '', timeTo: '', note: '' });
        ui.open = list.length - 1;
        saveSoon();
        render();
      }, { iconName: 'plus' }),
      btn('Eksportēt kalendāram (.ics)', async () => {
        await flushSave();
        try {
          const f = await call('ics:export', state.root, state.data);
          if (f) toast(`Saglabāts: ${f.split('/').pop()} — atver to, lai pievienotu kalendāram`);
        } catch (e) { toast(e.message, 'danger'); }
      }, { kind: 'ghost', iconName: 'calendar', disabled: !state.root, title: state.root ? null : 'Pieejams pēc mapju struktūras izveides' })),
    h('p', { class: 'ui-muted small', style: { margin: 0 } }, 'Eksports izveido .ics failu — atverot to, notikumi pievienojas kalendāram (Google, Apple vai Outlook). Tieša Google Calendar sinhronizācija būs vēlāk.'));
}

// ---------- 2. Setlist ----------
function currentOrder(d) {
  return d.setlists.find((s) => s.id === d.activeSetlist).order.filter((id) => d.cues[id]);
}

/**
 * Tabulas rindas: ielīmētās + esošie numuri, kuru tekstā nav (pēc noklusējuma — paturēt).
 * Ja ielīmētajā tekstā nav neviena esoša numura (tikai jaunas dziesmas) — esošie paliek priekšā.
 */
function arrange(parsed, d) {
  const order = currentOrder(d);
  const mentioned = new Set(parsed.map((r) => r.cueId).filter(Boolean));
  const kept = order.filter((id) => !mentioned.has(id)).map((id) => ({
    keepExisting: true, include: true, cueId: id, title: d.cues[id].title, artist: d.cues[id].artist, type: d.cues[id].type,
    duration: d.cues[id].duration, shortName: d.cues[id].shortName, flags: [], note: '',
  }));
  return mentioned.size ? [...parsed, ...kept] : [...kept, ...parsed];
}

function setlistSection(d) {
  const ui = (state.ui.sl = state.ui.sl || { text: '', rows: [] });
  const order = currentOrder(d);
  const tableHost = h('div', { class: 'stack-2', style: { minWidth: 0 } });
  const fill = () => tableHost.replaceChildren(...setlistTable(ui, d));
  ui.rerender = fill;
  const parse = debounce(async () => {
    try {
      ui.rows = ui.text.trim() ? arrange(await call('setlist:parse', ui.text, d), d) : [];
    } catch (e) { toast(e.message, 'danger'); }
    fill();
  }, 250);
  fill();

  return section(2, 'Setlist', [badge('Tu ielīmē'), badge('Auto sadala', 'accent')],
    order.length ? h('p', { class: 'ui-muted small', style: { margin: 0 } },
      `Projektā jau ir ${order.length} numuri. Ielīmē jaunas dziesmas vai visu jauno setlist — esošos numurus rīks atpazīst pēc nosaukuma, un tie paliek setlistā, ja tos neizņem.`) : null,
    h('div', { class: 'stack-3' },
      h('div', { class: 'ui-field' },
        h('label', { for: 'sl-text' }, 'Ielīmē tekstu no e-pasta, Excel, PDF, Spotify u.c.'),
        h('textarea', {
          id: 'sl-text', class: 'ui-input mono-area', rows: 4,
          onInput: (e) => { ui.text = e.target.value; parse(); },
        }, ui.text),
        h('span', { class: 'ui-help' }, 'Pietiek ar numerāciju un nosaukumiem, piemēram: ', h('span', { class: 'ui-tc' }, '1. Saule'), ' / ', h('span', { class: 'ui-tc' }, '2. Zvaigznes'),
          '. Ilgumi nav jāraksta — rīks tos ņem no audio. Izpildītāju (ja tas atkārtojas katrā rindā) rīks atdala pats.')),
      tableHost),
    order.length && !state.draft ? ltcBlock(d) : null);
}

// ---------- LTC saraksts (0.6.1): ielīmēts teksts → numuru LTC Start / End ----------
function ltcBlock(d) {
  const ui = (state.ui.ltc = state.ui.ltc || { open: false, text: '', rows: [] });
  const withLtc = Object.values(d.cues).filter((c) => c.ltc && (c.ltc.start || c.ltc.none)).length;
  const host = h('div', { class: 'stack-2', style: { minWidth: 0 } });
  const order = currentOrder(d);
  const title = (id) => (d.cues[id] ? `${order.indexOf(id) + 1}. ${d.cues[id].title}` : '');
  const fill = () => {
    const rows = ui.rows || [];
    if (!rows.length) { host.replaceChildren(); return; }
    const ok = rows.filter((r) => r.cueId && !r.error);
    const bad = rows.length - ok.length;
    const save = () => {
      for (const r of ok) {
        const c = d.cues[r.cueId];
        c.ltc = r.none ? { none: true } : { start: r.start, end: r.end || null };
      }
      saveSoon();
      toast(`LTC saglabāts: ${ok.length} numuri${bad ? ` · ${bad} rindas nav piesaistītas` : ''}.`);
      ui.text = ''; ui.rows = []; ui.open = false;
      render();
    };
    host.replaceChildren(
      h('div', { class: 'ltc-table' },
        h('div', { class: 'ltc-row ltc-row--head' }, ['Iesūtītais', 'Numurs rīkā', 'Start', 'End', ''].map((t) => h('span', { class: 'ui-overline' }, t))),
        rows.map((r) => h('div', { class: 'ltc-row' },
          h('span', { class: 'ellipsis', title: r.line }, `${r.nr != null ? String(r.nr).padStart(2, '0') + ' ' : ''}${r.title || '—'}`),
          h('span', { class: r.cueId ? 'ellipsis' : 'ui-muted ellipsis' }, r.cueId ? title(r.cueId) : 'nav atrasts'),
          h('span', { class: 'ui-tc' }, r.none ? 'No LTC' : r.start || ''),
          h('span', { class: 'ui-tc' }, r.none ? '' : r.end || ''),
          r.error ? badge(r.error, 'danger') : r.cueId ? badge(r.how === 'numurs' ? 'pēc numura' : 'ok', r.how === 'numurs' ? 'warning' : 'success') : badge('izlaidīs')))),
      h('div', { class: 'row-gap' },
        btn(`Saglabāt LTC (${ok.length})`, save, { kind: 'primary', size: 'sm', disabled: !ok.length }),
        bad ? h('span', { class: 'ui-muted small' }, `${bad} rindas netiks saglabātas. Izlabo tekstu vai ievadi LTC numurā ar roku.`) : null));
  };
  const parse = debounce(async () => {
    try { ui.rows = ui.text.trim() ? await call('ltc:parse', ui.text, d) : []; } catch (e) { toast(e.message, 'danger'); }
    fill();
  }, 250);
  fill();
  return h('div', { class: 'stack-3 ltc-block' },
    h('div', { class: 'row-gap' },
      h('h3', { class: 'subtitle', style: { margin: 0 } }, 'LTC saraksts'),
      withLtc ? badge(`${withLtc} numuriem ir LTC`, 'success') : null,
      h('span', { style: { flex: 1 } }),
      btn(ui.open ? 'Aizvērt' : 'Ielīmēt LTC sarakstu', () => { ui.open = !ui.open; render(); }, { size: 'sm', kind: 'ghost' })),
    ui.open ? h('div', { class: 'ui-field' },
      h('label', { for: 'ltc-text' }, 'Nokopē LTC sarakstu no jebkura dokumenta un ielīmē šeit'),
      h('textarea', { id: 'ltc-text', class: 'ui-input mono-area', rows: 5, onInput: (e) => { ui.text = e.target.value; parse(); } }, ui.text),
      h('span', { class: 'ui-help' }, 'Rindā: numurs, nosaukums, Start, End (', h('span', { class: 'ui-tc' }, '01 Signāls 08:29:56:05 08:34:41:05'), ') vai "No LTC". Numurus atrod pēc nosaukuma, tad pēc numura.')) : null,
    ui.open ? host : null);
}

function setlistTable(ui, d) {
  const rows = ui.rows || [];
  if (!rows.length) return [];
  const included = rows.filter((r) => r.include);
  const cols = '28px 32px minmax(160px,1.6fr) minmax(120px,1fr) 112px 64px minmax(120px,1fr) 132px 52px';
  const fresh = rows.filter((r) => !r.keepExisting);
  let n = 0;
  const move = (i, dir) => {
    const j = i + dir;
    if (j < 0 || j >= rows.length) return;
    [rows[i], rows[j]] = [rows[j], rows[i]];
    ui.rerender();
  };
  const swapAll = () => {
    for (const r of fresh) if (!r.cueId && r.artist) [r.title, r.artist] = [r.artist, r.title];
    ui.rerender();
  };
  const apply = async () => {
    try {
      await flushSave();
      const r = await call('setlist:apply', state.root, state.data, rows, 'merge');
      state.data = r.data;
      ui.text = '';
      ui.rows = [];
      const parts = [`${r.added} jauni`];
      if (r.updated) parts.push(`${r.updated} esoši atjaunināti`);
      if (r.removed) parts.push(`${r.removed} izņemti (ārpus setlist)`);
      if (r.createdFolders.length) parts.push(`izveidotas ${r.createdFolders.length} mapes`);
      toast(`Setlist saglabāts: ${parts.join(', ')}.`);
      if (state.draft) { saveSoon(); render(); return; }
      navigate('setlist');
      rescan();
    } catch (e) { toast(e.message, 'danger'); }
  };
  const removedCount = rows.filter((r) => r.cueId && !r.include && r.keepExisting).length;
  return [
    h('div', { class: 'row-gap' },
      h('span', { class: 'ui-muted small', style: { fontWeight: 500, flex: 1 } }, 'Atpazītais — pārbaudi, labo, maini secību'),
      fresh.some((r) => r.artist && !r.cueId) ? btn('Samainīt nosaukumu un izpildītāju', swapAll, { size: 'sm', kind: 'ghost', iconName: 'swap', title: 'Ja sarakstā ir "Izpildītājs – Dziesma"' }) : null),
    h('div', { class: 'list' },
      h('div', { class: 'grid-head', style: { gridTemplateColumns: cols } },
        h('span'), h('span', { class: 'ui-overline' }, 'Nr.'), h('span', { class: 'ui-overline' }, 'Numurs'), h('span', { class: 'ui-overline' }, 'Izpildītājs'),
        h('span', { class: 'ui-overline' }, 'Tips'), h('span', { class: 'ui-overline', style: { textAlign: 'right' } }, 'Ilgums'),
        h('span', { class: 'ui-overline' }, 'Īsais nosaukums'), h('span'), h('span')),
      rows.map((r, i) => {
        const nr = r.include ? String(++n) : '—';
        const warn = r.flags.length && r.include && !r.keepExisting;
        const durInput = r.keepExisting
          ? h('span', { class: 'ui-tc ui-muted', style: { textAlign: 'right' } }, r.duration != null ? fmtDur(r.duration) : '')
          : h('input', {
            class: 'ui-input ui-input--tc cell-input', value: r.duration != null ? fmtDur(r.duration) : '', placeholder: '—', title: 'Nav obligāts — ilgumu rīks ņem no audio faila', style: { textAlign: 'right', width: '100%' },
            onInput: (e) => { const v = parseDur(e.target.value); e.target.setAttribute('aria-invalid', String(v === undefined)); if (v !== undefined) r.duration = v; },
          });
        const status = r.keepExisting
          ? (r.include ? badge('Paliek', 'success') : badge('Tiks izņemts', 'warning'))
          : r.cueId ? badge('Esošs', 'success') : r.flags.length ? h('span', { class: 'ui-badge ui-badge--warning', title: r.raw }, r.flags[0]) : badge('Jauns');
        return h('div', { class: `grid-row ${warn ? 'is-warn' : ''} ${r.include ? '' : 'is-off'} ${r.keepExisting ? 'is-kept' : ''}`, style: { gridTemplateColumns: cols },
          title: r.keepExisting ? 'Esošs numurs, kura ielīmētajā tekstā nav. Atķeksē, lai izņemtu no setlist (numurs netiek dzēsts).' : r.note ? `Piezīme: ${r.note}` : null },
          h('input', { type: 'checkbox', checked: r.include, 'aria-label': r.keepExisting ? 'Paturēt setlistā' : 'Iekļaut', onChange: (e) => { r.include = e.target.checked; ui.rerender(); } }),
          h('span', { class: 'ui-tc ui-muted' }, nr),
          r.keepExisting ? h('span', { class: 'ellipsis' }, r.title)
            : h('input', { class: 'ui-input cell-input', value: r.title, 'aria-label': 'Nosaukums', onInput: (e) => { r.title = e.target.value; } }),
          r.keepExisting ? h('span', { class: 'ui-muted ellipsis' }, r.artist || '—')
            : h('input', { class: 'ui-input cell-input', value: r.artist || '', placeholder: '—', 'aria-label': 'Izpildītājs', onInput: (e) => { r.artist = e.target.value; } }),
          r.keepExisting ? h('span', { class: 'ui-muted' }, r.type)
            : h('select', { class: 'ui-input cell-input', 'aria-label': 'Tips', onChange: (e) => { r.type = e.target.value; } }, CUE_TYPES.map((t) => h('option', { value: t, selected: r.type === t }, t))),
          durInput,
          r.cueId
            ? h('span', { class: 'ui-tc ellipsis', title: 'Esošs numurs — īsais nosaukums nemainās' }, r.shortName)
            : h('input', { class: 'ui-input ui-input--tc cell-input', value: r.shortName, 'aria-label': 'Īsais nosaukums', style: { width: '100%' }, onInput: (e) => { r.shortName = e.target.value; } }),
          status,
          h('span', { class: 'order-btns' },
            h('button', { class: 'ui-btn ui-btn--icon ui-btn--ghost', type: 'button', title: 'Uz augšu', 'aria-label': 'Uz augšu', disabled: i === 0, onClick: () => move(i, -1) }, icon('arrowUp')),
            h('button', { class: 'ui-btn ui-btn--icon ui-btn--ghost', type: 'button', title: 'Uz leju', 'aria-label': 'Uz leju', disabled: i === rows.length - 1, onClick: () => move(i, 1) }, icon('arrowDown'))));
      })),
    h('div', { class: 'row-gap' },
      btn(`Saglabāt setlist (${included.length})`, apply, { kind: 'primary', disabled: !included.length }),
      h('span', { class: 'ui-muted small' },
        `${included.filter((r) => !r.cueId).length} jauni numuri${state.draft ? '' : ' ar mapēm MATERIALI/<numurs>/'}.`,
        removedCount ? ` ${removedCount} esoši numuri tiks izņemti (paliks “ārpus setlist”, netiek dzēsti).` : '')),
  ];
}

// ---------- 3. Tehniskie dati ----------
function techSection(d) {
  const t = d.tech;
  const maps = (state.scan && state.scan.stage.mapping) || [];
  const num = (v) => (v === '' ? null : parseInt(v, 10) || null);
  const res = (obj, label, which) => h('div', { class: 'ui-field' },
    h('label', null, label),
    h('div', { class: 'row-gap', style: { gap: 'var(--space-1)' } },
      h('input', { class: 'ui-input ui-input--tc', style: { width: '96px' }, value: obj.width ?? '', placeholder: 'platums', 'aria-label': `${label} platums`, onInput: (e) => { obj.width = num(e.target.value); obj.source = ''; saveSoon(); } }),
      h('span', { class: 'ui-muted' }, '×'),
      h('input', { class: 'ui-input ui-input--tc', style: { width: '96px' }, value: obj.height ?? '', placeholder: 'augstums', 'aria-label': `${label} augstums`, onInput: (e) => { obj.height = num(e.target.value); obj.source = ''; saveSoon(); } })),
    h('span', { class: 'ui-help' }, obj.source ? `Nolasīts no ${obj.source.split('/').pop()}${state.draft ? ' (iekopēs, izveidojot mapes)' : ''}` : 'Ievadīts ar roku'),
    pixelDrop(obj, which));

  const fromMap = maps.length ? h('div', { class: 'row-gap' },
    h('span', { class: 'ui-muted small' }, 'Nolasīt no pixel map:'),
    maps.map((m) => btn(`${m.name}${m.size2 ? ` · ${m.size2.width}×${m.size2.height}` : ''}`, () => {
      if (!m.size2) return;
      const target = /server/i.test(m.name) ? t.serverOutput : t.output;
      Object.assign(target, { width: m.size2.width, height: m.size2.height, source: m.rel });
      saveSoon();
      render();
    }, { size: 'sm' }))) : null;

  return section(3, 'Tehniskie dati', [badge('Tu · ~3 min'), badge('Auto izšķirtspēja no pixel map', 'accent')],
    isMulti(d) ? screensBlock(d, res) : h('div', { class: 'stack-3', id: 'ekrani' },
      h('div', { class: 'row-wrap', style: { gap: 'var(--space-4)', alignItems: 'flex-start' } },
        res(t.output, 'Izvade — build mapping', 'build'),
        field('Server mapping', select(d.settings, 'serverMapping', [['same', 'Tas pats kā build'], ['compact', 'Atsevišķs kompakts']], { onChange: () => render() })),
        d.settings.serverMapping === 'compact' ? res(t.serverOutput, 'Izvade — server mapping', 'server') : null),
      fromMap,
      h('div', { class: 'row-gap' }, btn('Pievienot ekrānu', () => addScreen(t), { size: 'sm', iconName: 'plus' }),
        h('span', { class: 'ui-muted small' }, 'Ja katram ekrānam vajag savu failu. Vienam ekrānam nekas nav jāpievieno.'))),
    oldScreens(d),
    h('div', { class: 'grid-fields' },
      field('fps', select(t, 'fps', FPS.map((f) => [f, String(f)]), { parse: Number, onChange: () => { d.project.fps = t.fps; } })),
      field('Master kodeks', select(t, 'masterCodec', [['', '—'], ...CODECS.map((c) => [c, c])])),
      field('Mediju serveris', h('div', null, input(t, 'mediaServer', { list: 'servers' }), h('datalist', { id: 'servers' }, SERVERS.map((s) => h('option', { value: s }))))),
      syncField(d),
      field('Numuru Trigger pēc noklusējuma', select(d.settings.cueDefaults, 'trigger',
        [['', '—'], ...((d.settings.cueFields.find((f) => f.key === 'trigger') || {}).options || []).map((o) => [o, o])]),
      'Numurs to manto, kamēr tam nav iestatīts cits.')),
    h('div', { class: 'grid-fields' },
      field('Operators — vārds', input(t.contacts[0] || (t.contacts[0] = { role: 'Mediju servera operators', name: '', phone: '' }), 'name')),
      field('Operators — telefons / e-pasts', input(t.contacts[0], 'phone'))),
    h('div', { class: 'row-gap' },
      btn('Kopēt no iepriekšējā projekta', async () => {
        const p = await call('project:choose');
        if (!p) return;
        try {
          const other = await call('project:peek', p);
          if (!other) { toast('Tajā mapē nav Cuerator projekta faila', 'danger'); return; }
          d.tech = { ...other.tech, contacts: other.tech.contacts || [] };
          d.settings.serverMapping = other.settings.serverMapping;
          d.project.fps = d.tech.fps;
          saveSoon();
          render();
          toast(`Tehniskie dati nokopēti no "${other.project.title}"`);
        } catch (e) { toast(e.message, 'danger'); }
      }),
      h('span', { class: 'ui-muted small' }, 'Tehniskos datus no raidera PDF rīks nenolasa (neuzticami) — ievadi ar roku.')));
}

function syncField(d) {
  const t = d.tech;
  const known = SYNC.map(([l]) => l);
  const ui = (state.ui.sync = state.ui.sync || { other: !!t.sync && !known.includes(t.sync) });
  const sel = h('select', {
    class: 'ui-input',
    onChange: (e) => {
      const v = e.target.value;
      ui.other = v === '__cits';
      if (!ui.other) {
        t.sync = v;
        const trig = (SYNC.find(([l]) => l === v) || [])[1];
        if (trig && !d.settings.cueDefaults.trigger) d.settings.cueDefaults.trigger = trig;
      } else if (known.includes(t.sync)) t.sync = '';
      saveSoon();
      render();
    },
  }, h('option', { value: '', selected: !t.sync && !ui.other }, '—'),
  SYNC.map(([l]) => h('option', { value: l, selected: !ui.other && t.sync === l }, l)),
  h('option', { value: '__cits', selected: ui.other }, 'Cits…'));
  return field('Sinhronizācija', h('div', { class: 'stack-1' }, sel,
    ui.other ? input(t, 'sync', { placeholder: 'Apraksti, kā tiek palaists video' }) : null));
}

// ---------- Ekrāni (0.9.7) ----------
/** Vai kāds fails vai AE kompozīcija jau varētu lietot šī ekrāna nosaukumu? Tad veco nosaukumu atceras. */
function screenUsed(id) {
  const sc = state.scan;
  if (!sc) return false;
  if (sc.aeComps && sc.aeComps.cues.length) return true;
  return Object.values(sc.cues).some((c) => Object.values(c.roles).flat().some((f) => f.screenNamed && f.screen === id));
}

const emptySize = () => ({ width: null, height: null, source: '' });

function addScreen(t) {
  const D = (t.displays = t.displays || []);
  if (D.length >= MAX_SCREENS) return;
  const removed = (t.displaysRemoved = t.displaysRemoved || []);
  const free = (from) => {
    let n = from;
    while ([...D, ...removed].some((s) => sameFileName(s.fileName, `Ekrans_${n}`))) n++;
    return n;
  };
  const nextId = () => { let n = 1; while ([...D, ...removed].some((s) => s.id === `e${n}`)) n++; return `e${n}`; };
  if (!D.length) { const n = free(1); D.push({ id: nextId(), name: `Ekrāns ${n}`, fileName: `Ekrans_${n}`, oldFileNames: [] }); }
  const n = free(D.length + 1);
  D.push({ id: nextId(), name: `Ekrāns ${n}`, fileName: `Ekrans_${n}`, oldFileNames: [], output: emptySize(), serverMapping: 'same', serverOutput: emptySize() });
  saveSoon();
  rescan();
  render();
}

function removeScreen(t, s) {
  t.displays.splice(t.displays.indexOf(s), 1);
  if (screenUsed(s.id)) t.displaysRemoved.push({ id: s.id, name: s.name, fileName: s.fileName, oldFileNames: s.oldFileNames || [] });
  // palika viens un tā nosaukums nekur nav lietots → atkal parasts viena ekrāna projekts
  if (t.displays.length === 1 && !t.displaysRemoved.length && !screenUsed(t.displays[0].id)) t.displays = [];
  saveSoon();
  rescan();
  render();
  toast(`Ekrāns "${s.name}" noņemts. Faili un AE kompozīcijas paliek. Atsaukt: ⌘Z.`);
}

/** Nosaukuma maiņa failos. Atgriež kļūdu vai null. */
function setScreenFile(t, s, v) {
  const err = checkFileName(v, t.displays, s.id);
  if (err) return err;
  if (v === s.fileName) return null;
  const old = s.fileName;
  if (screenUsed(s.id) && !sameFileName(old, v) && !(s.oldFileNames || []).some((x) => sameFileName(x, old))) s.oldFileNames = [...(s.oldFileNames || []), old];
  s.oldFileNames = (s.oldFileNames || []).filter((x) => !sameFileName(x, v));
  s.fileName = v;
  // tāds ekrāns agrāk bija noņemts → tas ir tas pats ekrāns ar saviem failiem un zvaigznītēm
  const back = (t.displaysRemoved || []).find((x) => [x.fileName, ...(x.oldFileNames || [])].some((n) => sameFileName(n, v)));
  if (back) { t.displaysRemoved = t.displaysRemoved.filter((x) => x !== back); if (t.displays.indexOf(s) > 0) s.id = back.id; }
  return null;
}

function screensBlock(d, res) {
  const t = d.tech;
  const D = t.displays;
  const firstCue = cueNumbers().order.map((id) => d.cues[id].shortName)[0] || 'Saule';
  const list = screenList(d);
  const card = (s, i) => {
    const out = i ? (s.output = s.output || emptySize()) : t.output;
    const srv = i ? (s.serverOutput = s.serverOutput || emptySize()) : t.serverOutput;
    const mapObj = i ? s : d.settings;
    const L = list[i];
    const nameIn = h('input', { class: 'ui-input', style: { width: '100%' }, value: s.name, 'aria-label': `Ekrāna ${i + 1} nosaukums`, onChange: (e) => {
      const v = e.target.value.trim();
      const auto = !s.fileName || s.fileName === toFileName(s.name);
      const err = !v ? 'Ekrānam vajag nosaukumu.' : auto ? setScreenFile(t, s, toFileName(v)) : null;
      if (err) { toast(err, 'danger'); e.target.value = s.name; return; }
      s.name = v; saveSoon(); rescan(); render();
    } });
    const fileIn = h('input', { class: 'ui-input ui-input--tc', style: { width: '100%' }, value: s.fileName, 'aria-label': `Ekrāna ${i + 1} nosaukums failos`, onChange: (e) => {
      const err = setScreenFile(t, s, e.target.value.trim());
      if (err) { toast(err, 'danger'); e.target.value = s.fileName; return; }
      saveSoon(); rescan(); render();
    } });
    const names = L.compact ? [`${fileBase(firstCue, 'build', L)}_v01`, `${fileBase(firstCue, 'server', L)}_v01`] : [`${fileBase(firstCue, 'build', L)}_v01`];
    return h('div', { class: 'screen-card', 'data-screen': s.id },
      h('span', { class: 'ui-tc ui-muted screen-card__nr' }, String(i + 1)),
      h('div', { class: 'stack-3', style: { flex: 1, minWidth: 0 } },
        h('div', { class: 'row-wrap', style: { gap: 'var(--space-4)', alignItems: 'flex-start' } },
          h('div', { class: 'screen-card__f', style: { width: '176px' } }, field('Nosaukums', nameIn)),
          h('div', { class: 'screen-card__f', style: { width: '160px' } }, field('Nosaukums failos', fileIn)),
          h('div', { class: 'screen-card__f', style: { width: '176px' } }, field('Render mapping', select(mapObj, 'serverMapping', [['same', 'Tas pats kā build'], ['compact', 'Atsevišķs']], { onChange: () => { rescan(); render(); } }))),
          res(out, L.compact ? 'Build izmērs' : 'Izmērs', s.name || 'ekrāna'),
          L.compact ? res(srv, 'Render mapping izmērs', `${s.name} render`) : null),
        h('span', { class: 'ui-muted small' }, 'Failos: ', h('span', { class: 'ui-tc' }, names.join(' · ')),
          (s.oldFileNames || []).length ? ` · atpazīst arī: ${s.oldFileNames.join(', ')}` : '',
          i ? '' : ' · šim ekrānam pieder arī faili bez ekrāna nosaukuma')),
      i ? btn('', () => removeScreen(t, s), { kind: 'ghost', size: 'sm', iconName: 'x', title: `Noņemt ekrānu ${s.name} (faili paliek)` }) : h('span', { style: { width: '28px' } }));
  };
  return h('div', { class: 'stack-2', id: 'ekrani' },
    h('span', { class: 'ui-overline' }, `Ekrāni · ${D.length} no ${MAX_SCREENS}`),
    h('div', { class: 'list' }, D.map(card)),
    h('div', { class: 'row-gap' },
      btn('Pievienot ekrānu', () => addScreen(t), { size: 'sm', iconName: 'plus', disabled: D.length >= MAX_SCREENS }),
      h('span', { class: 'ui-muted small' }, 'Pēc izmaiņām palaid AE skriptu "Šova projekts": tas pievienos trūkstošās kompozīcijas. Stage paliek viena visiem ekrāniem.')));
}

/** Līdz 0.9.6 ievadītais ekrānu saraksts bija tikai informācija (varbūt vienas kanvas daļas) → pats nepārvēršas. */
function oldScreens(d) {
  const t = d.tech;
  const old = (t.screens || []).filter((s) => s && (s.name || s.width));
  if (!old.length) return null;
  const ui = state.ui;
  const first = old[0];
  const resize = first.width && first.height && t.output.width && (first.width !== t.output.width || first.height !== t.output.height);
  const convert = () => {
    const D = [];
    const was = (t.displays || [])[0]; // agrāk jau bijuši ekrānu nosaukumi — vecos failus atpazīst arī turpmāk
    const removed = t.displaysRemoved || [];
    const taken = new Set([...removed.map((x) => x.id), was && was.id]);
    let n = 0;
    const newId = () => { do n++; while (taken.has(`e${n}`)); return `e${n}`; };
    for (const [i, s] of old.slice(0, MAX_SCREENS).entries()) {
      const name = (s.name || '').trim() || `Ekrāns ${i + 1}`;
      let fileName = toFileName(name) || `Ekrans_${i + 1}`;
      for (let k = 2; checkFileName(fileName, [...D, ...removed], null) && k < 99; k++) fileName = `${toFileName(name) || 'Ekrans'}_${k}`;
      const base = !i && was ? { ...was, name, fileName, oldFileNames: [...(was.oldFileNames || []), was.fileName].filter((x) => x && !sameFileName(x, fileName)) } : { id: newId(), name, fileName, oldFileNames: [] };
      D.push(i ? { ...base, output: { width: s.width || null, height: s.height || null, source: '' }, serverMapping: 'same', serverOutput: emptySize() } : base);
    }
    if (first.width && first.height) t.output = { width: first.width, height: first.height, source: '' };
    t.displays = D; t.screens = [];
    ui.oldScr = false;
    saveSoon(); rescan(); render();
    toast(`${D.length} ekrāni. Atsaukt: ⌘Z.`);
  };
  return h('div', { class: 'box stack-2', id: 'veci-ekrani' },
    h('div', { class: 'row-gap' }, h('span', { class: 'ui-overline' }, `Vecais ekrānu saraksts · ${old.length}`),
      h('span', { class: 'small' }, old.map((s) => `${s.name || 'bez nosaukuma'}${s.width ? ` ${s.width}×${s.height || '?'}` : ''}`).join(', '))),
    ui.oldScr ? h('div', { class: 'notice' },
      h('span', { style: { flex: '1 1 320px' } }, `Katrs ieraksts kļūs par atsevišķu ekrānu ar savu AE kompozīciju un failu. ${resize ? `Pirmā ekrāna izmērs mainīsies no ${t.output.width}×${t.output.height} uz ${first.width}×${first.height}. ` : ''}Ja tās ir vienas bildes daļas, nepārvērt.${old.length > MAX_SCREENS ? ` Paņems pirmos ${MAX_SCREENS}.` : ''}`),
      btn('Pārvērst', convert, { size: 'sm', kind: 'primary' }), btn('Atcelt', () => { ui.oldScr = false; render(); }, { size: 'sm', kind: 'ghost' }))
      : h('div', { class: 'row-gap' }, h('span', { class: 'ui-muted small' }, 'Tikai informācija. AE un failus tas neietekmē.'),
        old.length > 1 && !isMulti(d) ? btn('Pārvērst par ekrāniem', () => { ui.oldScr = true; render(); }, { size: 'sm' }) : null,
        btn('Noņemt sarakstu', () => { t.screens = []; saveSoon(); render(); }, { size: 'sm', kind: 'ghost' })));
}

// ---------- pixel map: ievilkt tieši tehniskajos datos ----------
const IMG_RE = /\.(png|jpe?g|psd)$/i;

/** Ievilkts pixel map → nokopē uz SKATUVE/mapping (melnrakstā — atceras līdz mapju izveidei), nolasa izmērus. */
async function takePixelMap(obj, paths) {
  const src = (paths || []).find((p) => p && IMG_RE.test(p));
  if (!src) { toast('Vajag attēlu: PNG, JPG vai PSD', 'danger'); return; }
  const name = src.split('/').pop();
  const dest = `${state.data.settings.folders.stageDir}/mapping`;
  try {
    const size = await call('image:size', src);
    if (!size) { toast(`Nevar nolasīt izmērus: ${name}`, 'danger'); return; }
    let rel = `${dest}/${name}`;
    if (state.draft) {
      const list = (state.data.pendingIntake = state.data.pendingIntake || []);
      if (!list.some((x) => x.src === src)) list.push({ src, name, kind: 'image', dest, how: 'name', skip: false });
    } else {
      await flushSave();
      const r = await call('intake:copy', state.root, state.data, [{ src, name, kind: 'image', dest, skip: false }]);
      if (r.errors.length) { toast(r.errors[0].message, 'danger'); return; }
      rel = r.done[0] ? r.done[0].to : r.skipped[0] ? r.skipped[0].existing : rel;
      rescan();
    }
    Object.assign(obj, { width: size.width, height: size.height, source: rel });
    saveSoon();
    render();
    toast(`${name}: ${size.width}×${size.height}${state.draft ? ' — fails tiks iekopēts SKATUVE/mapping, izveidojot mapes' : ' — nokopēts uz SKATUVE/mapping'}`);
  } catch (e) { toast(e.message, 'danger'); }
}

function pixelDrop(obj, which) {
  const zone = h('div', {
    class: 'dropzone dropzone--sm', tabindex: '0', role: 'button', 'aria-label': `Ievelc ${which} pixel map`,
    onDragover: (e) => { e.preventDefault(); zone.classList.add('is-over'); },
    onDragleave: () => zone.classList.remove('is-over'),
    onDrop: (e) => {
      e.preventDefault();
      zone.classList.remove('is-over');
      takePixelMap(obj, [...e.dataTransfer.files].map((f) => window.cuerator.pathForFile(f)));
    },
    onClick: async () => takePixelMap(obj, (await call('intake:choose')) || []),
  }, icon('upload'), h('span', { class: 'small' }, `Ievelc ${which} pixel map`), h('span', { class: 'ui-muted small' }, 'PNG / JPG / PSD — izmērus nolasīs pats'));
  return zone;
}

// ---------- 4. Materiāli ----------
function materialsSection(d) {
  const ui = (state.ui.intake = state.ui.intake || { items: [], destinations: [], result: null, busy: false });
  // Melnrakstā saraksts glabājas melnrakstā (pendingIntake) un tiek nokopēts, izveidojot mapes
  if (state.draft) ui.items = d.pendingIntake = d.pendingIntake || [];
  const host = h('div', { class: 'stack-3' });
  const fill = () => {
    if (state.draft) { d.pendingIntake = ui.items; saveSoon(); }
    host.replaceChildren(...intakeTable(ui, fill));
  };
  host.replaceChildren(...intakeTable(ui, fill));
  if (state.draft && d.pendingIntake.length && !ui.destinations.length) {
    call('intake:propose', null, d, []).then((r) => { ui.destinations = r.destinations; host.replaceChildren(...intakeTable(ui, fill)); }).catch(() => {});
  }

  const take = async (paths) => {
    paths = paths.filter(Boolean);
    if (!paths.length) return;
    try {
      await flushSave();
      const r = await call('intake:propose', state.root, state.data, paths);
      ui.items = [...ui.items, ...r.items];
      ui.destinations = r.destinations;
      ui.result = null;
      fill();
    } catch (e) { toast(e.message, 'danger'); }
  };

  const zone = h('div', {
    class: 'dropzone', tabindex: '0', role: 'button', 'aria-label': 'Ievelc failus vai mapi',
    onDragover: (e) => { e.preventDefault(); zone.classList.add('is-over'); },
    onDragleave: () => zone.classList.remove('is-over'),
    onDrop: (e) => {
      e.preventDefault();
      zone.classList.remove('is-over');
      take([...e.dataTransfer.files].map((f) => window.cuerator.pathForFile(f)));
    },
    onClick: async () => take((await call('intake:choose')) || []),
  }, icon('upload'), h('span', null, 'Ievelc failus vai mapi: skices, pixel map, 3D, rasējumus, raideri, audio'), h('span', { class: 'ui-muted small' }, 'vai klikšķini, lai izvēlētos'));

  return section(4, 'Skatuves tehniskie un vizuālie materiāli', [badge('Tu ievelc'), badge('Auto sašķiro', 'accent')],
    zone, host,
    state.draft ? h('p', { class: 'small', style: { margin: 0 } }, 'Melnraksts: faili tiek tikai pierakstīti sarakstā — tie tiks nokopēti, kad apakšā nospiedīsi "Izveidot mapju struktūru".') : null,
    h('p', { class: 'ui-muted small', style: { margin: 0 } }, 'Faili tiek NOKOPĒTI projektā, oriģināli paliek savā vietā. Ja tāds pats fails projektā jau ir, to izlaiž. Failu nosaukumi nemainās, arī audio: tā lomu un versiju rīks tur projekta datos. Dziesmu audio un idejas var ievilkt arī tieši uz numura Setlist skatā.'));
}

const HOW = { type: ['Pēc tipa', 'success'], name: ['Pēc nosaukuma', 'success'], ask: ['Jāapstiprina', 'warning'] };

function intakeTable(ui, fill) {
  if (ui.result) {
    const { done, errors, skipped = [] } = ui.result;
    return [
      h('div', { class: 'notice' }, badge(`Nokopēti ${done.length}`, 'success'), skipped.length ? badge(`Jau bija projektā — izlaisti ${skipped.length}`) : null, errors.length ? badge(`Kļūdas ${errors.length}`, 'danger') : null,
        h('span', { style: { flex: 1 } }), btn('Labi', () => { ui.result = null; fill(); }, { size: 'sm' })),
      done.length ? h('div', { class: 'list' }, done.map((x) => h('div', { class: 'grid-row', style: { gridTemplateColumns: 'minmax(0,1fr) 16px minmax(0,1.4fr)' } },
        h('span', { class: 'ui-tc ellipsis' }, x.originalName), icon('arrowRight', { style: { color: 'var(--ink-muted)' } }), h('span', { class: 'ui-tc ui-muted ellipsis' }, x.to)))) : null,
      skipped.length ? h('div', { class: 'list' }, skipped.map((x) => h('div', { class: 'grid-row', style: { gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1.4fr)' } },
        h('span', { class: 'ui-tc ellipsis' }, x.name), h('span', { class: 'ui-muted small' }, 'jau ir:'), h('span', { class: 'ui-tc ui-muted ellipsis' }, x.existing)))) : null,
      errors.map((e) => h('p', { class: 'small', style: { margin: 0, color: 'var(--danger)' } }, `${e.name}: ${e.message}`)),
    ];
  }
  if (!ui.items.length) return [];
  const cols = 'minmax(0,1fr) 16px minmax(200px,1.3fr) 120px 128px 64px';
  const active = ui.items.filter((i) => !i.skip);
  const copy = async () => {
    ui.busy = true;
    fill();
    try {
      await flushSave();
      ui.result = await call('intake:copy', state.root, state.data, ui.items);
      applyPins(ui.result);
      ui.items = [];
      rescan();
    } catch (e) { toast(e.message, 'danger'); }
    ui.busy = false;
    fill();
  };
  return [
    h('div', { class: 'list' },
      h('div', { class: 'grid-head', style: { gridTemplateColumns: cols } },
        h('span', { class: 'ui-overline' }, 'Fails'), h('span'), h('span', { class: 'ui-overline' }, 'Kur'), h('span', { class: 'ui-overline' }, 'Audio loma'), h('span', { class: 'ui-overline' }, 'Kā atpazīts'), h('span', { class: 'ui-overline' }, 'Izlaist')),
      ui.items.map((it) => {
        const opts = ui.destinations.some((x) => x.rel === it.dest) ? ui.destinations : [{ rel: it.dest, label: it.dest }, ...ui.destinations];
        const isAudioDest = it.kind === 'audio' && /\/audio$/i.test(it.dest || '') && !/_kopejie/i.test(it.dest || '');
        const [howLabel, tone] = HOW[it.how] || HOW.ask;
        return h('div', { class: `grid-row ${it.how === 'ask' && !it.skip ? 'is-warn' : ''} ${it.skip ? 'is-off' : ''}`, style: { gridTemplateColumns: cols } },
          h('span', { class: 'stack-0', style: { minWidth: 0 } }, h('span', { class: 'ui-tc ellipsis', title: it.src }, it.name), h('span', { class: 'ui-muted small' }, fmtSize(it.size))),
          icon('arrowRight', { style: { color: 'var(--ink-muted)' } }),
          h('select', { class: 'ui-input cell-input', 'aria-label': `Mērķis: ${it.name}`, onChange: (e) => { it.dest = e.target.value; it.how = 'type'; fill(); } },
            opts.map((o) => h('option', { value: o.rel, selected: o.rel === it.dest }, o.label))),
          isAudioDest ? h('select', { class: 'ui-input cell-input', 'aria-label': 'Audio loma', onChange: (e) => { it.audioRole = e.target.value; if (state.draft) saveSoon(); } },
            ['master', 'minus', 'click', 'ref'].map((r) => h('option', { value: r, selected: it.audioRole === r }, r))) : h('span', { class: 'ui-muted' }, '—'),
          badge(howLabel, tone),
          h('input', { type: 'checkbox', checked: it.skip, 'aria-label': `Izlaist ${it.name}`, onChange: (e) => { it.skip = e.target.checked; fill(); } }));
      })),
    h('div', { class: 'row-gap' },
      state.draft
        ? h('span', { class: 'small' }, `${active.length} faili gaida — tiks nokopēti, izveidojot mapju struktūru.`)
        : btn(ui.busy ? 'Kopē…' : `Kopēt ${active.length} failus`, copy, { kind: 'primary', disabled: ui.busy || !active.length }),
      btn('Notīrīt sarakstu', () => { ui.items = []; fill(); }, { kind: 'ghost', disabled: ui.busy })),
  ];
}
