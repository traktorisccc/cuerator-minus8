// Sākums (atvērt / jauns projekts) un esošas mapes pārvēršana projektā.
import { h, btn, badge, field, fmtDay } from '../dom.js';
import { state, call, openProject, confirmBootstrap, render, toast, newDraft } from '../app.js';

export function renderStart() {
  return h('div', { class: 'container container--narrow stack-6' },
    h('section', { class: 'panel stack-4' },
      h('h1', { class: 'heading' }, 'Atvērt projektu'),
      h('p', { class: 'ui-muted', style: { margin: 0 } }, 'Izvēlies projekta mapi (piem. 2026-05_Koncerts_Riga). Ja tajā vēl nav Cuerator faila, rīks to sagatavos no esošajām mapēm un failiem.'),
      h('div', null, btn('Izvēlēties mapi', async () => { const p = await call('project:choose'); if (p) openProject(p); }, { kind: 'primary', size: 'lg', iconName: 'folder' })),
      state.recent.length ? h('div', { class: 'stack-2' },
        h('span', { class: 'ui-overline' }, 'Nesen atvērti'),
        h('div', { class: 'list' }, state.recent.map((r) => h('button', { class: 'list-row', type: 'button', onClick: () => openProject(r.root) },
          h('span', { style: { fontWeight: 500 } }, r.title),
          h('span', { class: 'ui-tc ui-muted ellipsis', style: { flex: 1, textAlign: 'right' } }, r.root))))) : null),
    h('section', { class: 'panel stack-4' },
      h('h2', { class: 'title' }, 'Jauns projekts'),
      h('p', { class: 'ui-muted', style: { margin: 0 } }, 'Vispirms ievadi pasākumu, setlist un tehniskos datus. Mapes uz diska rīks izveidos tikai tad, kad nospiedīsi "Izveidot mapju struktūru" Projekta datu apakšā.'),
      h('div', { class: 'row-gap' },
        btn('Jauns projekts', () => newDraft().catch((e) => toast(e.message, 'danger')), { iconName: 'plus' }),
        state.hasDraft ? btn('Turpināt melnrakstu', () => newDraft({ resume: true }).catch((e) => toast(e.message, 'danger')), { kind: 'ghost' }) : null)));
}

export function renderBootstrap() {
  const d = state.data;
  const order = d.setlists[0].order;
  const t = d.tech;
  return h('div', { class: 'container container--narrow stack-6' },
    h('section', { class: 'panel stack-4' },
      h('h1', { class: 'heading' }, 'Šajā mapē vēl nav Cuerator projekta'),
      h('p', { class: 'ui-tc ui-muted', style: { margin: 0 } }, state.root),
      h('p', { style: { margin: 0 } }, 'Rīks apskatīja mapes un failus. Ja apstiprināsi, tas izveidos tikai vienu failu — PROJEKTI/Cuerator/project.json. Esošie faili netiek ne pārvietoti, ne pārsaukti.'),
      h('dl', { class: 'dl' },
        h('dt', { class: 'ui-overline' }, 'Nosaukums'), h('dd', null, d.project.title, d.project.event.date ? h('span', { class: 'ui-muted' }, ` · ${fmtDay(d.project.event.date)}`) : null),
        h('dt', { class: 'ui-overline' }, 'Numuri'), h('dd', null, order.length ? order.map((id) => d.cues[id].title).join(', ') : h('span', { class: 'ui-muted' }, 'nav atrasti — pievienosi Projekta datos')),
        h('dt', { class: 'ui-overline' }, 'Izvade'), h('dd', { class: 'ui-tc' }, t.output.width ? `${t.output.width}×${t.output.height} · no ${t.output.source.split('/').pop()}` : '—'),
        h('dt', { class: 'ui-overline' }, 'Server mapping'), h('dd', null, d.settings.serverMapping === 'compact' ? `atsevišķs kompakts ${t.serverOutput.width}×${t.serverOutput.height}` : 'tas pats kā build'),
        h('dt', { class: 'ui-overline' }, 'fps'), h('dd', { class: 'ui-tc' }, String(t.fps))),
      state.warnings.length ? h('div', { class: 'notice' }, badge('Uzmanību', 'warning'), state.warnings.join(' ')) : null,
      h('div', { class: 'row-gap' },
        btn('Izveidot projekta failu', () => confirmBootstrap().catch((e) => toast(e.message, 'danger')), { kind: 'primary', size: 'lg' }),
        btn('Atcelt', () => { state.view = 'start'; state.root = null; state.data = null; render(); }, { kind: 'ghost' }))));
}
