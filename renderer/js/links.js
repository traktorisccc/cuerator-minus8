// 0.9.9 (ideja 22): saite uz konkrētu numuru klienta lapā — projekta saite + īsais nosaukums (…/#Saule).
// Klienta lapā adrese mainās līdzi skatam un pārlūka "Atpakaļ" strādā: Setlist — bez #, Storyboard — #/storyboard, numurs — #Saule.
// Rīkā — poga "Kopēt saiti": nokopē un pasaka, ja klients redzēs kaut ko vecāku.
import { ver, icon, h } from './dom.js';
import { state, navigate, notify, toast, isClient } from './app.js';

const SB = '#/storyboard';

/** Numurs pēc adreses (#Saule); lielie/mazie burti nav svarīgi. undefined — adresē numura nav; null — tāda numura nav. */
function cueFromHash(hash) {
  let t = hash.replace(/^#/, '');
  try { t = decodeURIComponent(t); } catch { /* bojāta adrese — ņem kā ir */ }
  if (!t || t.startsWith('/')) return undefined;
  const d = state.data;
  const order = d.setlists.find((s) => s.id === d.activeSetlist).order;
  return order.find((id) => d.cues[id] && (d.cues[id].shortName || '').toLowerCase() === t.toLowerCase()) || null;
}

function openHash() {
  const id = cueFromHash(window.location.hash);
  if (id) { navigate('cue', { cueId: id, fromUrl: true }); return; }
  navigate(window.location.hash === SB ? 'storyboard' : 'setlist', { fromUrl: true });
  if (id === null) { notify('Šī numura klienta skatā vairs nav. Te ir viss saraksts.'); syncUrl({ replace: true }); }
}

/** Klienta lapas ielādē: ja saite ir uz numuru vai Storyboard — atver to. Atgriež, vai skats jau uzzīmēts. */
export function startLinks() {
  window.addEventListener('popstate', openHash);
  if (!window.location.hash) return false;
  openHash();
  return true;
}

/** Adrese pēc pašreizējā skata. */
export function syncUrl({ replace = false } = {}) {
  const hash = state.view === 'cue' ? `#${encodeURIComponent(state.data.cues[state.cuePage].shortName)}` : state.view === 'storyboard' ? SB : '';
  if (hash === window.location.hash) return;
  window.history[replace ? 'replaceState' : 'pushState'](null, '', window.location.pathname + window.location.search + hash);
}

// ---------- rīkā: "Kopēt saiti" ----------
/** Kas klientam šajā saitē vēl neatbilst lokālajam: teksts vai null. */
export function linkWarning(id) {
  const p = state.data.publish || {};
  const seen = (p.versions || {})[id];
  if (!p.links) return 'klienta lapa publicēta ar vecāku Cuerator: saite atvērs Setlist, nevis šo numuru';
  if (!seen) return 'šī numura klienta lapā vēl nav';
  const s = state.scan && state.scan.cues[id];
  const old = ['build', 'stage'].map((r) => [r, s && s.active[r]]).filter(([r, f]) => f && seen[r] !== (f.version || 1))
    .map(([r, f]) => (seen[r] == null ? `${r} ${ver(f.version)} klients vēl neredz` : `klients redz ${r} ${ver(seen[r])}, tev ir ${ver(f.version)}`));
  return old.length ? old.join('; ') : null;
}

async function copyLink(id) {
  const p = state.data.publish || {};
  const publish = { action: 'Atvērt Klientam', onClick: () => navigate('klientam') };
  if (!p.url) { notify('Projekts klientam vēl nav publicēts, tāpēc saites vēl nav.', publish); return; }
  const url = `${p.url}#${encodeURIComponent(state.data.cues[id].shortName)}`;
  let text = `Saite uz "${state.data.cues[id].title}" nokopēta`;
  try { await navigator.clipboard.writeText(url); } catch { text = url; }
  const warn = linkWarning(id);
  if (warn) notify(`${text}. Bet ${warn}. Publicē atkārtoti.`, publish);
  else toast(text);
}

/** small — Setlist rindā (tikai ikona, tikai publicētam projektam). */
export function linkButton(id, { small = false } = {}) {
  if (isClient() || !state.root) return null;
  if (small && !(state.data.publish && state.data.publish.url)) return null;
  const title = `Kopēt klienta saiti uz numuru "${state.data.cues[id].title}"`;
  return h('button', { class: `ui-btn ${small ? 'ui-btn--icon ui-btn--sm ui-btn--ghost cue__link' : ''}`, type: 'button', title, 'aria-label': title, 'data-cue-link': id,
    onClick: (e) => { e.stopPropagation(); copyLink(id); } }, icon('link'), small ? null : 'Kopēt saiti');
}
