'use strict';
// Nodošana mediju servera operatoram (cilne "Videotiem").
// 0.5 (autora lēmums 2026-12-01): nododamos server failus rīks PĀRVIETO (tajā pašā diskā — tikai pārsaukšana)
// no RENDER/SERVERIEM uz RENDER/SERVERIEM/NODOTS/<Projekts>_nodots_<NN>_<GGGG-MM-DD>/ un tur nosauc numurēti
// (001_saule_v04.mov). SERVERIEM paliek tikai vēl nenodotie renderi. Jau nodotu failu (piem. pārnumurētu) nodod
// vēlreiz ar APFS klonu (bez vietas); ja disks klonēt nevar (exFAT) — pārvieto no vecās nodošanas mapes.
// Izņēmums no principa "rīks nepārvieto failus" — tikai gatavi server renderi, tikai pēc klikšķa "Nodot".
// Manifests nodosana.json uzrakstīts vienreiz; pēc tā rīks zina, kur katrs nodotais fails tagad atrodas.

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { execFile } = require('child_process');
const P = require('./project');
const names = require('./names');
const media = require('./media');
const S = require('./screens');

const DIR = 'NODOTS';
const OLD_DIR = '_nodots'; // 0.4 nodošanas (kopijas)
const GALA_PREFIX = 'GALA_';

const p2 = (n) => String(n).padStart(2, '0');
const today = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const serverRel = (data) => data.settings.folders.server;
const deliveriesDir = (root, data) => path.join(P.resolveCI(root, serverRel(data)), DIR);

/** Projekta nosaukums mapes nosaukumam (bez / : un liekām atstarpēm). */
function folderTitle(data) {
  return String(data.project.title || 'Projekts').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim() || 'Projekts';
}

async function readManifests(root, data, relDir, file) {
  const abs = P.resolveCI(root, relDir);
  let entries = [];
  try { entries = await fsp.readdir(abs, { withFileTypes: true }); } catch { return []; }
  const out = [];
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue;
    try {
      const m = JSON.parse(await fsp.readFile(path.join(abs, e.name, file), 'utf8'));
      out.push({ ...m, folder: e.name, rel: `${relDir}/${e.name}` });
    } catch { /* mape bez manifesta — nav rīka mape */ }
  }
  return out;
}

/**
 * Visas nodošanas (vecākā pirmā): SERVERIEM/NODOTS/…, vecās SERVERIEM/_nodots/… un mapes tieši SERVERIEM
 * (ja autors tās pārvietojis ar roku) — katra ar nodosana.json.
 */
async function listDeliveries(root, data) {
  const srv = serverRel(data);
  const lists = await Promise.all([
    readManifests(root, data, `${srv}/${DIR}`, 'nodosana.json'),
    readManifests(root, data, `${srv}/${OLD_DIR}`, 'nodosana.json'),
    readManifests(root, data, srv, 'nodosana.json'),
  ]);
  const seen = new Set();
  const out = [];
  for (const d of lists.flat()) {
    const key = `${d.id}|${d.createdAt}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(d);
  }
  return out.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || a.folder.localeCompare(b.folder));
}

/** Gala komplekti: SERVERIEM/GALA_…/gala.json (jaunākais pēdējais). */
async function listGala(root, data) {
  const all = await readManifests(root, data, serverRel(data), 'gala.json');
  return all.filter((g) => g.folder.startsWith(GALA_PREFIX)).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

/** 0.9.7: "vieta serverī" — numurs (viens / pirmais ekrāns) vai numurs + ekrāns. Vecajos manifestos ir tikai cue. */
const itemKey = (it) => it.key || it.cue;
const slotKey = (cueId, screen) => (screen && screen.index ? `${cueId}@${screen.id}` : cueId);
const cueOf = (key) => String(key).split('@')[0];
const keyTitle = (data, key, now) => {
  const c = data.cues[cueOf(key)];
  const n = now && now[key];
  return `${c ? c.title : (n && n.title) || key}${n && n.screenName ? ` · ${n.screenName}` : ''}`;
};
/** Rindas nodošanai: katrs numurs × katrs ekrāns, setlist secībā. */
function slots(data) {
  const multi = S.isMulti(data);
  return P.activeOrder(data).flatMap((id, i) => S.list(data).filter((s) => multi || !s.index).map((s) => ({ id, i, screen: s, key: slotKey(id, s) })));
}

/** "Serverī tagad": katram numuram (un ekrānam) pēdējais nodotais fails. */
function serverNow(deliveries) {
  const now = {};
  for (const d of deliveries) {
    for (const it of d.items || []) now[itemKey(it)] = { ...it, deliveredAt: d.createdAt, delivery: d.folder, deliveryRel: d.rel, method: d.method };
    for (const id of (d.changes && d.changes.removed) || []) delete now[id];
  }
  return now;
}

/** Visi avota faili, kas jebkad nodoti (sakopšana tos nepiedāvā). */
function deliveredSources(deliveries) {
  const set = new Set();
  for (const d of deliveries) for (const it of d.items || []) if (it.source) set.add(it.source);
  return [...set];
}

const MOVED_OPS = new Set(['move', 'clone', 'move-from']);

/**
 * Faili, ko rīks pārvietojis / klonējis nodošanas un gala mapēs — skenēšana tos rāda kā server versijas
 * (ar sākotnējo nosaukumu origRel). Viens ieraksts katram avotam: jaunākā vieta, kur fails vēl ir.
 */
async function deliveredFiles(root, data, deliveries, galas) {
  const deliv = deliveries || await listDeliveries(root, data);
  const gal = galas || await listGala(root, data);
  const bySource = new Map();
  const consider = (container, it, kind) => {
    if (!MOVED_OPS.has(it.op) || !it.source) return;
    const rel = `${container.rel}/${it.file}`;
    const abs = P.resolveCI(root, rel);
    let st;
    try { st = fs.statSync(abs); } catch { return; }
    if (!st.isFile()) return;
    const prevEntry = bySource.get(it.source);
    // nodošanas mapes priekšroka pār gala mapi; jaunāka nodošana pār vecāku
    if (prevEntry && prevEntry.kind === 'delivery' && kind === 'gala') return;
    bySource.set(it.source, {
      rel, abs, name: it.file, size: st.size, mtime: st.mtimeMs, kind, cue: it.cue, version: it.version, alpha: !!it.alpha,
      origRel: it.source, origName: path.basename(it.source), delivered: container.folder,
    });
  };
  for (const d of deliv) for (const it of d.items || []) consider(d, it, 'delivery');
  for (const g of gal) for (const it of g.items || []) consider(g, it, 'gala');
  return [...bySource.values()];
}

/** Vai šajā mapē (diskā) var veidot APFS klonus? Pārbauda ar mazu pagaidu failu (pēc tam to izdzēš). */
async function canClone(dirAbs) {
  await fsp.mkdir(dirAbs, { recursive: true });
  const a = path.join(dirAbs, `.cuerator_klona_tests_${process.pid}`);
  const b = `${a}_2`;
  try {
    await fsp.writeFile(a, 'x');
    await fsp.copyFile(a, b, fs.constants.COPYFILE_FICLONE_FORCE);
    return true;
  } catch { return false; } finally {
    await fsp.unlink(a).catch(() => {});
    await fsp.unlink(b).catch(() => {});
  }
}

/** Pārvieto (tajā pašā diskā — pārsaukšana). Nekad nepārraksta un nekopē garām. */
async function moveFile(from, to) {
  if (fs.existsSync(to)) throw new Error(`Jau eksistē: ${path.basename(to)}`);
  try { await fsp.rename(from, to); } catch (e) {
    if (e.code === 'EXDEV') throw new Error(`${path.basename(from)}: cits disks — pārvietot nevar (rīks starp diskiem nekopē).`);
    throw e;
  }
}

/** Klons (APFS); ja disks neprot — pārvieto. Atgriež izmantoto darbību. */
async function cloneOrMove(from, to) {
  try {
    await fsp.copyFile(from, to, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE_FORCE);
    return 'clone';
  } catch (e) {
    if (e.code === 'EEXIST') throw new Error(`Jau eksistē: ${path.basename(to)}`);
    await moveFile(from, to);
    return 'move-from';
  }
}

// Finder zaļā birka jaunākajai nodošanas mapei (tikai macOS metadati; pieņemts, nav pārbaudīts uz autora Mac).
// bplist ar vienu virkni "Green\n2" (2 = zaļā krāsa).
const GREEN_TAG_HEX = Buffer.concat([
  Buffer.from('bplist00'), Buffer.from([0xa1, 0x01, 0x57]), Buffer.from('Green\n2'), Buffer.from([0x08, 0x0a]),
  Buffer.from([0, 0, 0, 0, 0, 0, 1, 1]), Buffer.from([0, 0, 0, 0, 0, 0, 0, 2]), Buffer.from([0, 0, 0, 0, 0, 0, 0, 0]), Buffer.from([0, 0, 0, 0, 0, 0, 0, 0x12]),
]).toString('hex');
function xattr(args) {
  return new Promise((res) => { execFile('/usr/bin/xattr', args, { timeout: 5000 }, (err) => res(!err)); });
}
async function setLatestTag(newAbs, oldAbsList) {
  if (process.platform !== 'darwin') return false;
  for (const o of oldAbsList) await xattr(['-d', 'com.apple.metadata:_kMDItemUserTags', o]);
  return xattr(['-wx', 'com.apple.metadata:_kMDItemUserTags', GREEN_TAG_HEX, newAbs]);
}

/** Nodotā faila nosaukums: 001_saule_v04.mov / 001_saule_alpha_v04.mov (šablons — settings.delivery). */
function deliveryName(nr, cue, file, opts) {
  const o = { digits: 3, separator: '_', lowercase: true, transliterate: true, versionPrefix: 'v', ...(opts || {}) };
  let base = cue.shortName || names.toShortName(cue.title);
  if (o.transliterate) base = names.stripDiacritics(base);
  base = base.replace(/[^A-Za-z0-9]+/g, o.separator).replace(new RegExp(`^\\${o.separator}+|\\${o.separator}+$`, 'g'), '');
  if (o.lowercase) base = base.toLowerCase();
  const num = String(nr).padStart(o.digits, '0');
  const parts = [num, base];
  if (file.screenFile) parts.push(file.screenFile); // ekrāna nosaukums — kā operators to raksta (lielie burti paliek)
  if (file.alpha) parts.push('alpha');
  parts.push(`${o.versionPrefix}${String(file.version).padStart(2, '0')}`);
  return parts.join(o.separator) + path.extname(file.name).toLowerCase();
}

/**
 * Alfa pēc faila satura: HAP — codec tag; DXV — kadru tags faila sākumā.
 * DXV kadros tags ir apgrieztā baitu secībā (pārbaudīts 2026-12-01 autora failos: "5TXD" = DXT5 = ar alfu).
 * Meklē abas secības; HQ (YCG6 / YG10) — pieņemts pēc tās pašas loģikas, nav testēts.
 */
async function detectAlpha(abs, meta) {
  const tag = String((meta && meta.codecTag) || '').toLowerCase();
  if (/^hap/.test(tag)) return { alpha: ['hap5', 'hapm', 'hapa'].includes(tag), how: `HAP tag ${meta.codecTag}` };
  const codec = String((meta && meta.codec) || '').toLowerCase();
  if (codec === 'dxv' || tag === 'dxd3' || tag === 'dxdi') {
    try {
      const fh = await fsp.open(abs, 'r');
      try {
        const len = 16 << 20;
        const buf = Buffer.alloc(len);
        const { bytesRead } = await fh.read(buf, 0, len, 0);
        const s = buf.subarray(0, bytesRead).toString('latin1');
        const TAGS = [['DXT5', true], ['YG10', true], ['DXT1', false], ['YCG6', false]];
        const hit = TAGS.flatMap(([t, a]) => [t, t.split('').reverse().join('')].map((x) => ({ t, a, i: s.indexOf(x) })))
          .filter((x) => x.i >= 0).sort((x, y) => x.i - y.i)[0];
        if (hit) return { alpha: hit.a, how: `DXV ${hit.t}` };
      } finally { await fh.close(); }
    } catch { /* nevar nolasīt */ }
    return { alpha: null, how: 'DXV — tags nav atrasts' };
  }
  const pix = String((meta && meta.pixFmt) || '');
  if (pix) return { alpha: /yuva|rgba|argb|bgra|gbrap|ya/.test(pix), how: `pix_fmt ${pix}` };
  return { alpha: null, how: 'nav zināms' };
}

const fmtTCframes = (sec, fps) => {
  if (sec == null) return '';
  const f = Math.round(sec * fps);
  const fr = Math.round(fps);
  const p2 = (n) => String(n).padStart(2, '0');
  return `${p2(Math.floor(f / (fr * 3600)))}:${p2(Math.floor(f / (fr * 60)) % 60)}:${p2(Math.floor(f / fr) % 60)}:${p2(f % fr)}`;
};

/**
 * Nodošanas plāns visiem aktīvā setlist numuriem.
 * scanCues — skenēšanas rezultāta cues (ar meta). Atgriež rindas ar pārbaudēm un ieteikto izvēli.
 */
async function plan(root, data, scanCues, deliveries) {
  const order = P.activeOrder(data);
  const now = serverNow(deliveries);
  const fps = data.tech.fps || 25;
  const frame = 1 / fps;
  const multi = S.isMulti(data);
  const rows = [];
  for (const { id, i, screen, key } of slots(data)) {
    const want = S.serverSize(screen);
    const cue = data.cues[id];
    const s = scanCues[id] || { active: {}, roles: {} };
    const f = s.active[S.roleKey('server', screen)] || null;
    const nr = String((i + 1) * ((data.settings.delivery && data.settings.delivery.step) || 1)).padStart((data.settings.delivery && data.settings.delivery.digits) || 3, '0');
    const prev = now[key] || null;
    const row = { key, cue: id, screen: multi ? screen.id : null, screenName: multi ? screen.name : null, nr, title: cue.title, status: cue.status, file: null, name: null, prev, checks: [], tech: null, select: false, change: null };
    if (!f) {
      row.checks.push({ level: 'error', text: 'Nav server faila' });
      rows.push(row);
      continue;
    }
    let meta = f.meta;
    if (!meta || meta.error) { try { meta = await media.probe(f.abs); } catch { meta = null; } }
    const alpha = await detectAlpha(f.abs, meta);
    const source = f.origRel || f.rel;
    row.file = {
      rel: f.rel, source, name: f.origName || f.name, version: f.version, alpha: !!f.alpha, final: !!f.final, size: f.size,
      meta: meta || null, alphaDetected: alpha, delivered: f.delivered || null,
    };
    row.name = deliveryName(nr, cue, { ...f, name: f.origName || f.name, screenFile: multi ? screen.fileName : null }, data.settings.delivery);

    // Tehniskā rinda: katra vērtība ar gaidīto (ok: true / false / null — nav ar ko salīdzināt)
    const master = s.active['audio-master'];
    const aDur = master && master.meta && master.meta.duration;
    const m = meta || {};
    const codecWant = String(data.tech.masterCodec || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const codecHave = String(m.codec || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    row.tech = {
      codec: { v: m.codec ? `${m.codec.toUpperCase()}${m.codecTag && m.codecTag.toLowerCase() !== m.codec.toLowerCase() ? ` (${m.codecTag})` : ''}${m.profile ? ` ${m.profile}` : ''}` : null,
        ok: codecWant && codecHave ? codecWant.startsWith(codecHave.slice(0, 3)) : null, want: data.tech.masterCodec ? `projektā ${data.tech.masterCodec}` : null },
      size: { v: m.width ? `${m.width}×${m.height}` : null, ok: want.width && m.width ? m.width === want.width && m.height === want.height : null, want: want.width ? `mapping ${want.width}×${want.height}` : null },
      fps: { v: m.fps ? `${m.fps} fps` : null, ok: m.fps ? Math.abs(m.fps - fps) <= 0.01 : null, want: `projektā ${fps} fps` },
      alpha: { v: alpha.alpha === null ? 'alfa: ?' : alpha.alpha ? 'alfa: ir' : 'alfa: nav', how: alpha.how, ok: alpha.alpha === null ? false : alpha.alpha === !!f.alpha,
        want: f.alpha ? 'nosaukumā "alpha"' : 'nosaukumā nav "alpha"' },
      duration: { v: m.duration ? fmtTCframes(m.duration, fps) : null, ok: aDur && m.duration ? Math.abs(aDur - m.duration) <= frame * 1.5 : null, want: aDur ? `audio ${fmtTCframes(aDur, fps)}` : null },
      bytes: f.size || null,
      audio: meta ? (m.hasAudio ? 'ar audio' : 'bez audio') : null,
      pixFmt: m.pixFmt || null,
    };

    // pārbaudes (kopsavilkumam)
    if (!meta) row.checks.push({ level: 'warn', text: 'Metadatus nevar nolasīt (ffprobe)' });
    else {
      if (row.tech.size.ok === false) row.checks.push({ level: 'warn', text: `Izmērs ${row.tech.size.v}, ${row.tech.size.want}` });
      if (row.tech.fps.ok === false) row.checks.push({ level: 'warn', text: `${m.fps} fps, projektā ${fps}` });
      if (row.tech.duration.ok === false) row.checks.push({ level: 'warn', text: `Ilgums ${row.tech.duration.v}, audio master ${fmtTCframes(aDur, fps)}` });
      if (row.tech.codec.ok === false) row.checks.push({ level: 'info', kind: 'codec', text: `Kodeks ${m.codec}${m.codecTag ? ` (${m.codecTag})` : ''}, projektā ${data.tech.masterCodec}` });
    }
    if (alpha.alpha === null) row.checks.push({ level: 'warn', text: `Alfu nevar noteikt (${alpha.how})` });
    else if (alpha.alpha !== !!f.alpha) {
      row.checks.push({ level: 'warn', text: f.alpha ? `Nosaukumā "alpha", bet failā alfas nav (${alpha.how})` : `Failā ir alfa (${alpha.how}), nosaukumā "alpha" nav` });
    }
    if (cue.status !== 'green') row.checks.push({ level: 'info', text: 'Statuss nav "Gatavs"' });

    // izmaiņa pret serverī esošo
    if (!prev) row.change = 'jauns';
    else if (prev.source !== source) row.change = 'aizstāt';
    else if (prev.number !== nr) row.change = 'pārnumurēts';
    row.select = !!row.change && !row.checks.some((c) => c.level === 'error');
    rows.push(row);
  }
  // Ekrānu komplekts: kāds ekrāns atpaliek (un tas nav izvēlēts ar zvaigznīti)
  if (multi) for (const id of order) {
    const set = rows.filter((r) => r.cue === id && r.file);
    const top = Math.max(0, ...set.map((r) => r.file.version));
    for (const r of set) if (r.file.version < top && !r.file.final) r.checks.push({ level: 'warn', text: `Komplekts nesakrīt: ${r.screenName} ${names.verTag(r.file.version)}, citam ekrānam ${names.verTag(top)}` });
  }
  // Serverī ir, bet setlistā (vai ekrānu sarakstā) vairs nav
  const have = new Set(rows.map((r) => r.key));
  const removed = Object.keys(now).filter((k) => !have.has(k)).map((k) => ({ cue: cueOf(k), key: k, title: keyTitle(data, k, now), prev: now[k] }));
  const clone = await canClone(deliveriesDir(root, data)).catch(() => false);
  return { rows, removed, deliveries: deliveries.length, canClone: clone };
}

function changesText(data, items, renumbered, removed, now, note) {
  const L = [];
  const p = data.project;
  const ttl = (x) => `${x.title}${x.screenName ? ` · ${x.screenName}` : ''}`;
  L.push(`${p.title} — nodošana operatoram`);
  L.push(`Datums: ${new Date().toLocaleString('lv-LV')}`);
  if (note) L.push(`Piezīme: ${note}`);
  L.push('');
  const repl = items.filter((x) => x.change === 'aizstāt');
  const added = items.filter((x) => x.change === 'jauns');
  if (repl.length) {
    L.push('AIZSTĀT:');
    for (const x of repl) L.push(`  ${x.number} ${ttl(x)}: ${now[itemKey(x)] ? now[itemKey(x)].file : '?'}  →  ${x.file}`);
    L.push('');
  }
  if (added.length) {
    L.push('JAUNI:');
    for (const x of added) L.push(`  ${x.number} ${ttl(x)}: ${x.file}`);
    L.push('');
  }
  if (renumbered.length) {
    L.push('PĀRNUMURĒTI (secība mainījusies):');
    for (const r of renumbered) L.push(`  ${r.title}: ${r.from} → ${r.to}${r.file ? `  (${r.file})` : ''}`);
    L.push('');
  }
  if (removed.length) {
    L.push(removed.every((r) => data.cues[r.cue] && P.activeOrder(data).includes(r.cue)) ? 'EKRĀNA VAIRS NAV (serverī var atstāt vai noņemt):' : 'IZŅEMTI NO SETLIST (serverī var atstāt vai noņemt):');
    for (const r of removed) L.push(`  ${r.prev.number} ${r.title}: ${r.prev.file}`);
    L.push('');
  }
  const same = items.filter((x) => !x.change);
  if (same.length) {
    L.push('BEZ IZMAIŅĀM (iekļauti atkārtoti):');
    for (const x of same) L.push(`  ${x.number} ${ttl(x)}: ${x.file}`);
    L.push('');
  }
  L.push('Visi faili ar versiju nosaukumā. Pilns saraksts — cue_sheet.csv.');
  return L.join('\n') + '\n';
}

function cueSheetCsv(data, order, now, items) {
  const fps = data.tech.fps || 25;
  const byCue = new Map(items.map((x) => [itemKey(x), x]));
  const multi = S.isMulti(data);
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = [['Nr', 'Numurs', 'Izpildītājs', ...(multi ? ['Ekrāns'] : []), 'Fails', 'Versija', 'Ilgums', 'Izmērs', 'fps', 'Kodeks', 'Trigger', 'Servera cue', 'Piezīmes']];
  slots(data).forEach(({ id, i, screen, key }) => {
    const c = data.cues[id];
    const x = byCue.get(key) || (now[key] ? { ...now[key] } : null);
    const trig = (c.fields && c.fields.trigger) || data.settings.cueDefaults.trigger || '';
    rows.push([
      x ? x.number : String(i + 1).padStart(3, '0'), c.title, c.artist || '', ...(multi ? [screen.name] : []), x ? x.file : '— nav nodots —', x ? `${names.verTag(x.version)}` : '',
      x && x.duration ? fmtTCframes(x.duration, fps) : '', x && x.resolution ? x.resolution : '', x && x.fps ? x.fps : '', x && x.codec ? x.codec : '',
      trig, (c.fields && c.fields.serverCue) || '', (c.notes || '').replace(/\s+/g, ' ').slice(0, 200),
    ]);
  });
  return '﻿' + rows.map((r) => r.map(esc).join(';')).join('\r\n') + '\r\n';
}

/** Nākamās nodošanas mapes nosaukums: <Projekts>_nodots_<NN>_<GGGG-MM-DD> (NN — caurejošs, lai Finder kārto secīgi). */
function nextDeliveryFolder(data, deliveries, d = new Date()) {
  const maxIndex = deliveries.reduce((n, x) => Math.max(n, Number(x.index) || 0), 0);
  const index = Math.max(maxIndex, deliveries.length) + 1;
  return { index, folder: `${folderTitle(data)}_nodots_${p2(index)}_${today(d)}` };
}

/**
 * Izveido nodošanu. cueIds — izvēlētie numuri.
 * method 'folder' — failus pārvieto uz jaunu mapi SERVERIEM/NODOTS/…; 'manual' — tikai ieraksts (fails aizsūtīts garām rīkam).
 */
async function create(root, data, scanCues, cueIds, { method = 'folder', note = '' } = {}, onProgress) {
  const deliveries = await listDeliveries(root, data);
  const now = serverNow(deliveries);
  const pl = await plan(root, data, scanCues, deliveries);
  const chosen = pl.rows.filter((r) => cueIds.includes(r.key));
  const bad = chosen.filter((r) => !r.file);
  if (bad.length) throw new Error(`Nav server faila: ${bad.map((r) => r.title + (r.screenName ? ` · ${r.screenName}` : '')).join(', ')}`);
  if (!chosen.length) throw new Error('Nav izvēlēts neviens numurs.');
  // Pirms jebkādas darbības — vai visi avoti eksistē un mērķa nosaukumi neatkārtojas
  const seen = new Set();
  for (const r of chosen) {
    if (!fs.existsSync(P.resolveCI(root, r.file.rel))) throw new Error(`Fails pazudis: ${r.file.rel} — pārskenē.`);
    if (seen.has(r.name)) throw new Error(`Divi faili ar vienu nosaukumu: ${r.name}`);
    seen.add(r.name);
  }

  const dir = deliveriesDir(root, data);
  await fsp.mkdir(dir, { recursive: true });
  const d = new Date();
  const { index } = nextDeliveryFolder(data, deliveries, d);
  let { folder } = nextDeliveryFolder(data, deliveries, d);
  const base = folder;
  let k = 1;
  while (fs.existsSync(path.join(dir, folder))) folder = `${base}${String.fromCharCode(96 + k++)}`; // nekad nepārraksta
  const abs = path.join(dir, folder);
  await fsp.mkdir(abs);
  const rel = `${serverRel(data)}/${DIR}/${folder}`;

  const items = [];
  const done = [];
  let i = 0;
  try {
    for (const r of chosen) {
      i++;
      const m = r.file.meta || {};
      const item = {
        number: r.nr, cue: r.cue, ...(r.screen ? { key: r.key, screen: r.screen, screenName: r.screenName } : {}), title: r.title, file: r.name, source: r.file.source, version: r.file.version, alpha: r.file.alpha,
        duration: m.duration || null, resolution: m.width ? `${m.width}x${m.height}` : null, fps: m.fps || null,
        codec: m.codec ? `${m.codec}${m.codecTag ? ` (${m.codecTag})` : ''}` : null, sizeBytes: r.file.size || null,
        change: r.change, op: 'none',
      };
      if (method === 'folder') {
        const from = P.resolveCI(root, r.file.rel);
        const to = path.join(abs, r.name);
        if (r.file.delivered) {
          // jau nodots fails (citā nodošanas / gala mapē) — klons; ja disks neprot — pārvieto no turienes
          item.op = await cloneOrMove(from, to);
          item.from = r.file.rel;
        } else {
          await moveFile(from, to);
          item.op = 'move';
        }
        done.push({ item, from, to });
      }
      items.push(item);
      if (onProgress) onProgress(i, chosen.length, r.name);
    }
  } catch (err) {
    // Kļūda pusceļā: jau pārvietotos atliek atpakaļ, lai nekas nepaliek pa pusei
    for (const x of done.reverse()) {
      try { if (x.item.op === 'clone') await fsp.unlink(x.to); else await fsp.rename(x.to, x.from); } catch { /* paliek, kur ir — žurnālā */ }
    }
    await fsp.rmdir(abs).catch(() => {});
    await P.journal(root, 'delivery-failed', { folder: rel, error: err.message, rolledBack: done.map((x) => x.item.file) });
    throw err;
  }
  // Pārnumurētie serverī esošie, kurus šoreiz nenodod
  const order = P.activeOrder(data);
  const renumbered = [];
  for (const row of pl.rows) {
    const prev = now[row.key];
    if (!prev || cueIds.includes(row.key) || prev.number === row.nr) continue;
    renumbered.push({ cue: row.cue, title: row.title + (row.screenName ? ` · ${row.screenName}` : ''), from: prev.number, to: row.nr, file: prev.file });
  }
  for (const it of items) if (it.change === 'pārnumurēts' && now[itemKey(it)]) renumbered.push({ cue: it.cue, title: it.title + (it.screenName ? ` · ${it.screenName}` : ''), from: now[itemKey(it)].number, to: it.number, file: it.file });

  const manifest = {
    schemaVersion: 2,
    id: folder,
    createdAt: d.toISOString(),
    index,
    method,
    note,
    setlist: data.activeSetlist,
    naming: data.settings.delivery,
    project: data.project.title,
    items,
    changes: {
      previous: deliveries.length ? deliveries[deliveries.length - 1].folder : null,
      replaced: items.filter((x) => x.change === 'aizstāt').map((x) => x.cue),
      added: items.filter((x) => x.change === 'jauns').map((x) => x.cue),
      removed: [], // izņemtos no servera rīks neatzīmē — to dara operators
      renumbered: renumbered.map((r) => ({ cue: r.cue, from: r.from, to: r.to })),
    },
  };
  const txt = changesText(data, items, renumbered, pl.removed, now, note);
  await fsp.writeFile(path.join(abs, 'izmainas.txt'), txt, { flag: 'wx' });
  await fsp.writeFile(path.join(abs, 'cue_sheet.csv'), cueSheetCsv(data, order, { ...now, ...Object.fromEntries(items.map((x) => [itemKey(x), x])) }, items), { flag: 'wx' });
  await fsp.writeFile(path.join(abs, 'nodosana.json'), JSON.stringify(manifest, null, 2), { flag: 'wx' });
  const tagged = await setLatestTag(abs, deliveries.map((x) => P.resolveCI(root, x.rel))).catch(() => false);
  await P.journal(root, method === 'folder' ? 'delivery-create' : 'delivery-mark', { folder: rel, files: items.map((x) => `${x.op}: ${x.from || x.source} → ${x.file}`) });
  return { folder: rel, abs, items, changesText: txt, tagged };
}

/**
 * Atsaukt PĒDĒJO nodošanu: pārvietotos failus atliek atpakaļ ar sākotnējiem nosaukumiem.
 * Atgriež mapi, ko pēc tam pārvieto uz miskasti (tajā paliek tikai klonu kopijas un teksta faili).
 * Ja kāds sākotnējais nosaukums jau aizņemts vai fails pazudis — neko nedara un pasaka, kāpēc.
 */
async function undoPrepare(root, data) {
  const deliveries = await listDeliveries(root, data);
  const last = deliveries[deliveries.length - 1];
  if (!last) throw new Error('Nav nodošanu.');
  const dirAbs = P.resolveCI(root, last.rel);
  const steps = [];
  const problems = [];
  for (const it of last.items || []) {
    const at = path.join(dirAbs, it.file);
    if (it.op === 'move' || it.op === 'move-from') {
      const back = P.resolveCI(root, it.op === 'move' ? it.source : it.from);
      if (!fs.existsSync(at)) problems.push(`${it.file}: nodošanas mapē vairs nav`);
      else if (fs.existsSync(back)) problems.push(`${path.basename(back)}: šāds fails jau ir — nepārrakstīšu`);
      else steps.push({ from: at, to: back, file: it.file });
    }
  }
  return { last, dirAbs, steps, problems };
}

async function undoApply(root, data, prepared) {
  const { last, steps, problems } = prepared;
  if (problems.length) throw new Error(`Nevar atsaukt: ${problems.join('; ')}`);
  const done = [];
  for (const s of steps) {
    await fsp.mkdir(path.dirname(s.to), { recursive: true });
    await fsp.rename(s.from, s.to);
    done.push(`${s.file} → ${path.relative(root, s.to)}`);
  }
  await P.journal(root, 'delivery-undo', { folder: last.rel, moved: done });
  return { folder: last.rel, moved: done };
}

/** Kur fails tagad ir (pēc skenēšanas): numura server lomā fails ar šo avotu. */
function locate(scanCues, cueId, source) {
  const roles = (scanCues[cueId] && scanCues[cueId].roles) || {};
  const list = Object.keys(roles).filter((k) => S.baseRole(k) === 'server').flatMap((k) => roles[k]);
  return list.find((f) => (f.origRel || f.rel) === source) || null;
}

/**
 * Gala komplekts: katra numura pēdējā nodotā versija vienā mapē SERVERIEM/GALA_<Projekts>_<GGGG-MM-DD>/,
 * numurēta pēc pašreizējās secības. APFS — kloni (bez vietas, nodošanas mapes neskartas); citādi — pārvieto.
 */
async function createGala(root, data, scanCues, onProgress) {
  const deliveries = await listDeliveries(root, data);
  const now = serverNow(deliveries);
  const order = P.activeOrder(data);
  const missing = [];
  const todo = [];
  const multi = S.isMulti(data);
  slots(data).forEach(({ id, i, screen, key }) => {
    const n = now[key];
    const ttl = data.cues[id].title + (multi ? ` · ${screen.name}` : '');
    const nr = String((i + 1) * ((data.settings.delivery && data.settings.delivery.step) || 1)).padStart((data.settings.delivery && data.settings.delivery.digits) || 3, '0');
    if (!n) { missing.push(ttl); return; }
    const f = locate(scanCues, id, n.source);
    if (!f) { missing.push(`${ttl} (nodotais fails nav atrasts)`); return; }
    todo.push({ id, key, screen, nr, n, f, name: deliveryName(nr, data.cues[id], { name: n.source, version: n.version, alpha: n.alpha, screenFile: multi ? screen.fileName : null }, data.settings.delivery) });
  });
  if (!todo.length) throw new Error('Nav neviena nodota faila — gala komplektu veido no nodotajām versijām.');
  const srvAbs = P.resolveCI(root, serverRel(data));
  const d = new Date();
  const base = `${GALA_PREFIX}${folderTitle(data)}_${today(d)}`;
  let folder = base;
  let k = 2;
  while (fs.existsSync(path.join(srvAbs, folder))) folder = `${base}_${k++}`;
  const abs = path.join(srvAbs, folder);
  await fsp.mkdir(abs);
  const items = [];
  let i = 0;
  for (const t of todo) {
    i++;
    const from = t.f.abs;
    const to = path.join(abs, t.name);
    const op = await cloneOrMove(from, to); // klons; ja disks neprot (exFAT) — pārvieto
    items.push({ number: t.nr, cue: t.id, ...(multi ? { key: t.key, screen: t.screen.id, screenName: t.screen.name } : {}), title: data.cues[t.id].title, file: t.name, source: t.n.source, version: t.n.version, alpha: !!t.n.alpha,
      duration: t.n.duration || null, resolution: t.n.resolution || null, fps: t.n.fps || null, codec: t.n.codec || null, op, from: t.f.rel });
    if (onProgress) onProgress(i, todo.length, t.name);
  }
  const manifest = { schemaVersion: 1, type: 'gala', id: folder, createdAt: d.toISOString(), project: data.project.title, setlist: data.activeSetlist, items, missing };
  await fsp.writeFile(path.join(abs, 'cue_sheet.csv'), cueSheetCsv(data, order, Object.fromEntries(items.map((x) => [itemKey(x), x])), items), { flag: 'wx' });
  await fsp.writeFile(path.join(abs, 'gala.json'), JSON.stringify(manifest, null, 2), { flag: 'wx' });
  await P.journal(root, 'gala-create', { folder: `${serverRel(data)}/${folder}`, files: items.map((x) => `${x.op}: ${x.from} → ${x.file}`), missing });
  return { folder: `${serverRel(data)}/${folder}`, items, missing, moved: items.filter((x) => x.op !== 'clone').length };
}

/**
 * Pēc gala komplekta: nodotās versijas (nodošanas mapēs un vecās SERVERIEM kopijas), kas nav jaunākajā gala komplektā.
 * Atgriež ceļus miskastei (apstiprina autors). Gala komplekta faili un vēl nenodotie renderi netiek piedāvāti.
 */
async function galaCleanupCandidates(root, data) {
  const deliveries = await listDeliveries(root, data);
  const galas = await listGala(root, data);
  const g = galas[galas.length - 1];
  if (!g) return { gala: null, files: [] };
  const keep = new Set((g.items || []).map((x) => x.source));
  const files = [];
  const seen = new Set();
  for (const d of deliveries) {
    for (const it of d.items || []) {
      if (keep.has(it.source)) continue;
      const cands = [];
      if (MOVED_OPS.has(it.op)) cands.push(`${d.rel}/${it.file}`);
      else if (d.method === 'folder') cands.push(`${d.rel}/${it.file}`, it.source); // 0.4: kopija + oriģināls SERVERIEM
      for (const rel of cands) {
        if (seen.has(rel)) continue;
        seen.add(rel);
        try { const st = fs.statSync(P.resolveCI(root, rel)); if (st.isFile()) files.push({ rel, size: st.size, version: it.version, title: it.title }); } catch { /* vairs nav */ }
      }
    }
  }
  return { gala: g.folder, files };
}

/** "Serverī tagad" kā CSV operatoram salīdzināšanai (Cuerator/eksports/). */
async function exportServerNow(root, data) {
  const deliveries = await listDeliveries(root, data);
  const now = serverNow(deliveries);
  const order = P.activeOrder(data);
  const csv = cueSheetCsv(data, order, now, []);
  const dir = path.join(P.toolDir(root), 'eksports');
  await fsp.mkdir(dir, { recursive: true });
  const d = new Date().toISOString().slice(0, 10);
  let name = `serveri_tagad_${d}.csv`;
  let k = 2;
  while (fs.existsSync(path.join(dir, name))) name = `serveri_tagad_${d}_${k++}.csv`;
  await fsp.writeFile(path.join(dir, name), csv, { flag: 'wx' });
  return path.join(dir, name);
}

module.exports = {
  listDeliveries, listGala, serverNow, deliveredSources, deliveredFiles, deliveryName, detectAlpha, plan, create,
  undoPrepare, undoApply, createGala, galaCleanupCandidates, exportServerNow, canClone, nextDeliveryFolder, DIR, OLD_DIR,
};
