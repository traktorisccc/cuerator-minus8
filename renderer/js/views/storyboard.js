// Storyboard: viss šovs pēc kārtas, maksimāli vizuāli (autora komentārs 0.4/4).
// 0.6: otrs pārslēgs "Lieli kadri / Kompakts" — kompaktais: viens kadrs (50 %) katram numuram rindās, viss šovs vienā ekrānā.
// Katram numuram tikai kārtas numurs, nosaukums un statuss; 3 kadri (10 / 50 / 90 %) viens zem otra pilnā platumā.
// Pārslēgs "Stage preview" / "Build preview": noklusējums Stage; ja projektā stage renderu nav vispār — Build.
// Ja numuram izvēlētās lomas video nav — rāda otru; ja nav neviena — pirmo ideju. Klikšķis → numura lapa.
import { h, badge } from '../dom.js';
import { state, render, navigate, isClient, clientStatus } from '../app.js';
import { cueNumbers, outputAR, STATUS } from './cue.js';
import { visibleIdeas } from '../refs.js';
const ideaSrc = (i) => (i.kind === 'video' ? (i.thumbs && i.thumbs[0]) || '' : i.url); // 0.9.4: video reference → pirmais kadrs

const ROLES = [['stage', 'Stage preview'], ['build', 'Build preview']];
const SIZES = [['large', 'Lieli kadri'], ['compact', 'Kompakts']];

function savedSize() {
  try { return localStorage.getItem('cuerator.sbSize') || 'large'; } catch { return 'large'; }
}
function setSize(v) {
  state.ui.sbSize = v;
  try { localStorage.setItem('cuerator.sbSize', v); } catch { /* nav */ }
  render();
}

function defaultRole(order) {
  const anyStage = state.scan && order.some((id) => state.scan.cues[id] && state.scan.cues[id].active.stage);
  return anyStage ? 'stage' : 'build';
}

export function renderStoryboard() {
  const d = state.data;
  const { order, map } = cueNumbers();
  const role = state.ui.sbRole || defaultRole(order);
  const size = state.ui.sbSize || savedSize();
  const cv = isClient();
  const counts = { noae: 0, red: 0, orange: 0, green: 0 };
  order.forEach((id) => { const k = d.cues[id].status; counts[k in counts ? k : 'red']++; });

  return h('div', { class: 'container container--wide stack-6' },
    h('div', { class: 'row-gap' },
      h('h1', { class: 'heading' }, 'Storyboard'),
      cv ? null : [counts.green ? badge(`${counts.green} gatavi`, 'success') : null,
        counts.orange ? badge(`${counts.orange} procesā`, 'warning') : null,
        counts.red ? badge(`${counts.red} nav sākti`, 'danger') : null,
        counts.noae ? badge(`${counts.noae} nav AE`) : null],
      h('span', { style: { flex: 1 } }),
      h('div', { class: 'stack-1', style: { alignItems: 'flex-end' } },
        h('div', { class: 'ui-tabs', role: 'tablist', 'aria-label': 'Priekšskatījums' },
          ROLES.map(([r, l]) => h('button', {
            class: 'ui-tab', role: 'tab', type: 'button', 'aria-selected': String(role === r),
            onClick: () => { state.ui.sbRole = r; render(); },
          }, l))),
        h('div', { class: 'ui-tabs', role: 'tablist', 'aria-label': 'Izmērs' },
          SIZES.map(([v, l]) => h('button', {
            class: 'ui-tab', role: 'tab', type: 'button', 'aria-selected': String(size === v),
            onClick: () => setSize(v),
          }, l))))),
    !state.scan ? h('p', { class: 'ui-muted' }, 'Nolasa failus…')
      : order.length ? (size === 'compact'
        ? h('div', { class: 'sbc' }, order.map((id) => compact(id, map[id], role)))
        : h('div', { class: 'sb' }, order.map((id) => block(id, map[id], role))))
        : h('div', { class: 'empty' }, 'Numuru vēl nav — ielīmē setlist Projekta datos.'));
}

function block(id, nr, role) {
  const c = state.data.cues[id];
  const s = state.scan.cues[id];
  const other = role === 'build' ? 'stage' : 'build';
  const vid = s && (s.active[role] || s.active[other] || null);
  const ar = vid && vid.meta && vid.meta.width ? `${vid.meta.width} / ${vid.meta.height}` : outputAR();
  const st = isClient() ? clientStatus(id) : (STATUS[c.status] || STATUS.red);
  const thumbs = vid ? (vid.thumbs || [null, null, null]) : null;
  const idea = !vid && s && visibleIdeas(id)[0]; // 0.9.5: klientam — tikai "Rādīt klientam"
  return h('button', { class: 'sb__block', type: 'button', onClick: () => navigate('cue', { cueId: id }), title: `Atvērt: ${c.title}` },
    h('span', { class: 'sb__head' },
      h('span', { class: 'ui-tc ui-muted sb__nr' }, nr),
      h('span', { class: 'sb__title' }, c.title),
      h('span', { class: `ui-badge ui-badge--${st.tone}` }, st.label)),
    h('span', { class: 'sb__frames' },
      thumbs ? thumbs.map((t) => h('span', { class: 'sb__frame', style: { aspectRatio: ar } }, t ? h('img', { src: t, alt: '', loading: 'lazy' }) : h('span', { class: 'ui-muted small' }, '…')))
        : idea ? h('span', { class: 'sb__frame', style: { aspectRatio: ar } }, h('img', { src: ideaSrc(idea), alt: '', style: { objectFit: 'contain' } }))
          : h('span', { class: 'sb__frame sb__frame--empty', style: { aspectRatio: ar } }, h('span', { class: 'ui-muted' }, 'Vēl nav video'))));
}

/** Kompaktais skats: viens kadrs (vidus, 50 %), zem tā nr. · nosaukums · statusa punkts. */
function compact(id, nr, role) {
  const c = state.data.cues[id];
  const s = state.scan.cues[id];
  const other = role === 'build' ? 'stage' : 'build';
  const vid = s && (s.active[role] || s.active[other] || null);
  const ar = vid && vid.meta && vid.meta.width ? `${vid.meta.width} / ${vid.meta.height}` : outputAR();
  const st = isClient() ? clientStatus(id) : (STATUS[c.status] || STATUS.red);
  const t = vid && vid.thumbs ? (vid.thumbs[1] || vid.thumbs[0]) : null;
  const idea = !vid && s && visibleIdeas(id)[0]; // 0.9.5: klientam — tikai "Rādīt klientam"
  return h('button', { class: 'sbc__item', type: 'button', onClick: () => navigate('cue', { cueId: id }), title: `${nr} ${c.title} — ${st.label}` },
    h('span', { class: 'sbc__frame', style: { aspectRatio: ar } },
      t ? h('img', { src: t, alt: '', loading: 'lazy' })
        : idea ? h('img', { src: ideaSrc(idea), alt: '', style: { objectFit: 'contain' } })
          : h('span', { class: 'ui-muted small' }, vid ? '…' : 'Vēl nav video')),
    h('span', { class: 'sbc__cap' },
      h('span', { class: 'ui-tc ui-muted' }, nr),
      h('span', { class: 'ellipsis', style: { flex: 1, minWidth: 0 } }, c.title),
      h('span', { class: `ui-dot ui-dot--${st.tone}`, 'aria-label': st.label, title: st.label })));
}
