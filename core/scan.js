'use strict';
// Diska nolasīšana: kuri faili pieder kuram numuram, kādā lomā, kura versija ir aktīvā.
// Nekas no šī netiek glabāts project.json — vienmēr var pārbūvēt ar "Pārskenēt".

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const names = require('./names');
const S = require('./screens');
const { orderRefs } = require('./refs');
const { resolveCI, toolDir, missingStructure, IDEAS_SUBFOLDER, aeScriptVersion, bundledAeVersions } = require('./project');

const IGNORE = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini', 'Adobe After Effects Auto-Save']);
const MAX_FILES = 20000;

/** skip — mapes (relatīvi, mazajiem burtiem), kurās neieiet (0.9: RENDER/WEB — klienta web kopijas). */
async function walk(root, relDir, { depth = 8, onlyFiles = true, skip = null } = {}, out = [], budget = { n: 0 }) {
  const absDir = resolveCI(root, relDir);
  let entries;
  try { entries = await fsp.readdir(absDir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (budget.n > MAX_FILES) break;
    if (e.name.startsWith('.') || IGNORE.has(e.name) || e.name.endsWith(' Logs')) continue;
    const rel = relDir ? `${relDir}/${e.name}` : e.name;
    const abs = path.join(absDir, e.name);
    if (e.isDirectory()) {
      if (skip && skip.has(rel.toLowerCase())) continue;
      if (!onlyFiles) out.push({ rel, abs, name: e.name, dir: true });
      if (depth > 0) await walk(root, rel, { depth: depth - 1, onlyFiles, skip }, out, budget);
    } else if (e.isFile()) {
      let st;
      try { st = await fsp.stat(abs); } catch { continue; }
      budget.n++;
      out.push({ rel, abs, name: e.name, size: st.size, mtime: st.mtimeMs, kind: names.fileKind(e.name) });
    }
  }
  return out;
}

/** Mapes, kuras skenēšana ignorē: klienta web kopijas (settings.folders.web). */
function webSkip(data) {
  const F = (data && data.settings && data.settings.folders) || {};
  return new Set([String(F.web || 'RENDER/WEB').replace(/\/+$/, '').toLowerCase()]);
}

async function listDirs(root, relDir) {
  try {
    const entries = await fsp.readdir(resolveCI(root, relDir), { withFileTypes: true });
    return entries.filter((e) => e.isDirectory() && !e.name.startsWith('.') && !IGNORE.has(e.name)).map((e) => e.name);
  } catch {
    return [];
  }
}

/** render_log.txt (no AE renderēšanas skripta): faila nosaukums → kompozīcija. */
async function readRenderLog(root) {
  const map = {};
  try {
    const text = await fsp.readFile(path.join(toolDir(root), 'render_log.txt'), 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*(\S+)\s*←\s*(\S+)\s*$/);
      if (m) map[m[1].toLowerCase()] = m[2];
    }
  } catch { /* nav žurnāla */ }
  return map;
}

/** Varianta piedēklis no kompozīcijas nosaukuma: 010_Saule_build_alt → "alt". */
function variantOf(comp, role) {
  if (!comp) return null;
  const toks = comp.split(/[_\- ]+/);
  const i = toks.findIndex((t) => t.toLowerCase() === role);
  if (i < 0) return null;
  const rest = toks.slice(i + 1).filter((t) => t.toLowerCase() !== 'alpha');
  return rest.length ? rest.join('_') : null;
}

/** Tas pats projektam ar ekrāniem: "Saule_build_MAIN_V2" → "v2" (MAIN ir ekrāns, nevis variants). */
function variantIn(comp, cues, screens) {
  if (!comp) return null;
  const p = S.splitName(comp, cues, screens);
  return p ? p.variant : null;
}

/** Jaunākā augšā. Faili no vecās RENDER/TESTI mapes — aiz īstajām versijām (to numerācija ir cita). */
function sortVersions(list) {
  return list.sort((a, b) => (!!a.fromTests - !!b.fromTests) || (a.fromTests ? b.mtime - a.mtime : (b.version - a.version) || (b.mtime - a.mtime)));
}

/**
 * Galvenā skenēšana.
 * data — normalizēts project.json saturs.
 */
async function scan(root, data) {
  const F = data.settings.folders;
  const cueList = Object.entries(data.cues).map(([id, c]) => ({ id, ...c }));
  const renderLog = await readRenderLog(root);

  const result = {
    scannedAt: Date.now(),
    cues: {},
    unattached: [],
    foldersWithoutCue: [],
    shared: { files: 0, byFolder: {} },
    references: 0,
    stage: { images: [], mapping: [], models: [], docs: [], other: [] },
    hidden: [], // projekta līmenī "noņemti no rīka" (skatuve u.c.)
    ae: [],
    aeScripts: [],
    missingFolders: missingStructure(root, data),
    counts: { files: 0 },
  };

  for (const c of cueList) {
    result.cues[c.id] = { roles: {}, active: {}, tests: [], ideas: [], hiddenFiles: [], removedScreenFiles: [], materials: {}, materialFiles: 0, lyrics: null, missingPinned: [], newer: {} };
  }

  // macOS diski vienu un to pašu "ā" glabā divos veidos (NFC / NFD) — piesaistes salīdzina vienā formā
  const nfc = (s) => String(s).normalize('NFC');
  const screens = S.known(data);
  const displays = S.list(data);
  const multi = S.isMulti(data);
  const pinned = new Map();
  const ignored = new Map(); // rel → cueId (vai null — projekta līmenī)
  for (const c of cueList) {
    for (const [rel, p] of Object.entries(c.pinnedFiles || {})) pinned.set(nfc(rel), { cueId: c.id, orig: rel, ...p });
    for (const rel of c.ignoredFiles || []) ignored.set(rel, c.id);
  }
  for (const rel of data.settings.ignoredFiles || []) if (!ignored.has(rel)) ignored.set(rel, null);
  const hide = (f) => {
    if (!ignored.has(f.rel)) return false;
    const cid = ignored.get(f.rel);
    if (cid && result.cues[cid]) result.cues[cid].hiddenFiles.push(f);
    else result.hidden.push(f);
    return true;
  };

  // Ekrāns failam: nosaukumā nav → pirmais. screenName — tikai, ja ekrānu ir vairāki (saskarnei).
  const setScreen = (f, hit) => {
    const s = (f.role !== 'stage' && hit && displays.find((x) => x.id === hit.id)) || displays[0];
    f.screen = s.id;
    f.screenNamed = !!hit;
    if (multi && f.role !== 'stage') f.screenName = s.name;
  };
  const add = (cueId, role, f) => {
    const s = result.cues[cueId];
    if (!s) return;
    (s.roles[role] = s.roles[role] || []).push(f);
  };

  // 1. Renderi pēc mapes lomas. TESTI (vecos projektos) — tā pati versiju secība, loma pēc nosaukuma.
  // 0.9: RENDER/WEB (klienta web kopijas, piem. saule_build_v3.mp4) nekad neskaita kā renderus
  const skip = webSkip(data);
  const roleDirs = [['build', F.build], ['stage', F.stage], ['server', F.server], ['tests', F.tests]];
  for (const [dirRole, dir] of roleDirs) {
    if (skip.has(String(dir).toLowerCase())) continue;
    const files = await walk(root, dir, { depth: dirRole === 'server' ? 0 : 2, skip });
    for (const f of files) {
      result.counts.files++;
      if (f.kind !== 'video' || hide(f)) continue;
      const info = S.parseRender(f.name, cueList, screens);
      const role = dirRole === 'tests' ? (['build', 'stage', 'server'].includes(info.nameRole) ? info.nameRole : 'build') : dirRole;
      const pin = pinned.get(nfc(f.rel));
      // Noņemta ekrāna fails — nav cita ekrāna versija; rāda tikai kā "noņemts ekrāns"
      if (info.screen && info.screen.removed && info.cueId && !pin) { result.cues[info.cueId].removedScreenFiles.push(f); continue; }
      const file = {
        ...f, role, version: info.version, versionExplicit: info.versionExplicit, alpha: info.alpha,
        nr: info.nr, nameRole: info.nameRole, comp: renderLog[info.stem.toLowerCase()] || null,
        fromTests: dirRole === 'tests',
      };
      file.variant = screens.length ? variantIn(file.comp, cueList, screens) : variantOf(file.comp, info.nameRole || role);
      setScreen(file, info.screen);
      if (pin) {
        file.pinned = true;
        file.role = S.baseRole(pin.role || role);
        if (pin.version) file.version = pin.version;
        add(pin.cueId, S.roleKey(file.role, displays.find((s) => s.id === file.screen)), file);
      } else if (info.cueId) {
        add(info.cueId, S.roleKey(role, displays.find((s) => s.id === file.screen)), file);
      } else if (dirRole !== 'tests') {
        result.unattached.push(file);
      }
    }
  }

  // 1b. Nodotie server faili (0.5: rīks tos pārvietojis uz SERVERIEM/NODOTS/… vai GALA_…) — tā pati versiju secība.
  // Ja oriģināls vēl ir SERVERIEM (0.4 kopijas) — rāda oriģinālu, nevis kopiju.
  try {
    const have = new Set(Object.values(result.cues).flatMap((c) => Object.keys(c.roles).filter((k) => S.baseRole(k) === 'server').flatMap((k) => c.roles[k].map((f) => f.rel))));
    for (const d of await require('./delivery').deliveredFiles(root, data)) {
      if (!result.cues[d.cue] || have.has(d.origRel) || ignored.has(d.rel)) continue;
      const nm = S.parseRender(d.origName, cueList, screens);
      if (nm.screen && nm.screen.removed) continue;
      const file = {
        rel: d.rel, abs: d.abs, name: d.name, size: d.size, mtime: d.mtime, kind: 'video', role: 'server',
        version: d.version || nm.version, versionExplicit: true, alpha: d.alpha, nr: null, nameRole: 'server',
        comp: renderLog[path.basename(d.origName, path.extname(d.origName)).toLowerCase()] || null,
        origRel: d.origRel, origName: d.origName, delivered: d.delivered, deliveredKind: d.kind,
      };
      setScreen(file, nm.screen);
      add(d.cue, S.roleKey('server', displays.find((s) => s.id === file.screen)), file);
    }
  } catch { /* bojāts manifests netraucē skenēšanai */ }

  // 2. Numuru mapes MATERIALI/<numurs>/
  const cueByFolder = new Map();
  for (const c of cueList) if (c.folder) cueByFolder.set(c.folder.toLowerCase(), c.id);
  const matDirs = await listDirs(root, F.materials);
  for (const d of matDirs) {
    if (d.startsWith('_')) continue;
    const rel = `${F.materials}/${d}`;
    const cueId = cueByFolder.get(rel.toLowerCase());
    if (!cueId) { result.foldersWithoutCue.push(rel); continue; }
    const files = await walk(root, rel, { depth: 6 });
    const s = result.cues[cueId];
    for (const f of files) {
      result.counts.files++;
      if (hide(f)) continue;
      const sub = f.rel.slice(rel.length + 1).split('/')[0];
      const inSub = f.rel.slice(rel.length + 1).includes('/') ? sub : '(mapē)';
      s.materials[inSub] = (s.materials[inSub] || 0) + 1;
      s.materialFiles++;
      if (inSub.toLowerCase() === 'audio' && f.kind === 'audio') {
        // 0.9.7: audio paliek ar oriģinālo nosaukumu; loma un versija — no project.json (pinnedFiles), citādi no nosaukuma
        const pin = pinned.get(nfc(f.rel));
        const v = names.audioVersion(path.basename(f.name, path.extname(f.name)));
        const role = names.audioRoleKey(pin && pin.role ? pin.role : names.audioSubrole(f.name));
        add(cueId, role, { ...f, role, version: pin && pin.version ? pin.version : v.version, versionExplicit: v.explicit, pinned: !!pin });
      }
      if (inSub.toLowerCase() === 'teksts' && /\.txt$/i.test(f.name)) s.lyrics = f.rel;
      // 0.9.4 (9): references/ — bildes UN video (video references nekad nav versijas/renderi un netiek nodoti)
      if (inSub.toLowerCase() === IDEAS_SUBFOLDER && (f.kind === 'image' || f.kind === 'video')) s.ideas.push(f);
    }
  }
  // Ar roku piesaistīti faili ārpus parastajām vietām
  for (const [key, p] of pinned) {
    const rel = p.orig;
    const already = Object.values(result.cues[p.cueId] ? result.cues[p.cueId].roles : {}).some((l) => l.some((f) => nfc(f.rel) === key));
    if (already || !result.cues[p.cueId]) continue;
    const abs = resolveCI(root, rel);
    try {
      const st = await fsp.stat(abs);
      add(p.cueId, p.role, { rel, abs, name: path.basename(rel), size: st.size, mtime: st.mtimeMs, kind: names.fileKind(rel), role: p.role, version: p.version || 1, versionExplicit: !!p.version, pinned: true });
    } catch {
      // audio lomu rīks ieraksta pats — ja failu Finder izdzēš, tas vienkārši vairs nav (kā līdz 0.9.6)
      if (!/^(audio|click|master|minus|ref)/.test(p.role || '')) result.cues[p.cueId].missingPinned.push(rel);
    }
  }

  // 3. Aktīvās versijas: gala (zvaigznīte) vai jaunākā
  for (const c of cueList) {
    const s = result.cues[c.id];
    for (const role of Object.keys(s.roles)) {
      const list = sortVersions(s.roles[role]);
      const finalRel = c.final && c.final[role];
      const fin = finalRel ? list.find((f) => f.rel === finalRel || f.origRel === finalRel) : null;
      for (const f of list) f.final = !!fin && f === fin;
      s.active[role] = fin || list[0] || null;
      if (finalRel && !fin) s.missingPinned.push(finalRel);
      if (fin && list[0] !== fin && !list[0].fromTests && !fin.fromTests && list[0].version > fin.version) s.newer[role] = list[0];
    }
    s.ideas = orderRefs(s.ideas, c.refOrder); // 0.9.4: sakārtotā secība (refOrder), jaunie beigās
  }

  // 4. Kopējie materiāli, references, skatuve, AE
  const shared = await walk(root, F.shared, { depth: 6 });
  result.shared.files = shared.length;
  for (const f of shared) {
    const sub = f.rel.slice(F.shared.length + 1).split('/')[0];
    result.shared.byFolder[sub] = (result.shared.byFolder[sub] || 0) + 1;
  }
  result.references = (await walk(root, F.references, { depth: 6 })).length;

  const stageFiles = await walk(root, F.stageDir, { depth: 3 });
  for (const f of stageFiles) {
    if (hide(f)) continue;
    const sub = f.rel.slice(F.stageDir.length + 1).split('/');
    const folder = sub.length > 1 ? sub[0].toLowerCase() : '';
    if (folder === 'mapping' && f.kind === 'image') result.stage.mapping.push(f);
    else if (f.kind === 'image') result.stage.images.push(f);
    else if (f.kind === 'model' || folder === '3d') result.stage.models.push(f);
    else if (f.kind === 'doc') result.stage.docs.push(f);
    else result.stage.other.push(f);
  }
  const aeFiles = await walk(root, F.ae, { depth: 0 });
  result.ae = aeFiles.filter((f) => /\.aep$/i.test(f.name)).sort((a, b) => b.mtime - a.mtime);
  // AE skripti pamācībai "Kas tālāk": 1_… mapping, 2_… šova projekts, 3_… renderēšana, 4_… komentāri → marķieri, 5_… numuri no mapping, 6_… materiāli
  const bundled = bundledAeVersions();
  result.aeScripts = aeFiles.filter((f) => /^[1-6][_\- ].*\.jsx(bin)?$/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name)).map((f) => {
    const step = Number(f.name[0]);
    const version = /\.jsx$/i.test(f.name) ? aeScriptVersion(f.abs) : null;
    const b = bundled[step];
    return { step, name: f.name, rel: f.rel, version, bundledVersion: b ? b.version : null, outdated: !!(b && version != null && b.version > version) };
  });

  // 2. skripts (v3) ieraksta, kuriem numuriem AE ir kompozīcijas — statusam "Nav AE" (0.6.1)
  result.aeComps = null;
  try {
    const j = JSON.parse(fs.readFileSync(path.join(toolDir(root), 'ae-comps.json'), 'utf8'));
    if (j && Array.isArray(j.cues)) result.aeComps = { cues: j.cues.map(String), aep: j.aep || null, at: j.at || null };
  } catch { /* nav faila — 2. skripts vēl nav palaists */ }

  // 0.9.9: 5. skripts ("↻ Mapping") ieraksta, kad numura kompozīcijas mainītas pēc mapping. Renderi, kas vecāki par to, jārenderē
  // no jauna; atzīme pazūd pati, kad lomai parādās jaunāks fails (vai -8 nospiež "Nav vajadzīgs" → cues.<id>.rerenderOk).
  try {
    const j = JSON.parse(fs.readFileSync(path.join(toolDir(root), 'ae-mapping.json'), 'utf8'));
    for (const c of cueList) {
      const t = j && j.cues && j.cues[c.id];
      if (!t) continue;
      const s = result.cues[c.id];
      const keys = Object.keys(s.roles).filter((k) => {
        const at = Number(t[S.baseRole(k)]) || 0;
        return at > (Number(c.rerenderOk) || 0) && s.roles[k].length && Math.max(...s.roles[k].map((f) => f.mtime)) < at;
      });
      if (keys.length) s.rerender = { at: Math.max(...keys.map((k) => Number(t[S.baseRole(k)]))), keys };
    }
  } catch { /* nav faila — mapping pēc numuru izveides nav mainīts */ }

  return result;
}

module.exports = { scan, walk, listDirs, readRenderLog, variantOf, webSkip };
