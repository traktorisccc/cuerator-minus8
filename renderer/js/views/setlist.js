// Setlist — galvenais skats: pasākuma bloks, skatuves karuselis, numuru saraksts ar izvēršamām rindām.
import { isMulti, screenList } from '../screens.js';
import { h, icon, badge, btn, folderBtn, fmtDur, fmtDay, fmtSize } from '../dom.js';
import { state, call, saveSoon, flushSave, render, rescan, navigate, toast, isClient, isWeb, clientStatus } from '../app.js';
import { cueContent, cueNumbers, outputAR, STATUS, dropFiles, hideFile, hiddenList } from './cue.js';
import { openLightbox } from '../lightbox.js';
import { missingFoldersNotice } from '../health.js';
import { countChip, approvalChip } from '../comments.js';
import { linkButton } from '../links.js';
import { visibleIdeas, ideaTag } from '../refs.js';

function newId() {
  return 'c_' + Math.random().toString(16).slice(2, 8);
}

function shortOf(title) {
  return title.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'Numurs';
}

/** Numura ilgums: audio master → setlist ilgums → build. */
/** Pirmā reference rindas kadram: bilde vai video pirmais kadrs (0.9.4). */
export function ideaImg(idea, title) {
  const src = idea.kind === 'video' ? (idea.thumbs && idea.thumbs[0]) : idea.url;
  return src ? h('img', { src, alt: `Reference: ${title}` }) : h('span', { class: 'ui-muted small' }, '…');
}

export function cueDuration(id) {
  const s = state.scan && state.scan.cues[id];
  const pick = (r) => s && s.active[r] && s.active[r].meta && s.active[r].meta.duration;
  return pick('audio-master') || state.data.cues[id].duration || pick('build') || pick('stage') || null;
}

export function renderSetlist() {
  const d = state.data;
  const cv = isClient();
  return h('div', { class: 'container container--wide stack-8' },
    cv ? null : missingFoldersNotice(state),
    eventBlock(d),
    cuesBlock(d),
    state.scan && !cv ? extrasBlock(d) : null);
}

// ---------- pasākuma bloks ----------
// 0.9 (-8 lēmums 2026-12-03): klients redz visu, kas blokā ir (tehniskie dati, ekrāni, skatuves karuselis), bet tikai
// skatās — bez "Rediģēt projektu", mapju pogām, "Rādīt Finder", "Noņemt no rīka". Operatora kontaktu klientam nerāda.
function eventBlock(d) {
  const p = d.project;
  const t = d.tech;
  const reh = p.rehearsals.filter((r) => r.from);
  const rehText = reh.length
    ? `${reh.length} · ${fmtDay(reh.map((r) => r.from).sort()[0])} – ${fmtDay(reh.map((r) => r.to || r.from).sort().pop())}`
    : '—';
  const srv = d.settings.serverMapping === 'compact' && t.serverOutput.width ? `server ${t.serverOutput.width}×${t.serverOutput.height}` : 'server = build';
  const mapping = state.scan ? state.scan.stage.mapping : [];
  return h('section', { class: 'panel stack-4', 'aria-label': 'Pasākums' },
    isClient() ? null : notesBlock(p),
    h('div', { class: 'row-gap' },
      h('h1', { class: 'heading' }, p.title || 'Bez nosaukuma'),
      badge({ koncerts: 'Koncerts', izrade: 'Izrāde', opera: 'Opera' }[p.type] || 'Cits'),
      h('span', { class: 'ui-muted small' }, [p.venue, p.event.date ? fmtDay(p.event.date) + (p.event.time ? ' ' + p.event.time : '') : null, p.client].filter(Boolean).join(' · ')),
      h('span', { style: { flex: 1 } }),
      isClient() ? null : btn('Rediģēt projektu', () => navigate('ievade')),
      isClient() ? null : folderBtn(() => call('shell:open', state.root), 'Atvērt projekta mapi')),
    h('div', { class: 'row-wrap', style: { gap: 'var(--space-6)', alignItems: 'flex-start' } },
      h('dl', { class: 'dl', style: { flex: '1 1 360px' } },
        h('dt', { class: 'ui-overline' }, p.type === 'koncerts' ? 'Koncerts' : 'Pirmizrāde'), h('dd', { class: 'ui-tc' }, p.event.date ? `${fmtDay(p.event.date)} ${p.event.time || ''}` : '—'),
        h('dt', { class: 'ui-overline' }, 'Mēģinājumi'), h('dd', { class: 'ui-tc' }, rehText),
        h('dt', { class: 'ui-overline' }, 'Izvade'), h('dd', { class: 'ui-tc' }, isMulti() ? `${screenList().length} ekrāni · ${t.fps} fps` : t.output.width ? `${t.output.width}×${t.output.height} · ${t.fps} fps · ${srv}` : `${t.fps} fps`),
        h('dt', { class: 'ui-overline' }, 'Kodeks'), h('dd', null, t.masterCodec ? `${t.masterCodec} server · H.264 build un stage` : '—'),
        h('dt', { class: 'ui-overline' }, 'Mediju serveris'), h('dd', null, t.mediaServer || '—'),
        h('dt', { class: 'ui-overline' }, 'Sinhronizācija'), h('dd', null, t.sync || '—'),
        h('dt', { class: 'ui-overline' }, 'Mapping'), h('dd', { class: 'small' }, mapping.length ? mapping.map((m) => m.name).join(', ') : '—'),
        // 0.9.2 (-8): klientam — tikai ekrāni ar zināmu izmēru; ja tādu nav — rindu nerāda (nevis "ekrāns ?×?")
        screensShown(t).length ? [h('dt', { class: 'ui-overline' }, 'Ekrāni'), h('dd', { class: 'small' }, screensShown(t).map((s) => `${s.name || 'ekrāns'} ${s.width || '?'}×${s.height || '?'}`).join(', '))] : null,
        // operatora kontaktu klientam nerāda (arī priekšskatījumā; pub.json to vispār neieliek)
        !isClient() && t.contacts[0] && t.contacts[0].name ? [h('dt', { class: 'ui-overline' }, 'Operators'), h('dd', null, `${t.contacts[0].name} ${t.contacts[0].phone || ''}`)] : null),
      carousel()));
}

/** 1 (0.9.4): projekta piezīmes pasākuma blokā — pirmās ~3 rindas, "Rādīt visu"; klikšķis → labo uz vietas; tukšas — tikai saite "+ Piezīmes". */
function notesBlock(p) {
  const ui = (state.ui.notes = state.ui.notes || { edit: false, all: false });
  const edit = () => { ui.edit = true; ui.focus = true; render(); };
  const txt = (p.notes || '').trim();
  if (ui.edit) {
    const ta = h('textarea', { class: 'ui-input', rows: 4, 'aria-label': 'Projekta piezīmes', onInput: (e) => { p.notes = e.target.value; saveSoon(); } }, p.notes || '');
    // K6 (0.9.9): fokuss tikai atverot. Līdz 0.9.8 — pēc katras pārzīmēšanas: kamēr piezīmes bija atvērtas labošanai,
    // jebkura darbība zemāk (piem. versijas izvēle) aizritināja lapu uz augšu.
    if (ui.focus) { ui.focus = false; setTimeout(() => ta.focus(), 0); }
    return h('div', { class: 'stack-2' }, ta, h('div', { class: 'row-gap' }, btn('Gatavs', () => { ui.edit = false; render(); }, { size: 'sm' })));
  }
  if (!txt) return h('div', null, h('button', { class: 'ui-link small', type: 'button', onClick: edit }, '+ Piezīmes'));
  const long = txt.split('\n').length > 3 || txt.length > 280;
  return h('div', { class: 'stack-1 notes-block' },
    h('div', { class: 'notes-text', title: 'Klikšķis — labot', onClick: edit, style: ui.all || !long ? {} : { display: '-webkit-box', WebkitLineClamp: '3', WebkitBoxOrient: 'vertical', overflow: 'hidden' } }, txt),
    long ? h('button', { class: 'ui-link small', type: 'button', onClick: () => { ui.all = !ui.all; render(); } }, ui.all ? 'Rādīt mazāk' : 'Rādīt visu') : null);
}

// 0.9.7: vairāki ekrāni — no tech.displays; klienta lapā (pub.json) tie ir tech.screens; vecais saraksts — kā līdz šim, bez tukšajiem
const screensShown = (t) => (isMulti() ? screenList().map((s) => ({ name: s.name, ...s.output })) : t.screens.filter((s) => s && (isClient() ? s.width && s.height : s.name || s.width)));

function carousel() {
  const st = state.scan && state.scan.stage;
  const cv = isClient();
  const items = st ? [...st.images, ...st.mapping] : [];
  // klientam (0.9): tikai PDF rasējumi (atveras pārlūkā); DWG, 3D modeļi u.c. pārlūkā neatveras — nerāda
  const others = st ? (cv ? st.docs.filter((f) => /\.pdf$/i.test(f.name)) : [...st.docs, ...st.models]) : [];
  const ui = (state.ui.car = state.ui.car || { i: 0 });
  if (ui.i >= items.length) ui.i = 0;
  const cur = items[ui.i];
  const big = () => openLightbox(items, ui.i, { onShow: cv ? null : (f) => call('shell:show', f.abs) });
  const openDoc = (f) => (isWeb() ? window.open(f.url, '_blank', 'noopener') : call('shell:open', f.abs));
  if (cv && !items.length && !others.length) return null; // klientam tukšu vietu nerāda
  return h('div', { class: 'stack-2', style: { flex: '2 1 560px', minWidth: 0 } },
    h('div', { class: 'row-gap' },
      h('span', { class: 'title', style: { flex: 1 } }, 'Skatuve'),
      cv ? null : folderBtn(() => call('shell:openRel', state.root, state.data.settings.folders.stageDir), 'Atvērt mapi SKATUVE')),
    cur
      ? h('div', { class: 'car__main' },
        h('img', { src: cur.url, alt: cur.name, title: 'Atvērt lielā skatā', onClick: big }),
        h('span', { class: 'car__label' }, `${cur.rel.split('/').slice(-2, -1)[0] || ''} · ${cur.name}`),
        h('div', { class: 'car__nav' },
          btn('', () => { ui.i = (ui.i - 1 + items.length) % items.length; render(); }, { iconName: 'chevronLeft', title: 'Iepriekšējā' }),
          btn('', () => { ui.i = (ui.i + 1) % items.length; render(); }, { iconName: 'chevronRight', title: 'Nākamā' }),
          btn('', big, { iconName: 'fullscreen', title: 'Lielā skatā' }),
          cv ? null : btn('', () => hideFile(null, cur.rel), { iconName: 'eyeOff', title: 'Noņemt no rīka (fails diskā paliek)' }),
          cv ? null : btn('', () => call('shell:show', cur.abs), { iconName: 'folder', title: 'Rādīt Finder' })))
      : cv ? null : h('div', { class: 'empty', style: { aspectRatio: '16 / 7' } }, 'Ieliec skatuves bildes, pixel map un rasējumus mapē SKATUVE — tie parādīsies šeit.'),
    items.length > 1 ? h('div', { class: 'car__strip' }, items.map((it, i) => h('button', {
      class: 'car__thumb', type: 'button', 'aria-pressed': String(i === ui.i), 'aria-label': it.name, title: it.name,
      onClick: () => { ui.i = i; render(); },
    }, h('img', { src: it.url, alt: '', loading: 'lazy' })))) : null,
    others.length ? h('div', { class: 'row-gap' }, others.map((f) => h('button', { class: 'ui-btn ui-btn--sm ui-btn--ghost', type: 'button', title: cv ? `Atvērt ${f.name}` : f.rel, onClick: () => openDoc(f) }, icon('external'), f.name))) : null,
    st && !cv ? hiddenList(null, st && state.scan.hidden) : null);
}

// ---------- numuri ----------
function cuesBlock(d) {
  const { order, map } = cueNumbers();
  const counts = { green: 0, orange: 0, red: 0 };
  let total = 0;
  for (const id of order) {
    counts[d.cues[id].status] = (counts[d.cues[id].status] || 0) + 1;
    total += cueDuration(id) || 0;
  }
  const ar = outputAR();
  const add = (state.ui.addCue = state.ui.addCue || { open: false, title: '' });
  const cols = isClient() ? '48px 288px minmax(160px,1fr) 96px 72px 180px 24px' : '48px 288px minmax(160px,1fr) 96px 72px 120px 24px';

  return h('section', { class: 'stack-3', 'aria-label': 'Numuri' },
    h('div', { class: 'row-gap' },
      h('h2', { class: 'title' }, 'Numuri'),
      d.setlists.length > 1 ? h('select', { class: 'ui-input', style: { width: 'auto' }, 'aria-label': 'Setlist', onChange: (e) => { d.activeSetlist = e.target.value; saveSoon(); render(); } },
        d.setlists.map((s) => h('option', { value: s.id, selected: s.id === d.activeSetlist }, s.name))) : null,
      isClient() ? null : [counts.green ? badge(`${counts.green} gatavi`, 'success') : null,
        counts.orange ? badge(`${counts.orange} procesā`, 'warning') : null,
        counts.red ? badge(`${counts.red} nav sākti`, 'danger') : null,
        counts.noae ? badge(`${counts.noae} nav AE`) : null],
      h('span', { class: 'ui-tc ui-muted' }, `${order.length} numuri · ${fmtDur(total)}`),
      h('span', { style: { flex: 1 } }),
      isClient() ? null : [!Object.values(d.cues).some((c) => c.ltc && (c.ltc.start || c.ltc.none)) ? null : btn('LTC → PDF', async () => {
        try { await flushSave(); const f = await call('ltc:pdf', state.root, state.data); toast(`LTC saraksts: ${f.split('/').pop()} (Cuerator/eksports)`); } catch (e) { toast(e.message, 'danger'); }
      }, { title: 'Song · Start · End · LTC duration · Klipa duration — A4 PDF (PROJEKTI/Cuerator/eksports)' }),
      btn('Pārskenēt', () => rescan({ quiet: false }), { iconName: 'refresh', title: 'Nolasīt failus no diska (⌘R)' }),
      btn('Pievienot numuru', () => { add.open = true; render(); setTimeout(() => document.getElementById('add-cue')?.focus(), 0); }, { kind: 'primary', iconName: 'plus' })]),
    add.open ? h('form', {
      class: 'box row-gap',
      onSubmit: async (e) => {
        e.preventDefault();
        const title = add.title.trim();
        if (!title) return;
        try {
          await flushSave();
          const r = await call('setlist:apply', state.root, state.data, [{ include: true, title, type: 'dziesma', shortName: shortOf(title), cueId: null, flags: [] }], 'append');
          state.data = r.data;
          Object.assign(add, { open: false, title: '' });
          toast(`Numurs pievienots, mape ${r.createdFolders[0] || ''} izveidota`);
          rescan();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      },
    },
    h('label', { for: 'add-cue', class: 'ui-overline' }, 'Jauns numurs'),
    h('input', { id: 'add-cue', class: 'ui-input', style: { flex: 1 }, value: add.title, placeholder: 'Nosaukums', onInput: (e) => { add.title = e.target.value; } }),
    h('button', { class: 'ui-btn', type: 'submit' }, 'Pievienot'),
    btn('Atcelt', () => { add.open = false; render(); }, { kind: 'ghost' }),
    h('span', { class: 'ui-muted small', style: { flexBasis: '100%' } }, 'Rīks izveidos mapi MATERIALI/<nosaukums>/ (audio, bildes, prerender, stock). AE projektu tas neaiztiek.')) : null,

    order.length ? h('div', { class: 'cues' },
      h('div', { class: 'cues__head', style: { gridTemplateColumns: `20px ${cols}`, paddingLeft: 'var(--space-2)', paddingRight: !isClient() && d.publish && d.publish.url ? '52px' : null } },
        h('span'),
        ['Nr.', 'Kadrs', 'Numurs', 'Tips'].map((x) => h('span', { class: 'ui-overline' }, x)),
        h('span', { class: 'ui-overline', style: { textAlign: 'right' } }, 'Ilgums'), h('span', { class: 'ui-overline' }, 'Statuss'), h('span')),
      order.map((id) => cueRow(id, map[id], cols, ar)))
      : h('div', { class: 'empty' }, 'Numuru vēl nav. ', h('button', { class: 'ui-link', type: 'button', onClick: () => navigate('ievade') }, 'Ielīmē setlist Projekta datos'), ' vai pievieno numuru.'),
    order.length > 1 && !isClient() ? h('p', { class: 'ui-muted small', style: { margin: 0 } }, 'Secību maina, velkot aiz ⋮⋮ vai ar ⌥↑ / ⌥↓ uz iezīmētas rindas. Atsaukt — ⌘Z. Failu nosaukumi nemainās. Bildes, audio un video var ievilkt tieši uz numura rindas.') : null);
}

// ---------- secības maiņa ----------
function activeList() {
  return state.data.setlists.find((s) => s.id === state.data.activeSetlist);
}

function moveCue(id, toIndex) {
  const sl = activeList();
  const from = sl.order.indexOf(id);
  if (from < 0) return;
  const target = Math.max(0, Math.min(sl.order.length - 1, toIndex));
  if (target === from) return;
  sl.order.splice(from, 1);
  sl.order.splice(target, 0, id);
  saveSoon();
  render();
}

document.addEventListener('keydown', (e) => {
  if (state.view !== 'setlist') return;
  const a = document.activeElement;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT')) return;
  if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  const row = a && a.closest && a.closest('[data-cue]');
  if (!row) return;
  e.preventDefault();
  const id = row.dataset.cue;
  const i = activeList().order.indexOf(id);
  moveCue(id, i + (e.key === 'ArrowUp' ? -1 : 1));
  requestAnimationFrame(() => document.querySelector(`[data-cue="${id}"] .cue__row`)?.focus());
});

function cueRow(id, nr, cols, ar) {
  const c = state.data.cues[id];
  const s = state.scan && state.scan.cues[id];
  const open = state.expanded === id;
  const st = STATUS[c.status] || STATUS.red;
  const vid = s && (s.active.build || s.active.stage || s.active.server);
  const thumb = vid && vid.thumbs && (vid.thumbs[1] || vid.thumbs[0]);
  const idea = !vid && s && visibleIdeas(id)[0]; // 0.9.5: klientam — tikai "Rādīt klientam"
  const dur = cueDuration(id);
  const el = h('div', { class: `cue ${open ? 'is-open' : ''}`, 'data-cue': id, 'data-anchor': `cue:${id}` });
  // Secība: vilkt aiz ⋮⋮ (tikai rindas), faili: ievilkt bildes/audio/video uz rindas
  const grip = h('span', { class: 'cue__grip', draggable: 'true', title: 'Vilkt, lai mainītu secību (vai ⌥↑ / ⌥↓)', 'aria-hidden': 'true' }, '⋮⋮');
  grip.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-cue', id); e.dataTransfer.effectAllowed = 'move'; el.classList.add('is-dragging'); });
  grip.addEventListener('dragend', () => el.classList.remove('is-dragging'));
  const zone = (e) => (e.clientY - el.getBoundingClientRect().top < Math.min(el.offsetHeight, 120) / 2 ? 'before' : 'after');
  el.addEventListener('dragover', (e) => {
    const types = [...e.dataTransfer.types];
    if (types.includes('text/x-cue')) {
      e.preventDefault();
      const z = zone(e);
      el.classList.toggle('drop-before', z === 'before');
      el.classList.toggle('drop-after', z === 'after');
    } else if (types.includes('Files') && !open) {
      e.preventDefault();
      el.classList.add('is-filedrop');
    }
  });
  el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('drop-before', 'drop-after', 'is-filedrop'); });
  el.addEventListener('drop', (e) => {
    const moved = e.dataTransfer.getData('text/x-cue');
    el.classList.remove('drop-before', 'drop-after', 'is-filedrop');
    if (moved) {
      e.preventDefault();
      const order = activeList().order;
      const z = zone(e);
      let to = order.indexOf(id) + (z === 'after' ? 1 : 0);
      if (order.indexOf(moved) < to) to--;
      moveCue(moved, to);
    } else if (e.dataTransfer.files.length && !open) {
      e.preventDefault();
      dropFiles(id, [...e.dataTransfer.files].map((f) => window.cuerator.pathForFile(f)));
    }
  });
  const cv = isClient();
  const stShown = cv ? clientStatus(id) : st;
  el.append(h('div', { style: { display: 'flex', alignItems: 'center', paddingLeft: 'var(--space-2)' } }, cv ? h('span', { class: 'cue__grip', style: { visibility: 'hidden' } }, '⋮⋮') : grip,
    h('button', {
      class: 'cue__row', type: 'button', 'aria-expanded': String(open), style: { gridTemplateColumns: cols, flex: 1, minWidth: 0 },
      onClick: () => { state.expanded = open ? null : id; state.ui.menuOpen = null; render(); },
    },
    h('span', { class: 'ui-tc ui-muted' }, nr),
    h('span', { class: 'cue__thumb', style: { aspectRatio: ar } },
      thumb ? h('img', { src: thumb, alt: `Kadrs: ${c.title}` })
        : idea ? [ideaImg(idea, c.title), h('span', { class: 'idea-tag' }, badge(ideaTag(idea)))]
          : h('span', { class: 'ui-muted small' }, s ? (vid ? '…' : 'Vēl nav video') : '')),
    h('span', { class: 'stack-0', style: { minWidth: 0 } },
      // 0.8: pie nosaukuma — ciāns (jauni klienta) / pelēks (neatrisināti) skaitlis un klienta apstiprinājums
      h('span', { class: 'cue__title' }, h('span', { class: 'ellipsis', style: { fontWeight: 500 } }, c.title), cv ? null : countChip(id), cv ? null : approvalChip(id)),
      h('span', { class: 'ui-muted small ellipsis' }, c.artist || (cv ? '' : c.shortName),
        cv ? null : triggerChip(id))),
    h('span', { class: 'ui-muted' }, c.type),
    h('span', { class: 'ui-tc ui-muted', style: { textAlign: 'right' } }, dur ? fmtDur(dur) : '—'),
    h('span', { class: `ui-badge ui-badge--${stShown.tone}`, style: { justifySelf: 'start' } }, stShown.label),
    icon(open ? 'chevronDown' : 'chevronRight', { style: { color: 'var(--ink-muted)' } })),
    linkButton(id, { small: true }),
    triggerMenu(id)),
  open ? h('div', { class: 'cue__body' }, cueContent(id)) : '');
  return el;
}

/**
 * Trigger atšķiras no projekta noklusējuma (piem. LTC šovā fails ar manuālu palaišanu) — redzama atzīme rindā;
 * klikšķis — izvēlne, lai mainītu bez numura atvēršanas. Ja Trigger tāds pats kā projektā — nekā nerāda.
 */
function triggerInfo(id) {
  const d = state.data;
  const f = (d.settings.cueFields || []).find((x) => x.key === 'trigger');
  const v = d.cues[id].fields && d.cues[id].fields.trigger;
  const def = (d.settings.cueDefaults || {}).trigger || '';
  return f && v && v !== def ? { f, v, def } : null;
}

function triggerChip(id) {
  const t = triggerInfo(id);
  if (!t) return null;
  // span rindas pogā (poga pogā nav atļauta); klikšķis neatver rindu
  return h('span', { class: 'trig-chip', role: 'button', tabindex: '0', title: `Trigger šim numuram: ${t.v}${t.def ? ` (projektā: ${t.def})` : ''} — klikšķis, lai mainītu`,
    onClick: (e) => { e.stopPropagation(); e.preventDefault(); toggleTrig(id, e.currentTarget); },
    onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); e.preventDefault(); toggleTrig(id, e.currentTarget); } } },
  t.v);
}

// Trigger izvēlne aizveras, klikšķinot jebkur citur vai ritinot
document.addEventListener('click', () => { if (state.ui && state.ui.trigOpen) { state.ui.trigOpen = null; render(); } });
window.addEventListener('scroll', () => { if (state.ui && state.ui.trigOpen) { state.ui.trigOpen = null; render(); } }, { passive: true });

function toggleTrig(id, el) {
  const r = el.getBoundingClientRect();
  const up = r.bottom + 220 > window.innerHeight; // loga apakšā — atver uz augšu
  state.ui.trigPos = { x: r.left, y: up ? r.top - 4 : r.bottom + 4, up };
  state.ui.trigOpen = state.ui.trigOpen === id ? null : id;
  render();
}

function triggerMenu(id) {
  const t = triggerInfo(id);
  if (!t || state.ui.trigOpen !== id) return null;
  const c = state.data.cues[id];
  const set = (val) => {
    if (!val || val === t.def) delete c.fields.trigger; else c.fields.trigger = val;
    state.ui.trigOpen = null;
    saveSoon();
    render();
  };
  const pos = state.ui.trigPos || { x: 200, y: 200 };
  return h('div', { class: 'popover', role: 'listbox', 'aria-label': 'Trigger', style: { position: 'fixed', top: `${pos.y}px`, left: `${pos.x}px`, minWidth: '200px', zIndex: 50, transform: pos.up ? 'translateY(-100%)' : null } },
    t.def ? h('button', { class: 'popover__opt', type: 'button', role: 'option', onClick: (e) => { e.stopPropagation(); set(''); } }, `Kā projektā (${t.def})`) : null,
    (t.f.options || []).filter((o) => o !== t.def).map((o) => h('button', { class: 'popover__opt', type: 'button', role: 'option', 'aria-selected': String(o === t.v),
      onClick: (e) => { e.stopPropagation(); set(o); } }, o, o === t.v ? icon('check') : null)));
}

// ---------- apakšā: nepiesaistītie, mapes bez numura, ārpus setlist ----------
function extrasBlock(d) {
  const sc = state.scan;
  const { order } = cueNumbers();
  const outside = Object.keys(d.cues).filter((id) => !order.includes(id));
  const sl = d.setlists.find((s) => s.id === d.activeSetlist);
  const parts = [];

  if (sc.unattached.length) {
    parts.push(h('section', { class: 'stack-2', id: 'nepiesaistiti' },
      h('h2', { class: 'title' }, `Nepiesaistīti faili · ${sc.unattached.length}`),
      h('p', { class: 'ui-muted small', style: { margin: 0 } }, 'Nosaukumā nav neviena numura īsā nosaukuma. Izvēlies numuru — rīks to atcerēsies (fails netiek pārsaukts).'),
      h('div', { class: 'list' }, sc.unattached.map((f) => h('div', { class: 'grid-row', style: { gridTemplateColumns: 'minmax(0,1fr) 72px 80px 220px 32px' } },
        h('span', { class: 'ui-tc ellipsis', title: f.rel }, f.rel),
        badge(f.role),
        h('span', { class: 'ui-tc ui-muted' }, fmtSize(f.size)),
        h('select', { class: 'ui-input cell-input', 'aria-label': `Piesaistīt ${f.name}`, onChange: (e) => {
          const cid = e.target.value;
          if (!cid) return;
          d.cues[cid].pinnedFiles[f.rel] = { role: f.role, version: f.version };
          saveSoon.flush();
          toast(`${f.name} piesaistīts numuram ${d.cues[cid].title}`);
          setTimeout(rescan, 300);
        } }, h('option', { value: '' }, 'Piesaistīt numuram…'), order.map((id) => h('option', { value: id }, d.cues[id].title))),
        folderBtn(() => call('shell:show', f.abs), 'Rādīt Finder'))))));
  }

  if (sc.foldersWithoutCue.length) {
    parts.push(h('section', { class: 'stack-2' },
      h('h2', { class: 'title' }, `Mapes bez numura · ${sc.foldersWithoutCue.length}`),
      h('div', { class: 'list' }, sc.foldersWithoutCue.map((rel) => h('div', { class: 'grid-row', style: { gridTemplateColumns: 'minmax(0,1fr) auto auto' } },
        h('span', { class: 'ui-tc ellipsis' }, rel),
        btn('Izveidot numuru no mapes', () => {
          const title = rel.split('/').pop();
          const taken = new Set(Object.values(d.cues).map((c) => c.shortName.toLowerCase()));
          let sn = shortOf(title);
          for (let i = 2; taken.has(sn.toLowerCase()); i++) sn = `${shortOf(title)}_${i}`;
          const id = newId();
          d.cues[id] = { title, shortName: sn, artist: '', type: 'dziesma', folder: rel, duration: null, status: 'noae', final: {}, notes: '', fields: {}, links: {}, lyricsSource: null, thumbnails: {}, pinnedFiles: {}, ignoredFiles: [], customFields: [] };
          sl.order.push(id);
          saveSoon.flush();
          setTimeout(rescan, 300);
          render();
        }, { size: 'sm' }),
        folderBtn(() => call('shell:openRel', state.root, rel), 'Atvērt mapi'))))));
  }

  if (outside.length) {
    parts.push(h('section', { class: 'stack-2' },
      h('h2', { class: 'title' }, `Ārpus setlist · ${outside.length}`),
      h('div', { class: 'list' }, outside.map((id) => h('div', { class: 'grid-row', style: { gridTemplateColumns: 'minmax(0,1fr) auto' } },
        h('span', null, d.cues[id].title, h('span', { class: 'ui-muted small' }, ` · ${d.cues[id].shortName}`)),
        btn('Atgriezt setlist beigās', () => { sl.order.push(id); saveSoon(); render(); }, { size: 'sm' }))))));
  }
  return parts.length ? h('div', { class: 'stack-8' }, parts) : null;
}
