// References (0.9.4): numura references — bildes un video. Pievienot, aizstāt, noņemt no rīka (diskā nekas netiek dzēsts), secība.
// Faili ir patiesība: references/ mape; secība glabājas project.json (cues.<id>.refOrder, rel ceļi).
// 0.9.5 (ideja 10, -8 2026-12-16): "Rādīt klientam" katrai referencei (cues.<id>.refsClient, noklusējums — izslēgts);
// klients redz tikai atzīmētās: numura lapā galerija "Skices" (vienmēr), Setlist rindā / Storyboard — kamēr nav video.
import { h, icon, btn, folderBtn, fmtDur } from './dom.js';
import { state, call, saveSoon, flushSave, render, rescan, toast, dropReport, isClient, isWeb } from './app.js';
import { openLightbox } from './lightbox.js';
import { dropFiles, dropTarget, hideFile, unhideFile, hiddenList, outputAR } from './views/cue.js';

const NATIVE = ['h264', 'vp8', 'vp9', 'av1']; // <video> atskaņo pats (pieņemts; citiem — proxy)
const showInFinder = (f) => call('shell:show', f.abs);
const isVideo = (f) => f.kind === 'video';

export const refsOf = (id) => state.scan.cues[id].ideas;
/** 0.9.5: references, ko rāda šajā skatā — rīkā visas, klienta skatā tikai ar "Rādīt klientam". */
export function visibleIdeas(id) {
  const s = state.scan && state.scan.cues[id];
  if (!s) return [];
  if (!isClient()) return s.ideas;
  const allow = new Set((state.data.cues[id] && state.data.cues[id].refsClient) || []);
  return s.ideas.filter((f) => allow.has(f.rel));
}
/** Birka Setlist rindā: rīkā "ideja", klientam "skice"; video — ar ▶. */
export const ideaTag = (it) => `${isClient() ? 'skice' : 'ideja'}${it.kind === 'video' ? ' ▶' : ''}`;
const isShared = (id, rel) => ((state.data.cues[id] && state.data.cues[id].refsClient) || []).includes(rel);
function toggleClient(id, rel) {
  const c = state.data.cues[id];
  const l = c.refsClient || [];
  c.refsClient = l.includes(rel) ? l.filter((x) => x !== rel) : [...l, rel];
  saveSoon();
  render();
}
export function hiddenRefs(id) {
  const c = state.data.cues[id];
  const pre = `${(c.folder || '').toLowerCase()}/references/`;
  return state.scan.cues[id].hiddenFiles.filter((f) => f.rel.toLowerCase().startsWith(pre));
}

/** Saglabā secību: redzamie (norādītā secībā), tad paslēptie (lai atjaunojot nezaudē vietu). Nepastāvošos neglabā. */
function setOrder(id, rels) {
  const c = state.data.cues[id];
  const vis = new Set(rels);
  const hidden = new Set(hiddenRefs(id).map((f) => f.rel));
  c.refOrder = [...rels, ...(c.refOrder || []).filter((r) => !vis.has(r) && hidden.has(r))];
  const s = state.scan.cues[id];
  const by = new Map(s.ideas.map((f) => [f.rel, f]));
  s.ideas = rels.map((r) => by.get(r)).filter(Boolean); // uzreiz redzams, nevis pēc pārskenēšanas
  saveSoon();
}

function move(id, k, to) {
  const rels = refsOf(id).map((f) => f.rel);
  if (k < 0 || k >= rels.length || to < 0 || to >= rels.length || k === to) return;
  const [x] = rels.splice(k, 1);
  rels.splice(to, 0, x);
  setOrder(id, rels);
  state.ui.ideaIdx = { ...(state.ui.ideaIdx || {}), [id]: to };
  render();
  setTimeout(() => document.querySelector(`[data-ref-thumb="${to}"]`)?.focus(), 0);
}

const drop = (id, paths) => dropFiles(id, paths, { target: 'references' });

async function chooseRefs(id) {
  const paths = await call('intake:choose');
  if (paths && paths.length) drop(id, paths);
}

/** Aizstāt: jaunais ieņem vecā vietu secībā, vecais tiek noņemts no rīka (diskā paliek). add=true — tikai pievieno. */
async function replaceRef(id, oldRel, paths, { add = false } = {}) {
  try {
    await flushSave();
    const r = await call('cue:drop', state.root, state.data, id, [paths[0]], { target: 'references' });
    const nu = r.done && r.done[0] && r.done[0].to;
    if (!nu) {
      if (r.skipped && r.skipped.length) toast('Šī reference jau ir.');
      else dropReport(r);
      return;
    }
    const c = state.data.cues[id];
    if (!add) {
      const order = refsOf(id).map((f) => f.rel);
      const i = order.indexOf(oldRel);
      if (i >= 0) order[i] = nu; else order.push(nu);
      c.refOrder = [...order, ...(c.refOrder || []).filter((x) => !order.includes(x) && x !== oldRel)];
      if (!c.ignoredFiles.includes(oldRel)) c.ignoredFiles.push(oldRel);
      if ((c.refsClient || []).includes(oldRel)) c.refsClient = c.refsClient.map((x) => (x === oldRel ? nu : x)); // 0.9.5: aizstātā vietā klients redz jauno
    }
    saveSoon();
    toast(add ? 'Reference pievienota.' : 'Aizstāts. Vecais fails palika diskā un ir sadaļā "Noņemti no rīka".');
    rescan();
  } catch (e) { toast(e.message, 'danger'); }
}

function removeRef(id, cur, i) {
  const n = refsOf(id).length;
  state.ui.ideaIdx = { ...(state.ui.ideaIdx || {}), [id]: Math.max(0, Math.min(i, n - 2)) };
  hideFile(id, cur.rel);
}

// ---------- video atskaņošana ----------
function videoView(id, cur) {
  const px = (state.ui.refProxy = state.ui.refProxy || {});
  const needs = cur.meta && !cur.meta.error && cur.meta.codec && !NATIVE.includes(cur.meta.codec);
  const askProxy = () => {
    if (px[cur.rel]) return;
    px[cur.rel] = { status: 'loading' };
    call('ref:proxy', state.root, cur.rel).then((r) => { px[cur.rel] = r.url ? { status: 'ready', url: r.url } : { status: 'error', error: r.error }; render(); })
      .catch((e) => { px[cur.rel] = { status: 'error', error: e.message }; render(); });
  };
  if (needs) askProxy();
  const p = px[cur.rel];
  if (p && p.status === 'loading') return h('div', { class: 'ideas__note' }, 'Gatavo atskaņošanas kopiju (kešatmiņā, avots netiek mainīts)…');
  if (p && p.status === 'error') {
    return h('div', { class: 'ideas__note' }, `Šo video rīkā nevar atskaņot${p.error ? ` (${p.error})` : ''}. `,
      btn('Atvērt ar sistēmu', () => call('shell:open', cur.abs), { size: 'sm' }));
  }
  const v = h('video', {
    controls: true, loop: true, playsinline: true, preload: 'metadata', poster: cur.thumbs && cur.thumbs[0] ? cur.thumbs[0] : null,
    src: p && p.status === 'ready' ? p.url : cur.url, 'aria-label': cur.name,
    onError: () => { if (!(p && p.status === 'ready')) { askProxy(); render(); } },
  });
  v.muted = true;
  return v;
}

function thumb(id, it, k, i) {
  const ui = (state.ui.ideaIdx = state.ui.ideaIdx || {});
  const rp = state.ui.refReplace;
  const el = h('button', {
    class: 'car__thumb ref-thumb', type: 'button', draggable: 'true', 'data-ref-thumb': k, 'aria-pressed': String(k === i),
    title: `${it.name} — velc, lai mainītu secību; ievelc failu, lai aizstātu; ⌥← / ⌥→ pārvieto`,
    onClick: () => { ui[id] = k; render(); },
    onKeydown: (e) => {
      if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); move(id, k, k + (e.key === 'ArrowLeft' ? -1 : 1)); }
    },
    onDragstart: (e) => { e.dataTransfer.setData('text/x-ref', String(k)); e.dataTransfer.effectAllowed = 'move'; },
    onDragover: (e) => {
      const t = [...(e.dataTransfer?.types || [])];
      if (t.includes('text/x-ref') || t.includes('Files')) { e.preventDefault(); el.classList.add('is-over'); }
    },
    onDragleave: () => el.classList.remove('is-over'),
    onDrop: (e) => {
      el.classList.remove('is-over');
      const t = [...(e.dataTransfer?.types || [])];
      if (t.includes('text/x-ref')) { e.preventDefault(); move(id, Number(e.dataTransfer.getData('text/x-ref')), k); }
      else if (t.includes('Files')) {
        e.preventDefault(); e.stopPropagation();
        const paths = [...e.dataTransfer.files].map((f) => window.cuerator.pathForFile(f)).filter(Boolean);
        if (paths.length) { state.ui.refReplace = { cueId: id, rel: it.rel, paths }; render(); }
      }
    },
  },
  isVideo(it) ? (it.thumbs && it.thumbs[0] ? h('img', { src: it.thumbs[0], alt: '', loading: 'lazy' }) : h('span', { class: 'ref-thumb__ph' }, '…')) : h('img', { src: it.url, alt: '', loading: 'lazy' }),
  isVideo(it) ? h('span', { class: 'ref-thumb__play' }, icon('play'), it.meta && it.meta.duration ? fmtDur(it.meta.duration) : '') : null,
  rp && rp.cueId === id && rp.rel === it.rel ? h('span', { class: 'ref-thumb__pick' }, 'aizstāt?') : null,
  isShared(id, it.rel) ? h('span', { class: 'ref-thumb__client', title: 'Redz klients' }, icon('eye')) : null);
  return el;
}

function replaceBox(id) {
  const rp = state.ui.refReplace;
  if (!rp || rp.cueId !== id) return null;
  const old = refsOf(id).find((f) => f.rel === rp.rel);
  const nm = rp.paths[0].split('/').pop();
  const done = () => { state.ui.refReplace = null; render(); };
  return h('div', { class: 'box row-gap', role: 'alert' },
    h('span', { style: { flex: 1 } }, `Aizstāt «${old ? old.name : rp.rel.split('/').pop()}» ar «${nm}»? Vecais fails diskā paliek (noņemts no rīka).`,
      rp.paths.length > 1 ? ` Tiks ņemts tikai pirmais fails.` : ''),
    btn('Aizstāt', () => { const x = state.ui.refReplace; state.ui.refReplace = null; replaceRef(id, x.rel, x.paths); }, { size: 'sm', kind: 'primary' }),
    btn('Pievienot kā jaunu', () => { const x = state.ui.refReplace; state.ui.refReplace = null; replaceRef(id, x.rel, x.paths, { add: true }); }, { size: 'sm' }),
    btn('Atcelt', done, { size: 'sm', kind: 'ghost' }));
}

/** Galerija. big — liels skats (kad numuram vēl nav video). */
export function refsGallery(id, { big = true } = {}) {
  const refs = refsOf(id);
  const ui = (state.ui.ideaIdx = state.ui.ideaIdx || {});
  const i = Math.min(ui[id] || 0, Math.max(0, refs.length - 1));
  const cur = refs[i];
  const bar = h('div', { class: 'row-gap' },
    btn('Pievienot', () => chooseRefs(id), { size: 'sm', iconName: 'plus', title: 'Izvēlies bildes vai video (tās tiek nokopētas uz references/)' }),
    cur ? btn('Aizstāt…', async () => { const p = await call('intake:choose'); if (p && p.length) replaceRef(id, cur.rel, [p[0]]); }, { size: 'sm', title: 'Jaunais fails ieņem šīs references vietu; vecais paliek diskā' }) : null,
    cur ? btn('Noņemt no rīka', () => removeRef(id, cur, i), { size: 'sm', iconName: 'eyeOff', title: 'Fails diskā paliek; atjaunot var zem galerijas' }) : null,
    cur ? h('label', { class: 'switch small', title: 'Klients redz šo referenci klienta lapā (pēc "Publicēt"): numura lapā sadaļā "Skices", Setlist un Storyboard — kamēr nav video' },
      h('input', { type: 'checkbox', checked: isShared(id, cur.rel), 'data-ref-client': '', onChange: () => toggleClient(id, cur.rel) }), 'Rādīt klientam') : null,
    h('span', { style: { flex: 1 } }),
    cur ? folderBtn(() => showInFinder(cur), 'Rādīt Finder') : null);
  const hint = h('span', { class: 'ui-muted small' }, 'Ievelc bildi vai video uz galerijas; ievelc uz kādas references — aizstās to. ⌘V — ekrānuzņēmums vai kopēts fails.');
  const hid = hiddenList(id, hiddenRefs(id), `hiddenrefs:${id}`);
  if (!refs.length) {
    return dropTarget(h('div', { class: 'stack-2 ideas ideas--empty' },
      h('div', { class: 'empty', style: { aspectRatio: big ? outputAR() : null, maxHeight: '40vh' } },
        icon('image'), 'Vēl nav references. Pievieno bildes, video, moodboard, ekrānuzņēmumus — tās būs redzamas šeit.'),
      h('div', { class: 'row-gap' }, btn('Pievienot', () => chooseRefs(id), { size: 'sm', iconName: 'plus' }), hint), hid), id, { target: 'references' });
  }
  const main = isVideo(cur)
    ? h('div', { class: 'ideas__main ideas__main--video', style: big ? { aspectRatio: outputAR() } : { maxHeight: '40vh' } },
      videoView(id, cur), h('span', { class: 'car__label' }, `reference ${i + 1}/${refs.length} · ${cur.name}`))
    : h('div', { class: 'ideas__main', style: big ? { aspectRatio: outputAR() } : { maxHeight: '40vh' } },
      h('img', { src: cur.url, alt: cur.name, onClick: () => openLightbox(refs, i, { onShow: showInFinder, resolveVideo }) }),
      h('span', { class: 'car__label' }, `reference ${i + 1}/${refs.length} · ${cur.name}`));
  return dropTarget(h('div', { class: 'ideas', 'data-refs': id },
    main,
    isVideo(cur) ? h('div', { class: 'row-gap' }, btn('Lielā skatā', () => openLightbox(refs, i, { onShow: showInFinder, resolveVideo }), { size: 'sm', iconName: 'fullscreen' })) : null,
    replaceBox(id),
    h('div', { class: 'ideas__strip' }, refs.map((it, k) => thumb(id, it, k, i))),
    bar, hint, hid), id, { target: 'references' });
}

/** Lightbox video: tas pats ceļš kā galerijā (pats fails vai proxy). */
async function resolveVideo(item) {
  if (item.meta && NATIVE.includes(item.meta.codec)) return item.url;
  const r = await call('ref:proxy', state.root, item.rel);
  if (!r.url) throw new Error(r.error || 'nav atskaņojams');
  return r.url;
}

/** Sakļaujamā sadaļa zem numura video (kad video jau ir). */
export function refsCollapsed(id, collapseHead, dropTargetFn) {
  const s = state.scan.cues[id];
  const k = `ideas:${id}`;
  const open = (state.ui.open || {})[k];
  const hn = hiddenRefs(id).length;
  return h('section', { class: 'stack-2' },
    collapseHead(k, `References (${s.ideas.length}${hn ? `, noņemtas ${hn}` : ''})`, open,
      open ? null : btn('Pievienot', () => chooseRefs(id), { size: 'sm', iconName: 'plus', kind: 'ghost' })),
    open ? refsGallery(id, { big: false }) : null);
}

// ---------- klienta skats (0.9.5): tikai skatīšanās ----------
function clientVideo(id, cur) {
  if (!isWeb()) return videoView(id, cur); // priekšskatījums rīkā — tas pats ceļš kā galerijā (proxy, ja vajag)
  const v = h('video', { controls: true, loop: true, playsinline: true, preload: 'metadata', poster: cur.thumbs && cur.thumbs[0] ? cur.thumbs[0] : null, src: cur.url, 'aria-label': cur.name });
  v.muted = true;
  return v;
}

/** Skices klientam — galerija bez pogām (tikai atzīmētās "Rādīt klientam"). */
export function clientRefsGallery(id, { big = true } = {}) {
  const refs = visibleIdeas(id);
  if (!refs.length) return null;
  const ui = (state.ui.ideaIdx = state.ui.ideaIdx || {});
  const i = Math.min(ui[id] || 0, refs.length - 1);
  const cur = refs[i];
  const lb = () => openLightbox(refs, i, { resolveVideo: isWeb() ? async (it) => it.url : resolveVideo });
  const style = big ? { aspectRatio: outputAR() } : { maxHeight: '40vh' };
  const main = isVideo(cur)
    ? h('div', { class: 'ideas__main ideas__main--video', style }, clientVideo(id, cur), h('span', { class: 'car__label' }, `skice ${i + 1}/${refs.length}`))
    : h('div', { class: 'ideas__main', style }, h('img', { src: cur.url, alt: cur.name, onClick: lb }), h('span', { class: 'car__label' }, `skice ${i + 1}/${refs.length}`));
  return h('div', { class: 'ideas', 'data-client-refs': id },
    main,
    refs.length > 1 ? h('div', { class: 'ideas__strip' }, refs.map((it, k) => h('button', {
      class: 'car__thumb ref-thumb', type: 'button', 'aria-pressed': String(k === i), title: it.name, onClick: () => { ui[id] = k; render(); },
    }, isVideo(it) ? (it.thumbs && it.thumbs[0] ? h('img', { src: it.thumbs[0], alt: '', loading: 'lazy' }) : h('span', { class: 'ref-thumb__ph' }, '▶')) : h('img', { src: it.url, alt: '', loading: 'lazy' }),
    isVideo(it) ? h('span', { class: 'ref-thumb__play' }, icon('play'), it.meta && it.meta.duration ? fmtDur(it.meta.duration) : '') : null))) : null,
    isVideo(cur) ? h('div', { class: 'row-gap' }, btn('Lielā skatā', lb, { size: 'sm', iconName: 'fullscreen' })) : null);
}

/** Klientam zem video (kad tas jau ir): sakļauta sadaļa "Skices (N)". */
export function clientRefsCollapsed(id, collapseHead) {
  const n = visibleIdeas(id).length;
  if (!n) return null;
  const k = `cideas:${id}`;
  const open = (state.ui.open || {})[k];
  return h('section', { class: 'stack-2' }, collapseHead(k, `Skices (${n})`, open), open ? clientRefsGallery(id, { big: false }) : null);
}

export { unhideFile };
