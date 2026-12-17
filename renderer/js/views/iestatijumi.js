// 0.9.5 (-8 lēmums 2026-12-17): Iestatījumi — vieni visiem projektiem, atver ar zobratu zīmola rindā.
//   Autors              — vārds (redzams komentāros), id (komentāru fails komentari/<id>.jsonl), savs logo (noklusējums — Cuerator)
//   Klienta skats web   — servera dati publicēšanai (agrāk cilnē "Klientam"), "Pārbaudīt serveri", "Projekti serverī"
//   Atjauninājumi (0.9.6, ideja 11) — versija, "Pārbaudīt", "Kas jauns", "Atjaunot" (GitHub Releases; instalē tikai ar pogu)
// Vēlāk te var nākt citi iestatījumi (papildu mapes).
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

// ---------- 0.9.6 (ideja 11): Atjauninājumi ----------
const mb = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(b >= 1e8 ? 0 : 1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
function updateSection() {
  const u = state.update;
  const ui = (state.ui.upd = state.ui.upd || { notes: false, err: null });
  if (!u) {
    return section('set-update', 'Atjauninājumi', null, h('p', { class: 'ui-muted small', style: { margin: 0 } }, 'Nav pieejami šajā vidē.'));
  }
  const last = u.last;
  const m = last && last.manifest;
  const act = async (channel, after) => {
    ui.err = null;
    try { const r = await call(channel); if (after) after(r); } catch (e) { ui.err = e.message; }
    try { state.update = await call('update:status'); } catch { /* paliek */ }
    render();
  };
  const busy = u.busy;
  const ver = h('div', { class: 'row-gap' },
    h('span', null, 'Versija ', h('strong', { 'data-upd-version': '' }, u.codeVersion)),
    u.fromUpdate ? h('span', { class: 'ui-muted small' }, `(atjauninājums; lietotne ${u.appVersion})`) : null,
    h('span', { style: { flex: 1 } }),
    btn(busy === 'check' ? 'Pārbauda…' : 'Pārbaudīt', () => { act('update:check'); }, { size: 'sm', iconName: 'refresh', disabled: !!busy, id: 'upd-check' }));
  const rows = [ver];
  if (u.notice && u.notice.text) {
    rows.push(h('div', { class: 'notice notice--warn', 'data-upd-notice': '' }, h('span', { style: { flex: 1 } }, u.notice.text, u.notice.detail ? h('span', { class: 'ui-muted small', style: { display: 'block' } }, u.notice.detail) : null),
      btn('Labi', () => act('update:dismissNotice'), { size: 'sm', kind: 'ghost' })));
  }
  const err = ui.err || u.error;
  if (err) rows.push(h('div', { class: 'notice', 'data-upd-error': '' }, badge('Kļūda', 'danger'), h('span', null, err)));
  if (u.installed && u.installed.kind === 'code') {
    rows.push(h('div', { class: 'notice notice--ok row-gap', 'data-upd-installed': '' },
      h('span', { style: { flex: 1 } }, `Uzlikta versija ${u.installed.version}. Restartē Cuerator, lai to ielādētu (projekta dati saglabāti).`),
      btn('Restartēt tagad', () => act('update:restart'), { size: 'sm', kind: 'primary', id: 'upd-restart' })));
  } else if (busy === 'install') {
    const p = u.progress || {};
    const pct = p.total ? Math.min(100, Math.round((p.got / p.total) * 100)) : null;
    rows.push(h('div', { class: 'stack-1' },
      h('span', { class: 'small' }, `Lejupielādē un pārbauda ${m ? m.version : ''}…${p.got ? ` ${mb(p.got)}${p.total ? ` / ${mb(p.total)}` : ''}` : ''}`),
      h('div', { class: 'upd-bar' }, h('span', { style: { width: `${pct == null ? 15 : pct}%` } }))));
  } else if (last && (last.status === 'code' || last.status === 'app')) {
    const app = last.status === 'app';
    const size = app ? m.app.size : m.code.size;
    rows.push(h('div', { class: 'stack-2', 'data-upd-available': last.status },
      h('div', { class: 'row-gap' },
        badge(`Pieejama ${m.version}`, 'accent'),
        m.date ? h('span', { class: 'ui-muted small' }, m.date) : null,
        h('span', { class: 'ui-muted small' }, app ? `visa lietotne${size ? ` · ${mb(size)}` : ''}` : `koda pakete${size ? ` · ${mb(size)}` : ''}`),
        h('span', { style: { flex: 1 } }),
        m.notes ? btn(ui.notes ? 'Paslēpt' : 'Kas jauns', () => { ui.notes = !ui.notes; render(); }, { size: 'sm', kind: 'ghost', id: 'upd-notes' }) : null,
        btn('Atjaunot', () => act('update:install', (r) => { if (r && r.installed && !r.app) toast(`Versija ${r.installed} uzlikta — restartē, lai ielādētu.`); }),
          { size: 'sm', kind: 'primary', id: 'upd-install', disabled: !!busy || !u.hasKey, title: u.hasKey ? null : 'Šajā lietotnē nav publiskās atslēgas — uzstādi jaunu .dmg' })),
      ui.notes && m.notes ? h('pre', { class: 'upd-notes', 'data-upd-notes': '' }, m.notes) : null,
      app ? h('span', { class: 'ui-muted small' }, 'Mainās lietotnes pamats (Electron vai ffmpeg). Cuerator aizvērsies, nomainīs lietotni Programmu mapē un atvērsies no jauna. macOS var pajautāt atļauju ("App Management") — atļauj.')
        : h('span', { class: 'ui-muted small' }, 'Lejupielādē tikai kodu (bez ffmpeg un Electron). Pārbauda -8 parakstu; ja jaunā versija neielādētos, rīks pats atgriezīsies pie šīs.'),
      !u.hasKey ? h('span', { class: 'ui-muted small' }, 'Šajā lietotnē nav publiskās atslēgas — atjauninājumus nevar pārbaudīt. Uzstādi jaunāko .dmg no GitHub.') : null));
  } else if (last && last.status === 'too-old') {
    rows.push(h('div', { class: 'notice notice--warn row-gap' },
      h('span', { style: { flex: 1 } }, `Pieejama ${m.version}, bet tai vajag jaunāku lietotni (vismaz ${m.minApp}). Lejupielādē .dmg no GitHub un ievelc Programmu mapē.`),
      btn('Atvērt GitHub', () => call('shell:external', last.release && last.release.url || u.releasesUrl), { size: 'sm' })));
  } else if (last && last.status === 'none') {
    rows.push(h('span', { class: 'ui-muted small', 'data-upd-uptodate': '' }, `${last.noRelease ? 'GitHub vēl nav nevienas relīzes.' : 'Jaunākā versija.'} Pārbaudīts ${new Date(last.checkedAt).toLocaleString('lv-LV')}.`));
  } else if (!busy) {
    rows.push(h('span', { class: 'ui-muted small' }, 'Rīks pārbauda pats, kad to atver (ja ir internets). Atjauno tikai, kad nospied "Atjaunot".'));
  }
  if (!u.packaged) rows.push(h('span', { class: 'ui-muted small' }, 'Izstrādes režīms (npm start): ielādētājs palaiž avota kodu; uzliktais atjauninājums darbosies uzstādītajā Cuerator.app.'));
  return section('set-update', 'Atjauninājumi', 'Jaunas versijas no GitHub (traktorisccc/cuerator-minus8). Projekta faili netiek aiztikti.', ...rows);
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
    updateSection(),
    section('set-web', 'Klienta skats web', 'Serveris, kur rīks publicē klienta skatu (cilne "Klientam" katrā projektā). Parole glabājas macOS Keychain.',
      renderServerSettings()));
}
