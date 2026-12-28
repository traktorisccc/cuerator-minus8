// 0.9.7: ekrāni saskarnē. Dati un likumi — sk. core/screens.js. Pirmā ekrāna lomas ir "build" / "server" (kā vienam ekrānam),
// pārējo — "build@<id>" / "server@<id>"; stage — viena. Tāpēc viss, kas rāda "build", vairāku ekrānu projektā rāda pirmo ekrānu.
import { state } from './app.js';
import { ver } from './dom.js';

const ROLE_LABEL = {
  'audio-master': 'Audio master', 'audio-minus': 'Minus', click: 'Click', 'audio-ref': 'Ref', audio: 'Audio',
  build: 'Build', stage: 'Stage', server: 'Server',
};
const size = (o) => ({ width: (o && o.width) || null, height: (o && o.height) || null });

export const isMulti = (data = state.data) => !!(data && data.tech && (data.tech.displays || []).length > 1);

/** Ekrāni: [{ id, index, name, fileName, compact, output, serverOutput }]. Viens ekrāns → viens ieraksts. */
export function screenList(data = state.data) {
  const t = data.tech;
  const raw = t.displays || [];
  const one = (s, i, o, compact, so) => ({ id: s.id || 'e1', index: i, name: s.name || '', fileName: s.fileName || '', compact, output: size(o), serverOutput: size(so) });
  return [one(raw[0] || {}, 0, t.output, data.settings.serverMapping === 'compact', t.serverOutput),
    ...raw.slice(1).map((s, i) => one(s, i + 1, s.output, s.serverMapping === 'compact', s.serverOutput))];
}
export const serverSize = (s) => (s.compact ? s.serverOutput : s.output);
export const baseRole = (key) => String(key).split('@')[0];
export const roleKey = (role, s) => (!s || !s.index || role === 'stage' ? role : `${role}@${s.id}`);
/** Lomas atslēgas visiem ekrāniem ("build" → ["build", "build@e2"]). */
export const roleKeys = (role) => (['build', 'server'].includes(role) ? screenList().map((s) => roleKey(role, s)) : [role]);

/** "Build", vairākiem ekrāniem — "Build MAIN". */
export function roleLabel(key) {
  const base = baseRole(key);
  const label = ROLE_LABEL[base] || base;
  if (!isMulti() || !['build', 'server'].includes(base)) return label;
  const id = String(key).split('@')[1];
  const s = screenList().find((x) => (id ? x.id === id : !x.index));
  return s ? `${label} ${s.name}` : label;
}
/** Faila bāze bez versijas: Saule_build · Saule_MAIN · Saule_build_LEFT. */
export function fileBase(shortName, role, s) {
  if (!isMulti() || role === 'stage' || !s) return `${shortName}_${role}`;
  return s.compact ? `${shortName}_${role}_${s.fileName}` : `${shortName}_${s.fileName}`;
}

/**
 * Ekrānu komplekts numuram: [{ role, screen, file }] + kas atpaliek vai trūkst. Atpalicis ar zvaigznīti nav kļūda (apzināta izvēle).
 */
export function screenSet(cueScan, role) {
  const list = screenList().map((s) => ({ screen: s, key: roleKey(role, s), file: cueScan.active[roleKey(role, s)] || null }));
  const top = Math.max(0, ...list.map((x) => (x.file ? x.file.version || 1 : 0)));
  const some = list.some((x) => x.file);
  return { list, top, behind: list.filter((x) => x.file && !x.file.final && (x.file.version || 1) < top), missing: some ? list.filter((x) => !x.file) : [] };
}
export function setText(set) {
  const parts = [];
  if (set.behind.length) parts.push(`${set.behind.map((x) => `${x.screen.name} ir ${ver(x.file.version)}`).join(', ')}, jaunākā ir ${ver(set.top)}`);
  if (set.missing.length) parts.push(`nav faila: ${set.missing.map((x) => x.screen.name).join(', ')}`);
  return parts.join('; ');
}
