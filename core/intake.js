'use strict';
// Materiālu ievilkšana: rīks piedāvā mapi (un audio — lomu), autors apstiprina, rīks NOKOPĒ ar oriģinālo nosaukumu.
// 0.9.7 (-8 lēmums): audio vairs nepārsauc — loma un versija glabājas project.json (cues.<id>.pinnedFiles).
// Oriģināli paliek neaiztikti. Esošus failus nekad nepārraksta.

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const names = require('./names');
const P = require('./project');

const MAX_DROP = 1000;

/** Ievilktie ceļi (faili vai mapes) → plakans failu saraksts. */
async function expand(paths) {
  const out = [];
  const visit = async (abs, base) => {
    if (out.length >= MAX_DROP) return;
    let st;
    try { st = await fsp.stat(abs); } catch { return; }
    const name = path.basename(abs);
    if (name.startsWith('.')) return;
    if (st.isDirectory()) {
      for (const e of await fsp.readdir(abs)) await visit(path.join(abs, e), base);
    } else if (st.isFile()) {
      out.push({ src: abs, name, size: st.size, kind: names.fileKind(name), fromFolder: base });
    }
  };
  for (const p of paths) {
    let st;
    try { st = await fsp.stat(p); } catch { continue; }
    await visit(p, st.isDirectory() ? path.basename(p) : null);
  }
  return out;
}

/** Visas iespējamās mērķa mapes izvēlnei. */
function destinations(data) {
  const F = data.settings.folders;
  const nums = P.cueNumbers(data);
  const list = [
    { rel: `${F.stageDir}/bildes`, label: 'Skatuve · bildes' },
    { rel: `${F.stageDir}/mapping`, label: 'Skatuve · mapping' },
    { rel: `${F.stageDir}/3D`, label: 'Skatuve · 3D' },
    { rel: `${F.stageDir}/rasejumi`, label: 'Skatuve · rasējumi' },
    { rel: F.stageDir, label: 'Skatuve (tehniskie)' },
    { rel: F.references, label: 'References' },
  ];
  for (const s of P.CUE_SUBFOLDERS) list.push({ rel: `${F.shared}/${s}`, label: `Kopējie · ${s}` });
  for (const id of P.activeOrder(data)) {
    const c = data.cues[id];
    for (const s of [...P.CUE_SUBFOLDERS, P.IDEAS_SUBFOLDER]) {
      list.push({ rel: `${c.folder}/${s}`, label: `${nums[id]}. ${c.title} · ${s}`, cueId: id, sub: s });
    }
  }
  list.push({ rel: F.ae, label: 'Projekti · AE' });
  return list;
}

function cueFromName(name, data) {
  const cues = Object.entries(data.cues).map(([id, c]) => ({ id, shortName: c.shortName }));
  const byShort = names.matchCue(path.basename(name, path.extname(name)), cues);
  if (byShort) return byShort;
  const key = '_' + names.normKey(name) + '_';
  let best = null;
  for (const [id, c] of Object.entries(data.cues)) {
    const t = names.normKey(c.title);
    if (t.length > 2 && key.includes('_' + t + '_') && (!best || t.length > best.len)) best = { id, len: t.length };
  }
  return best ? best.id : null;
}

/**
 * Priekšlikums katram failam: mērķa mape, jauns nosaukums (tikai audio), cik droši.
 * how: 'type' | 'name' | 'ask'
 */
function propose(files, data) {
  const F = data.settings.folders;
  return files.map((f) => {
    const lower = f.name.toLowerCase();
    const cueId = cueFromName(f.name, data) || cueFromName(f.fromFolder || '', data);
    const cue = cueId ? data.cues[cueId] : null;
    let dest = null;
    let how = 'type';
    let audioRole = null;

    if (f.kind === 'audio') {
      audioRole = names.audioSubrole(f.name) || 'master';
      if (cue) { dest = `${cue.folder}/audio`; how = names.audioSubrole(f.name) ? 'name' : 'ask'; }
      else { dest = `${F.shared}/audio`; how = 'ask'; }
    } else if (f.kind === 'image') {
      if (/pixel|mapping|pixmap|_map\b|map[_\- .]|uv[_\- .]/i.test(lower)) { dest = `${F.stageDir}/mapping`; how = 'name'; }
      else if (cue) { dest = `${cue.folder}/bildes`; how = 'name'; }
      else dest = `${F.stageDir}/bildes`;
    } else if (f.kind === 'model') {
      dest = `${F.stageDir}/3D`;
    } else if (f.kind === 'doc') {
      if (/\.(dwg|dxf)$/.test(lower)) dest = `${F.stageDir}/rasejumi`;
      else if (/rider|raider|spec|tehn|led|plan|rasej|drawing/i.test(lower)) { dest = F.stageDir; how = 'name'; }
      else { dest = F.references; how = 'ask'; }
    } else if (f.kind === 'video') {
      dest = cue ? `${cue.folder}/prerender` : `${F.shared}/prerender`;
      how = 'ask';
    } else if (f.kind === 'ae') {
      dest = F.ae;
    } else {
      dest = F.references;
      how = 'ask';
    }
    return { ...f, cueId, dest, how, audioRole, skip: false };
  });
}

function nextFreeName(dir, fileName) {
  const ext = path.extname(fileName);
  const stem = path.basename(fileName, ext);
  let candidate = fileName;
  let i = 2;
  while (fs.existsSync(path.join(dir, candidate))) candidate = `${stem} (${i++})${ext}`;
  return candidate;
}

/**
 * Jauna audio versija numurā: "v2" nosaukumā, ja tā ir lielāka par esošajām; citādi nākamā (lai tikko atsūtītais ir aktīvais).
 * Līdz 0.9.6 pārsauktie (Saule_audio_master_v1.wav) skaitās tāpat.
 */
function nextAudioVersion(data, cueId, dirAbs, dirRel, role, fileName) {
  const pins = new Map(Object.entries((data.cues[cueId] || {}).pinnedFiles || {}).map(([k, v]) => [k.normalize('NFC'), v]));
  const key = names.audioRoleKey(role);
  let max = 0;
  let list = [];
  try { list = fs.readdirSync(dirAbs); } catch { /* mapes vēl nav */ }
  for (const n of list) {
    if (names.fileKind(n) !== 'audio') continue;
    const pin = pins.get(`${dirRel}/${n}`.normalize('NFC'));
    if (names.audioRoleKey(pin && pin.role ? pin.role : names.audioSubrole(n)) !== key) continue;
    max = Math.max(max, (pin && pin.version) || names.audioVersion(path.basename(n, path.extname(n))).version);
  }
  const own = names.audioVersion(path.basename(fileName, path.extname(fileName)));
  return own.explicit && own.version > max ? own.version : max + 1;
}

/** Vai abi faili ir vienādi (izmērs + saturs). Lieliem failiem — sākums, vidus, beigas (pieņemts pietiekami). */
async function sameFile(a, b, size) {
  const CHUNK = 1 << 20;
  const read = async (file, pos, len) => {
    const fh = await fsp.open(file, 'r');
    try {
      const buf = Buffer.alloc(len);
      await fh.read(buf, 0, len, pos);
      return buf;
    } finally { await fh.close(); }
  };
  const spots = size <= 64 * CHUNK ? [[0, size]] : [[0, CHUNK], [Math.floor(size / 2), CHUNK], [size - CHUNK, CHUNK]];
  for (const [pos, len] of spots) {
    if (!len) continue;
    if (!(await read(a, pos, len)).equals(await read(b, pos, len))) return false;
  }
  return true;
}

/** Fails, kas mērķa mapē jau ir ar tādu pašu saturu (jebkādā nosaukumā) — lai neveidotu " (2)" kopijas. */
async function findDuplicate(src, dirAbs) {
  let st;
  try { st = await fsp.stat(src); } catch { return null; }
  let entries;
  try { entries = await fsp.readdir(dirAbs, { withFileTypes: true }); } catch { return null; }
  for (const e of entries) {
    if (!e.isFile() || e.name.startsWith('.')) continue;
    const abs = path.join(dirAbs, e.name);
    try {
      const st2 = await fsp.stat(abs);
      if (st2.size === st.size && path.resolve(abs) !== path.resolve(src) && (await sameFile(src, abs, st.size))) return e.name;
    } catch { /* nākamais */ }
  }
  return null;
}

/** Nokopē apstiprinātos failus. items — propose() rezultāts ar autora labojumiem. Jau esošus (tāds pats saturs) izlaiž. */
async function copyItems(root, data, items, onProgress) {
  const done = [];
  const skipped = [];
  const errors = [];
  let i = 0;
  for (const it of items) {
    i++;
    if (it.skip || !it.dest) continue;
    try {
      const dirAbs = P.resolveCI(root, it.dest);
      await fsp.mkdir(dirAbs, { recursive: true });
      const dup = await findDuplicate(it.src, dirAbs);
      if (dup) {
        skipped.push({ name: it.name, existing: `${it.dest}/${dup}` });
        if (onProgress) onProgress(i, items.length);
        continue;
      }
      let targetName = it.name;
      const destCue = Object.entries(data.cues).find(([, c]) => c.folder && it.dest.toLowerCase().startsWith((c.folder + '/').toLowerCase()));
      let pin = null;
      if (it.kind === 'audio' && destCue && /\/audio$/i.test(it.dest)) {
        const role = it.audioRole || 'master';
        pin = { cue: destCue[0], role: names.audioRoleKey(role), version: nextAudioVersion(data, destCue[0], dirAbs, it.dest, role, it.name) };
      }
      targetName = nextFreeName(dirAbs, targetName);
      const target = path.join(dirAbs, targetName);
      await fsp.copyFile(it.src, target, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE);
      const rel = path.relative(root, target).split(path.sep).join('/');
      if (pin) {
        pin.rel = rel;
        const c = data.cues[pin.cue];
        (c.pinnedFiles = c.pinnedFiles || {})[rel] = { role: pin.role, version: pin.version };
      }
      done.push({ from: it.src, to: rel, originalName: it.name, ...(pin ? { pin } : {}) });
      await P.journal(root, 'copy-in', { from: it.src, to: rel, originalName: it.name, ...(pin ? { role: pin.role, version: pin.version } : {}) });
    } catch (err) {
      errors.push({ name: it.name, message: err.message });
    }
    if (onProgress) onProgress(i, items.length);
  }
  return { done, skipped, errors };
}

/**
 * Faili, ievilkti tieši uz numura (rindas / satura): bildes → references/, audio → audio/ ar
 * oriģinālo nosaukumu, video → prerender/. Pārējo neņem (to dara Projekta cilnē).
 */
async function dropOnCue(root, data, cueId, paths, opts = {}) {
  const cue = data.cues[cueId];
  if (!cue) throw new Error('Numurs nav atrasts.');
  const files = await expand(paths);
  const items = [];
  const refused = [];
  for (const f of files) {
    let sub = null;
    if (f.kind === 'image') sub = P.IDEAS_SUBFOLDER;
    else if (f.kind === 'audio') sub = 'audio';
    else if (f.kind === 'video') sub = opts.target === 'references' ? P.IDEAS_SUBFOLDER : 'prerender'; // 0.9.4 (9): uz references galerijas video → references/
    if (!sub) { refused.push(f.name); continue; }
    items.push({ ...f, dest: `${cue.folder}/${sub}`, audioRole: f.kind === 'audio' ? names.audioSubrole(f.name) || 'master' : null });
  }
  const res = await copyItems(root, data, items);
  return { ...res, refused };
}

/** Ekrānuzņēmums no starpliktuves → numura idejās (PNG). */
async function saveIdeaImage(root, data, cueId, pngBuffer) {
  const cue = data.cues[cueId];
  if (!cue) throw new Error('Numurs nav atrasts.');
  const dirAbs = P.resolveCI(root, `${cue.folder}/${P.IDEAS_SUBFOLDER}`);
  await fsp.mkdir(dirAbs, { recursive: true });
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
  const name = nextFreeName(dirAbs, `ref_${stamp}.png`);
  await fsp.writeFile(path.join(dirAbs, name), pngBuffer, { flag: 'wx' });
  const rel = path.relative(root, path.join(dirAbs, name)).split(path.sep).join('/');
  await P.journal(root, 'idea-paste', { to: rel });
  return rel;
}

module.exports = { expand, propose, destinations, copyItems, nextAudioVersion, findDuplicate, dropOnCue, saveIdeaImage };
