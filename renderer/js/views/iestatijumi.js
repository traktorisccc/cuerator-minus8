// 0.9.5 (-8 lēmums 2026-12-17): Iestatījumi — vieni visiem projektiem, atver ar zobratu zīmola rindā.
//   Autors              — vārds (redzams komentāros), id (komentāru fails komentari/<id>.jsonl), savs logo (noklusējums — Cuerator)
//   Klienta skats web   — servera dati publicēšanai (agrāk cilnē "Klientam"), "Pārbaudīt serveri", "Projekti serverī"
// Vēlāk te var nākt citi iestatījumi (atjauninājumi, papildu mapes).
import { h, btn, field, badge } from '../dom.js';
import { state, call, render, toast, closeSettings, loadSettings, syncAuthorName, authorName } from '../app.js';
import { renderServerSettings } from '../publish.js';

const sui = () => (state.ui.settings = state.ui.settings || { name: null, id: null, busy: null, err: null });

const section = (id, title, sub, ...body) => h('section', { class: 'panel stack-3', id },
  h('div', { class: 'stack-1' }, h('h2', { class: 'title' }, title), sub ? h('p', { class: 'ui-muted small', style: { margin: 0 } }, sub) : null),
  ...body);

function authorSection() {
  const u = sui();
  const s = state.settings || { author: { id: 'autors', name: '' }, saved: false, logoUrl: null };
  if (u.name == null) u.name = s.author.name || '';
  if (u.id == null) u.id = s.saved ? s.author.id : '';
  const save = async () => {
    u.busy = 'author'; u.err = null; render();
    try {
      state.settings = await call('settings:saveAuthor', { id: u.id.trim(), name: u.name.trim() });
      u.name = state.settings.author.name; u.id = state.settings.author.id;
      syncAuthorName();
      toast('Saglabāts');
    } catch (e) { u.err = e.message; }
    u.busy = null; render();
  };
  const logoAct = async (channel) => {
    u.busy = 'logo'; u.err = null; render();
    try { const r = await call(channel); if (r) state.settings = r; } catch (e) { u.err = e.message; }
    u.busy = null; render();
  };
  const preview = s.logoUrl || new URL('../../assets/logo-cuerator.png', import.meta.url).href;
  return section('set-author', 'Autors', 'Kas strādā šajā datorā. Vārds redzams komentāros (arī klienta lapā un AE marķieros).',
    !s.saved ? h('div', { class: 'notice notice--warn' }, h('span', null, 'Ieraksti savu vārdu vai pseidonīmu — līdz tam komentāri tiek saglabāti kā "autors".')) : null,
    u.err ? h('div', { class: 'notice' }, badge('Kļūda', 'danger'), h('span', null, u.err)) : null,
    h('div', { class: 'form-grid' },
      field('Vārds', h('input', { class: 'ui-input', id: 'set-name', value: u.name, placeholder: 'piem. -8', maxlength: 40, onInput: (e) => { u.name = e.target.value; } }),
        'Tā tevi redz komentāros.'),
      field('ID', h('input', { class: 'ui-input ui-tc', id: 'set-id', value: u.id, placeholder: 'piem. minus8', maxlength: 40, onInput: (e) => { u.id = e.target.value; } }),
        `Komentāru fails: komentari/${(u.id || '').trim() || '…'}.jsonl. Tikai latīņu burti, cipari, - un _. Tukšs — no vārda. Ja tavi komentāri jau ir projektos, ieraksti to pašu ID, kas faila nosaukumā.`)),
    h('div', { class: 'row-gap' }, btn(u.busy === 'author' ? 'Saglabā…' : 'Saglabāt', save, { kind: 'primary', size: 'sm', disabled: !!u.busy, id: 'set-save' }),
      s.saved ? h('span', { class: 'ui-muted small' }, `Tagad: ${authorName(s.author.id) || s.author.id} (${s.author.id})`) : null),
    h('div', { class: 'stack-2' },
      h('span', { class: 'ui-overline' }, 'Logo'),
      h('div', { class: 'row-gap' },
        h('img', { class: 'logo-preview', src: preview, alt: s.logoUrl ? 'Savs logo' : 'Cuerator logo', 'data-logo-preview': s.logoUrl ? 'custom' : 'cuerator' }),
        h('div', { class: 'stack-1' },
          h('span', { class: 'small' }, s.logoUrl ? 'Savs logo' : 'Cuerator logo (noklusējums)'),
          h('span', { class: 'ui-muted small' }, 'Redzams rīkā augšā un klienta lapā (pēc "Publicēt"). Kvadrātveida PNG/SVG, caurspīdīgs fons.')),
        h('span', { style: { flex: 1 } }),
        btn(u.busy === 'logo' ? 'Ielādē…' : 'Izvēlēties logo…', () => logoAct('settings:pickLogo'), { size: 'sm', iconName: 'image', disabled: !!u.busy }),
        s.logoUrl ? btn('Atjaunot Cuerator logo', () => logoAct('settings:resetLogo'), { size: 'sm', kind: 'ghost', disabled: !!u.busy }) : null)));
}

export function renderSettings() {
  if (!state.settings) { loadSettings().then(render); }
  return h('div', { class: 'container stack-6' },
    h('div', { class: 'row-gap' },
      h('h1', { class: 'heading', style: { margin: 0 } }, 'Iestatījumi'),
      h('span', { class: 'ui-muted small' }, 'Vieni visiem projektiem šajā datorā.'),
      h('span', { style: { flex: 1 } }),
      btn('Aizvērt', () => closeSettings(), { size: 'sm', kind: 'ghost', iconName: 'x' })),
    authorSection(),
    section('set-web', 'Klienta skats web', 'Serveris, kur rīks publicē klienta skatu (cilne "Klientam" katrā projektā). Parole glabājas macOS Keychain.',
      renderServerSettings()));
}
