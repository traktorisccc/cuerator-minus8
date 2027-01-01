// Veselības pārbaude un ilgumu salīdzināšana — viss tiek izrēķināts no skenēšanas, nekas netiek glabāts.
import { fmtDur, fmtDate, h, badge, btn } from './dom.js';
import { roleKeys, roleLabel, screenList, serverSize, roleKey, isMulti, screenSet, setText } from './screens.js';

export const DUR_ORDER = ['audio-master', 'audio-minus', 'click', 'build', 'stage', 'server'];

/** Numura failu ilgumi + atšķirības pret vairākumu (> 1 kadrs). */
export function durationCheck(cueScan, fps = 25) {
  if (!cueScan) return { items: [], mismatch: false, ref: null };
  const items = [];
  for (const role of DUR_ORDER.flatMap(roleKeys)) {
    const f = cueScan.active[role];
    if (!f) continue;
    const d = f.meta && f.meta.duration;
    items.push({ role, label: roleLabel(role), file: f, dur: d || null });
  }
  const frames = (d) => Math.round(d * fps);
  const counts = new Map();
  for (const it of items) if (it.dur) counts.set(frames(it.dur), (counts.get(frames(it.dur)) || 0) + 1);
  let refFrames = null;
  let best = 0;
  for (const [k, n] of counts) if (n > best || (n === best && k > refFrames)) { best = n; refFrames = k; }
  const ref = refFrames != null ? refFrames / fps : null;
  let mismatch = false;
  for (const it of items) {
    if (!it.dur || ref == null) continue;
    const diff = it.dur - ref;
    it.diff = diff;
    it.bad = Math.abs(frames(it.dur) - refFrames) > 1;
    if (it.bad) mismatch = true;
  }
  return { items, mismatch, ref };
}

export function diffLabel(diff) {
  const s = Math.round(Math.abs(diff) * 10) / 10;
  const txt = s >= 1 ? `${Math.round(s)} s` : `${s} s`;
  return `${diff < 0 ? '−' : '+'}${txt}`;
}

export function mismatchText(check) {
  const bad = check.items.filter((i) => i.bad);
  const good = check.items.filter((i) => i.dur && !i.bad);
  if (!bad.length) return '';
  const names = (l) => l.map((i) => i.label.charAt(0).toLowerCase() + i.label.slice(1)).join(', ');
  return `${bad.map((i) => `${i.label} ${fmtDur(i.dur)}`).join(', ')} nesakrīt ar ${names(good) || 'pārējiem'} (${fmtDur(check.ref)}). Noskaidro, kurš ir pareizais, pirms nodod serverim.`;
}

/** 0.9.9: mapping mainīts pēc šiem renderiem (AE poga "↻ Mapping"). */
export const rerenderText = (r) => `Mapping mainīts ${fmtDate(r.at)}, bet ${r.keys.map((k) => roleLabel(k).toLowerCase()).join(', ')} ${r.keys.length === 1 ? 'renderis ir vecāks' : 'renderi ir vecāki'}. Renderē no jauna.`;

export function healthIssues(state) {
  const { data, scan } = state;
  const out = [];
  const go = (id) => () => import('./app.js').then((m) => m.navigate('cue', { cueId: id }));
  for (const w of state.warnings || []) out.push({ label: 'Projekta fails', text: w, tone: 'danger' });
  if (scan && scan.bins && !scan.bins.ffprobe) {
    out.push({ label: 'ffmpeg', text: 'ffprobe/ffmpeg nav atrasts — nav ilgumu un kadru. Palaid "npm install" lietotnes mapē vai "brew install ffmpeg".', tone: 'danger' });
  }
  const fps = data.tech.fps || data.project.fps || 25;
  for (const [id, c] of Object.entries(data.cues)) {
    const s = scan.cues[id];
    if (!s) continue;
    const check = durationCheck(s, fps);
    if (check.mismatch) out.push({ label: c.title, text: `Ilgumi nesakrīt. ${mismatchText(check)}`, action: { label: 'Atvērt numura skatu', run: go(id) } });
    if (s.rerender) out.push({ label: c.title, text: rerenderText(s.rerender), action: { label: 'Atvērt numura skatu', run: go(id) } });
    for (const rel of s.missingPinned) out.push({ label: c.title, text: `Trūkst faila: ${rel}. Varbūt tas pārsaukts vai pārvietots Finder.`, tone: 'danger', action: { label: 'Atvērt numura skatu', run: go(id) } });
    const multi = isMulti(data);
    for (const scr of screenList(data)) {
      const srv = (s.active[roleKey('server', scr)] || {}).meta;
      const who = multi ? `Server fails (${scr.name})` : 'Server fails';
      const want = serverSize(scr);
      if (srv && srv.width && want && want.width && (srv.width !== want.width || srv.height !== want.height)) {
        out.push({ label: c.title, text: `${who} ${srv.width}×${srv.height}, bet mapping ${want.width}×${want.height}.`, action: { label: 'Atvērt numura skatu', run: go(id) } });
      }
      const srvFps = srv && srv.fps;
      if (srvFps && fps && Math.abs(srvFps - fps) > 0.01) out.push({ label: c.title, text: `${who} ${srvFps} fps, projektā ${fps} fps.` });
      // preview ir samazināts (1920 px) — salīdzina proporcijas: citas proporcijas = renderēts cits ekrāns
      const b = multi && (s.active[roleKey('build', scr)] || {}).meta;
      if (b && b.width && b.height && scr.output.width && scr.output.height && Math.abs((b.width / b.height) / (scr.output.width / scr.output.height) - 1) > 0.02) {
        out.push({ label: c.title, text: `Build ${scr.name} ir ${b.width}×${b.height}, bet ekrāns ${scr.output.width}×${scr.output.height} — citas proporcijas.`, action: { label: 'Atvērt numura skatu', run: go(id) } });
      }
    }
    if (multi) for (const role of ['build', 'server']) {
      const txt = setText(screenSet(s, role));
      if (txt) out.push({ label: c.title, text: `${role === 'build' ? 'Build' : 'Server'} ekrānu komplekts nesakrīt: ${txt}.`, action: { label: 'Atvērt numura skatu', run: go(id) } });
    }
  }
  if (scan.unattached.length) out.push({ label: 'Nepiesaistīti', text: `${scan.unattached.length} renderu nav piesaistīti numuram (nosaukumā nav īsā nosaukuma).`, action: { label: 'Parādīt', run: () => { document.getElementById('nepiesaistiti')?.scrollIntoView({ behavior: 'smooth' }); } } });
  if (scan.missingFolders && scan.missingFolders.length) {
    out.push({ label: 'Mapes', text: `Trūkst standarta mapju: ${scan.missingFolders.join(', ')}. Rīks tās var izveidot (esošās netiek aiztiktas).`,
      action: { label: 'Izveidot trūkstošās mapes', run: () => createMissingFolders(state) } });
  }
  if (scan.foldersWithoutCue.length) out.push({ label: 'Mapes', text: `${scan.foldersWithoutCue.length} mapes MATERIALI nav piesaistītas numuram: ${scan.foldersWithoutCue.map((r) => r.split('/').pop()).join(', ')}.` });
  return out;
}

/** Izveido trūkstošās standarta mapes (+ AE skriptus, ja to nav). Esošās mapes un faili netiek aiztikti. */
export async function createMissingFolders(state) {
  const m = await import('./app.js');
  try {
    await m.flushSave();
    const c = await m.call('project:ensureStructure', state.root, state.data);
    m.toast(c.length ? `Izveidots: ${c.join(', ')}` : 'Visas mapes jau ir');
    m.rescan();
  } catch (e) { m.toast(e.message, 'danger'); }
}

/** Skaidri redzams paziņojums Setlist un Projekta datu augšā, ja trūkst standarta mapju. */
export function missingFoldersNotice(state) {
  const miss = state.scan && state.scan.missingFolders;
  if (!state.root || !miss || !miss.length) return null;
  // Ja trūkst vecākmapes, apakšmapes nerāda atsevišķi (SKATUVE, nevis SKATUVE/3D, SKATUVE/bildes…)
  const top = miss.filter((r) => !miss.some((o) => o !== r && r.startsWith(o + '/')));
  return h('div', { class: 'notice', role: 'status' },
    badge('Mapes', 'warning'),
    h('span', { style: { flex: '1 1 320px' } }, `Projektā trūkst standarta mapju: ${top.join(', ')}. Rīks tās var izveidot — esošās mapes un faili netiek aiztikti.`),
    btn('Izveidot trūkstošās mapes', () => createMissingFolders(state), { kind: 'primary', iconName: 'folder' }));
}
