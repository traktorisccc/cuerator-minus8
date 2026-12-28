'use strict';
// Darbības ar projektu: izveide no esošas mapes, setlist pievienošana, .ics eksports.

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const names = require('./names');
const P = require('./project');
const { walk, listDirs } = require('./scan');
const media = require('./media');

/** "2026-05_Koncerts_Riga" → { date: "2026-05", title: "Koncerts Riga" } */
function titleFromFolder(folderName) {
  const m = folderName.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?[_\- ]+(.+)$/);
  if (m) return { date: m[3] ? `${m[1]}-${m[2]}-${m[3]}` : '', month: `${m[1]}-${m[2]}`, title: m[4].replace(/_/g, ' ').trim() };
  return { date: '', month: '', title: folderName.replace(/_/g, ' ').trim() };
}

/**
 * Projekta fails esošai mapei, kurai vēl nav project.json.
 * Numurus atrod pēc MATERIALI apakšmapēm un renderu nosaukumiem (010_Saule_build_v3).
 * Tehniskos datus — pēc SKATUVE/mapping attēliem un renderiem.
 */
async function bootstrap(root) {
  const base = titleFromFolder(path.basename(root));
  const data = P.defaults({ title: base.title });
  if (base.date) data.project.event.date = base.date;
  const F = data.settings.folders;
  const taken = new Set();
  const found = [];

  for (const d of await listDirs(root, F.materials)) {
    if (d.startsWith('_')) continue;
    const shortName = names.uniqueShortName(names.toShortName(d), taken);
    taken.add(names.normKey(shortName));
    found.push({ title: d, shortName, folder: `${F.materials}/${d}`, nr: null });
  }

  // Renderu nosaukumi: nr + īsais nosaukums
  const renders = [];
  const skip = require('./scan').webSkip(data);
  for (const dir of [F.build, F.stage, F.server, F.tests]) renders.push(...(await walk(root, dir, { depth: 1, skip })));
  let fps = null;
  for (const f of renders) {
    if (f.kind !== 'video') continue;
    const stem = path.basename(f.name, path.extname(f.name));
    const m = stem.match(/^(\d{1,4})[_\- ]+(.+?)[_\- ]+(build|stage|server)(?:[_\- ]|$)/i);
    if (!m) continue;
    const key = names.normKey(m[2]);
    let cue = found.find((c) => names.normKey(c.shortName) === key || names.normKey(c.title) === key);
    if (!cue) {
      cue = { title: m[2].replace(/_/g, ' '), shortName: m[2], folder: '', nr: null };
      taken.add(key);
      found.push(cue);
    }
    if (!cue.nr) cue.nr = m[1];
  }

  found.sort((a, b) => (parseInt(a.nr || '9999', 10) - parseInt(b.nr || '9999', 10)) || a.title.localeCompare(b.title, 'lv'));
  for (const c of found) {
    const id = P.newId('c');
    data.cues[id] = P.newCue({ title: c.title, shortName: c.shortName, folder: c.folder || `${F.materials}/${names.safeFolderName(c.title)}` });
    data.setlists[0].order.push(id);
  }

  // Izšķirtspēja no mapping attēliem
  const mapping = (await walk(root, `${F.stageDir}/mapping`, { depth: 0 })).filter((f) => f.kind === 'image');
  const pick = (re) => mapping.find((f) => re.test(f.name));
  const buildImg = pick(/mapping_build/i) || pick(/pixel|map/i);
  const serverImg = pick(/mapping_server/i);
  if (buildImg) {
    const s = media.imageSize(buildImg.abs);
    if (s) data.tech.output = { width: s.width, height: s.height, source: buildImg.rel };
  }
  if (serverImg) {
    const s = media.imageSize(serverImg.abs);
    if (s) data.tech.serverOutput = { width: s.width, height: s.height, source: serverImg.rel };
    if (s && buildImg && data.tech.output.width && (s.width !== data.tech.output.width || s.height !== data.tech.output.height)) {
      data.settings.serverMapping = 'compact';
    }
  }

  // fps no pirmā video
  const firstVideo = renders.find((f) => f.kind === 'video');
  if (firstVideo) {
    try {
      const meta = await media.probe(firstVideo.abs);
      if (meta && meta.fps) fps = Math.round(meta.fps * 100) / 100;
    } catch { /* bez ffprobe */ }
  }
  if (fps) { data.project.fps = fps; data.tech.fps = fps; }
  return data;
}

function projectFolderName(data) {
  const p = data.project;
  const month = (p.event.date || '').slice(0, 7) || new Date().toISOString().slice(0, 7);
  return `${month}_${names.toShortName(p.title || 'Projekts')}`;
}

/**
 * Mapju struktūra no melnraksta (Projekta cilnē jau ievadīti dati un setlist).
 * Izveido <vecākmape>/<GGGG-MM>_<Nosaukums>/ ar standarta mapēm un mapi katram numuram.
 * Vecā forma createProject(dir, {title, date, type}) joprojām strādā (testi).
 */
async function createProject(parentDir, draft, { inPlace = false } = {}) {
  let data;
  if (draft && draft.project) data = P.normalize(draft);
  else {
    data = P.defaults({ title: draft.title, type: draft.type });
    data.project.event.date = draft.date || '';
  }
  const folderName = inPlace ? path.basename(parentDir) : projectFolderName(data);
  const root = inPlace ? parentDir : path.join(parentDir, folderName);
  if (P.hasProject(root)) {
    throw new Error(`Mape ${folderName} jau ir projekts. Atver to sākuma ekrānā.`);
  }
  if (!inPlace && (fs.existsSync(path.join(root, 'PROJEKTI')) || fs.existsSync(path.join(root, 'projekti')))) {
    throw new Error(`Mape ${folderName} jau ir projekts. Atver to sākuma ekrānā.`);
  }
  await fsp.mkdir(root, { recursive: true });
  const created = await P.ensureStructure(root, data);
  for (const id of P.activeOrder(data)) created.push(...(await P.ensureCueFolder(root, data, data.cues[id])));
  // Melnrakstā ievilktie materiāli (Projekta dati → 4.) — nokopē tagad, vienā reizē ar mapēm
  let intakeResult = null;
  const pending = Array.isArray(data.pendingIntake) ? data.pendingIntake : [];
  delete data.pendingIntake;
  await P.save(root, data);
  await P.journal(root, 'project-create', { folder: folderName, createdFolders: created });
  if (pending.length) {
    intakeResult = await require('./intake').copyItems(root, data, pending);
    await P.save(root, data); // audio lomas un versijas (pinnedFiles)
  }
  return { root, data, created, intakeResult };
}

/**
 * Setlist rindas → numuri. Esošos numurus atjauno (secība, tips, ilgums), jaunos izveido ar mapēm.
 * mode 'merge' (noklusējums, 2026-12-01): secība = iekļautās rindas tabulas secībā; esošie numuri,
 *   kas tabulā nav pieminēti, PALIEK setlistā (beigās). Izņem tikai tos, kurus autors atķeksēja.
 * mode 'append': jaunie numuri setlista beigās. mode 'replace': tikai iekļautās rindas.
 * Numuri nekad netiek dzēsti — izņemtie paliek "ārpus setlist".
 * root=null — melnraksts (vēl nav mapes): maina tikai datus.
 */
async function applySetlist(root, data, rows, { mode = 'merge' } = {}) {
  const F = data.settings.folders;
  const order = [];
  const createdFolders = [];
  const taken = new Set(Object.values(data.cues).map((c) => names.normKey(c.shortName)));
  let added = 0;
  let updated = 0;

  for (const r of rows) {
    if (!r.include) continue;
    let id = r.cueId && data.cues[r.cueId] ? r.cueId : null;
    if (id) {
      const c = data.cues[id];
      if (!r.keepExisting) {
        c.type = r.type || c.type;
        if (r.duration != null) c.duration = r.duration;
        if (r.artist && !c.artist) c.artist = r.artist;
        updated++;
      }
    } else {
      const title = String(r.title || '').trim() || 'Numurs';
      let shortName = names.toShortName(r.shortName || title);
      if (taken.has(names.normKey(shortName))) shortName = names.uniqueShortName(shortName, taken);
      taken.add(names.normKey(shortName));
      id = P.newId('c');
      data.cues[id] = P.newCue({
        title, shortName, artist: r.artist || '', type: r.type || 'dziesma', duration: r.duration ?? null,
        folder: `${F.materials}/${names.safeFolderName(title)}`, notes: r.note || '',
      });
      added++;
    }
    if (!order.includes(id)) order.push(id);
  }

  const sl = data.setlists.find((s) => s.id === data.activeSetlist) || data.setlists[0];
  const mentioned = new Set(rows.map((r) => r.cueId).filter(Boolean));
  let removed = 0;
  if (mode === 'append') sl.order = [...sl.order.filter((x) => !order.includes(x)), ...order];
  else if (mode === 'replace') { removed = sl.order.filter((x) => !order.includes(x)).length; sl.order = order; }
  else {
    const untouched = sl.order.filter((x) => !mentioned.has(x) && !order.includes(x));
    removed = sl.order.filter((x) => mentioned.has(x) && !order.includes(x)).length;
    sl.order = [...order, ...untouched];
  }

  if (root) {
    for (const id of order) createdFolders.push(...(await P.ensureCueFolder(root, data, data.cues[id])));
    await P.save(root, data);
    await P.journal(root, 'setlist-apply', { mode, added, updated, removed, count: sl.order.length, createdFolders });
  }
  return { data, added, updated, removed, createdFolders };
}

// ---------- .ics ----------
function icsEscape(s) {
  return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}
function icsDate(d) { return d.replace(/-/g, ''); }
function icsDateTime(d, t) { return `${icsDate(d)}T${(t || '00:00').replace(':', '')}00`; }
function addDays(d, n) {
  const x = new Date(d + 'T12:00:00Z');
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}

/** Kalendāra fails: koncerts/pirmizrāde + mēģinājumi. Laiki — vietējie ("floating"). */
function buildIcs(data) {
  const p = data.project;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//-8//Cuerator//LV', 'CALSCALE:GREGORIAN'];
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  let n = 0;
  const ev = (summary, d1, t1, d2, t2, note) => {
    n++;
    lines.push('BEGIN:VEVENT', `UID:${p.id}-${n}@cuerator`, `DTSTAMP:${stamp}`);
    if (t1) {
      lines.push(`DTSTART:${icsDateTime(d1, t1)}`);
      lines.push(`DTEND:${icsDateTime(d2 || d1, t2 || t1)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${icsDate(d1)}`, `DTEND;VALUE=DATE:${icsDate(addDays(d2 || d1, 1))}`);
    }
    lines.push(`SUMMARY:${icsEscape(summary)}`);
    if (p.venue) lines.push(`LOCATION:${icsEscape(p.venue)}`);
    if (note) lines.push(`DESCRIPTION:${icsEscape(note)}`);
    lines.push('END:VEVENT');
  };
  const mainLabel = p.type === 'koncerts' ? 'Koncerts' : 'Pirmizrāde';
  if (/^\d{4}-\d{2}-\d{2}$/.test(p.event.date || '')) {
    const end = p.event.time ? addHours(p.event.time, 2) : '';
    ev(`${mainLabel}: ${p.title}`, p.event.date, p.event.time, p.event.date, end, '');
  }
  for (const r of p.rehearsals || []) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.from || '')) continue;
    const last = r.to && r.to > r.from ? r.to : r.from;
    const summary = `${r.note || 'Mēģinājums'}: ${p.title}`;
    if (!r.timeFrom) {
      ev(summary, r.from, '', last, '', r.note); // visas dienas notikums visam periodam
    } else {
      // Periods ar laikiem → katrai dienai savs notikums (kalendārā redzams pareizi)
      for (let d = r.from; d <= last; d = addDays(d, 1)) ev(summary, d, r.timeFrom, d, r.timeTo, r.note);
    }
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

function addHours(t, h) {
  const [a, b] = t.split(':').map(Number);
  return `${String(Math.min(23, a + h)).padStart(2, '0')}:${String(b).padStart(2, '0')}`;
}

function foldLine(line) {
  const out = [];
  let s = line;
  while (Buffer.byteLength(s, 'utf8') > 74) {
    let cut = 74;
    while (Buffer.byteLength(s.slice(0, cut), 'utf8') > 74) cut--;
    out.push(s.slice(0, cut));
    s = ' ' + s.slice(cut);
  }
  out.push(s);
  return out.join('\r\n');
}

module.exports = { titleFromFolder, bootstrap, createProject, projectFolderName, applySetlist, buildIcs };
