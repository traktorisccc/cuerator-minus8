'use strict';
// project.json: ielāde, saglabāšana ar rezerves kopijām, žurnāls, mapju struktūra.
// Rīks raksta TIKAI savā mapē PROJEKTI/Cuerator/ un izveido trūkstošās projekta mapes.

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const SCHEMA_VERSION = 1;
const TOOL_DIR = 'Cuerator';

const DEFAULT_FOLDERS = {
  materials: 'MATERIALI',
  shared: 'MATERIALI/_kopejie',
  references: 'MATERIALI/_references',
  projects: 'PROJEKTI',
  ae: 'PROJEKTI/AE',
  build: 'RENDER/BUILD',
  stage: 'RENDER/STAGE',
  server: 'RENDER/SERVERIEM',
  tests: 'RENDER/TESTI', // vairs neveido (2026-12-01); vecos projektos esošo mapi nolasa kā parastas versijas
  web: 'RENDER/WEB', // 0.9: klienta web kopijas (rīka paši faili, izmetami); skenēšana un vērošana to ignorē
  stageDir: 'SKATUVE',
};

const CUE_SUBFOLDERS = ['audio', 'bildes', 'prerender', 'stock'];
const IDEAS_SUBFOLDER = 'references'; // references (bildes un video) numuram
/** 0.9.4 (8): katram numuram uzreiz arī references/. Tikai numuru mapēm — NE _kopejie (tur CUE_SUBFOLDERS). */
const CUE_FOLDERS = [...CUE_SUBFOLDERS, IDEAS_SUBFOLDER];
const STAGE_SUBFOLDERS = ['3D', 'bildes', 'mapping', 'rasejumi'];

const LYRICS_SEARCH = [
  { name: 'Genius', url: 'https://genius.com/search?q={query}' },
  { name: 'dziesmas24.lv', url: 'https://www.google.com/search?q=site:dziesmas24.lv+{query}' },
  { name: 'vips.lv', url: 'https://www.google.com/search?q=site:vips.lv+{query}' },
  { name: 'akordi.lv', url: 'https://www.google.com/search?q=site:akordi.lv+{query}' },
  { name: 'Google', url: 'https://www.google.com/search?q={query}+vārdi' },
];

function newId(prefix) {
  return prefix + '_' + crypto.randomBytes(3).toString('hex');
}

function nowIso() {
  return new Date().toISOString();
}

function defaults({ title = 'Jauns projekts', type = 'koncerts' } = {}) {
  return {
    schemaVersion: SCHEMA_VERSION,
    project: {
      id: newId('p'),
      title,
      type,
      venue: '',
      client: '',
      event: { date: '', time: '' },
      rehearsals: [],
      fps: 25,
      notes: '',
      createdAt: nowIso(),
      updatedAt: nowIso(),
    },
    tech: {
      output: { width: null, height: null, source: '' },
      serverOutput: { width: null, height: null, source: '' },
      fps: 25,
      masterCodec: '',
      previewCodec: 'H.264',
      mediaServer: '',
      sync: '',
      screens: [], // līdz 0.9.6: tikai informācija; tagad — vecais saraksts, ko var "Pārvērst par ekrāniem"
      displays: [], // 0.9.7: ekrāni (core/screens.js); tukšs — viens ekrāns
      displaysRemoved: [],
      contacts: [{ role: 'Mediju servera operators', name: '', phone: '' }],
    },
    settings: {
      delivery: { digits: 3, step: 1, separator: '_', includeVersion: true, versionPrefix: 'v', lowercase: true, transliterate: true },
      serverMapping: 'same',
      folders: { ...DEFAULT_FOLDERS },
      lyricsSearch: LYRICS_SEARCH.map((x) => ({ ...x })),
      cueFields: [
        { key: 'trigger', label: 'Trigger', type: 'choice', options: ['timecode', 'manuāli', 'click', 'MIDI', 'OSC'] },
        { key: 'serverCue', label: 'Mediju servera cue', type: 'text' },
      ],
      cueDefaults: { trigger: '' }, // numurs manto, kamēr nav mainīts ar roku
      ignoredFiles: [], // projekta līmenī "noņemti no rīka" (skatuve, kopējie) — diskā paliek
      roleRules: [],
      modules: { publish: false, ae: false },
    },
    activeSetlist: 'galvena',
    setlists: [{ id: 'galvena', name: 'Galvenā', order: [] }],
    cues: {},
  };
}

function newCue(fields) {
  return {
    title: '', shortName: '', artist: '', type: 'dziesma', folder: '', duration: null,
    status: 'noae', final: {}, notes: '', fields: {}, links: {}, lyricsSource: null,
    thumbnails: {}, pinnedFiles: {}, ignoredFiles: [], customFields: [], refOrder: [], refsClient: [],
    ...fields,
  };
}

/** Atrod apakšmapi, neņemot vērā lielos/mazos burtus (testa projektā ir "CUERATOR"). */
function findDirCI(parent, name) {
  try {
    const hit = fs.readdirSync(parent, { withFileTypes: true }).find((d) => d.isDirectory() && d.name.toLowerCase() === name.toLowerCase());
    return hit ? path.join(parent, hit.name) : null;
  } catch {
    return null;
  }
}

function toolDir(root) {
  const projekti = findDirCI(root, 'PROJEKTI') || path.join(root, 'PROJEKTI');
  return findDirCI(projekti, TOOL_DIR) || path.join(projekti, TOOL_DIR);
}

function projectFile(root) {
  return path.join(toolDir(root), 'project.json');
}

function hasProject(root) {
  return fs.existsSync(projectFile(root));
}

/** Aizpilda trūkstošās atslēgas no noklusējumiem (vecāki faili, ar roku labots fails). */
function normalize(data) {
  const d = defaults();
  const out = { ...d, ...data };
  out.project = { ...d.project, ...(data.project || {}) };
  out.project.event = { ...d.project.event, ...((data.project || {}).event || {}) };
  out.project.rehearsals = Array.isArray(out.project.rehearsals) ? out.project.rehearsals : [];
  out.tech = { ...d.tech, ...(data.tech || {}) };
  out.tech.output = { ...d.tech.output, ...((data.tech || {}).output || {}) };
  out.tech.serverOutput = { ...d.tech.serverOutput, ...((data.tech || {}).serverOutput || {}) };
  out.tech.screens = Array.isArray(out.tech.screens) ? out.tech.screens.filter((s) => s && typeof s === 'object') : [];
  Object.assign(out.tech, require('./screens').normalizeDisplays(out.tech));
  out.settings = { ...d.settings, ...(data.settings || {}) };
  out.settings.folders = { ...DEFAULT_FOLDERS, ...((data.settings || {}).folders || {}) };
  out.settings.cueDefaults = { ...d.settings.cueDefaults, ...((data.settings || {}).cueDefaults || {}) };
  out.settings.ignoredFiles = Array.isArray(out.settings.ignoredFiles) ? out.settings.ignoredFiles : [];
  out.setlists = Array.isArray(out.setlists) && out.setlists.length ? out.setlists : d.setlists;
  if (!out.setlists.find((s) => s.id === out.activeSetlist)) out.activeSetlist = out.setlists[0].id;
  // 0.9.5: komentāru autoru vārdi (id → vārds); katrs rīks ieraksta savējo (Iestatījumi → Autors)
  out.authors = {};
  if (data.authors && typeof data.authors === 'object') for (const [k, v] of Object.entries(data.authors)) if (typeof v === 'string' && v.trim()) out.authors[k] = v.trim().slice(0, 40);
  out.cues = {};
  for (const [id, c] of Object.entries(data.cues || {})) {
    const cue = newCue(c);
    if (!Array.isArray(cue.customFields)) cue.customFields = [];
    if (!Array.isArray(cue.ignoredFiles)) cue.ignoredFiles = [];
    if (!Array.isArray(cue.refOrder)) cue.refOrder = []; // 0.9.4: references secība (rel ceļi)
    if (!Array.isArray(cue.refsClient)) cue.refsClient = []; // 0.9.5: references, ko redz klients (rel ceļi)
    if (!cue.links || typeof cue.links !== 'object') cue.links = {};
    out.cues[id] = cue;
  }
  return out;
}

async function readJson(file) {
  return JSON.parse(await fsp.readFile(file, 'utf8'));
}

async function listBackups(root) {
  const dir = path.join(toolDir(root), 'backup');
  try {
    return (await fsp.readdir(dir)).filter((f) => /^project_.*\.json$/.test(f)).sort().map((f) => path.join(dir, f));
  } catch {
    return [];
  }
}

/** Ielādē project.json. Ja bojāts — jaunākā derīgā rezerves kopija (nekad neatsakās atvērt). */
async function load(root) {
  const file = projectFile(root);
  const warnings = [];
  try {
    return { data: normalize(await readJson(file)), warnings };
  } catch (err) {
    if (err.code === 'ENOENT') return { data: null, warnings };
    warnings.push(`project.json nevar nolasīt (${err.message}).`);
    const backups = (await listBackups(root)).reverse();
    for (const b of backups) {
      try {
        const data = normalize(await readJson(b));
        warnings.push(`Atjaunots no rezerves kopijas ${path.basename(b)}. Bojātais fails saglabāts kā project.bojats.json.`);
        await fsp.copyFile(file, path.join(path.dirname(file), 'project.bojats.json')).catch(() => {});
        return { data, warnings, restored: true };
      } catch { /* nākamā */ }
    }
    warnings.push('Derīgas rezerves kopijas nav. Projekts atvērts tukšs; failu daļa tiek nolasīta no diska.');
    return { data: null, warnings, broken: true };
  }
}

const lastBackupAt = new Map();
const BACKUP_EVERY_MS = 10 * 60 * 1000;
const BACKUPS_KEEP = 50;

/**
 * Saglabāšana VIENA PĒC OTRAS katram projektam (2026-12-01 kļūda: divas vienlaicīgas saglabāšanas
 * rakstīja vienā .tmp failā → project.json sajaukts). Katram rakstam savs tmp, pēc ieraksta JSON pārbaude.
 */
const saveQueues = new Map();
function save(root, data) {
  const prev = saveQueues.get(root) || Promise.resolve();
  const next = prev.catch(() => {}).then(() => saveNow(root, data));
  saveQueues.set(root, next);
  next.finally(() => { if (saveQueues.get(root) === next) saveQueues.delete(root); }).catch(() => {});
  return next;
}

async function saveNow(root, data) {
  const dir = toolDir(root);
  const file = path.join(dir, 'project.json');
  await fsp.mkdir(path.join(dir, 'backup'), { recursive: true });

  const last = lastBackupAt.get(root) || 0;
  if (Date.now() - last > BACKUP_EVERY_MS && fs.existsSync(file)) {
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    await fsp.copyFile(file, path.join(dir, 'backup', `project_${stamp}.json`));
    lastBackupAt.set(root, Date.now());
    const all = await listBackups(root);
    for (const old of all.slice(0, Math.max(0, all.length - BACKUPS_KEEP))) await fsp.unlink(old).catch(() => {});
  }

  data.schemaVersion = SCHEMA_VERSION;
  data.project.updatedAt = nowIso();
  const text = JSON.stringify(data, null, 2) + '\n';
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    await fsp.writeFile(tmp, text, 'utf8');
    JSON.parse(await fsp.readFile(tmp, 'utf8')); // pārbaude pirms aizstāšanas
    await fsp.rename(tmp, file);
  } catch (err) {
    await fsp.unlink(tmp).catch(() => {});
    throw err;
  }
  return data;
}

/** Darbību žurnāls — tikai pievieno. */
async function journal(root, action, details = {}) {
  const dir = toolDir(root);
  await fsp.mkdir(dir, { recursive: true });
  const line = JSON.stringify({ t: nowIso(), action, ...details }) + '\n';
  await fsp.appendFile(path.join(dir, 'zurnals.jsonl'), line, 'utf8');
}

async function readJournal(root, limit = 200) {
  try {
    const text = await fsp.readFile(path.join(toolDir(root), 'zurnals.jsonl'), 'utf8');
    return text.trim().split('\n').slice(-limit).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse();
  } catch {
    return [];
  }
}

/** Izveido trūkstošās mapes. Esošās neaiztiek. Atgriež izveidoto sarakstu. */
async function ensureStructure(root, data) {
  const f = (data && data.settings && data.settings.folders) || DEFAULT_FOLDERS;
  const want = [
    f.materials, f.shared, ...CUE_SUBFOLDERS.map((s) => `${f.shared}/${s}`), f.references,
    f.ae, `${f.projects}/${TOOL_DIR}`,
    f.build, f.stage, f.server,
    f.stageDir, ...STAGE_SUBFOLDERS.map((s) => `${f.stageDir}/${s}`),
  ];
  const created = [];
  for (const rel of want) {
    const abs = resolveCI(root, rel);
    if (!fs.existsSync(abs)) {
      await fsp.mkdir(abs, { recursive: true });
      created.push(rel);
    }
  }
  // 0.9.4 (8): numuru mapēm, kas jau ir, pievieno tikai references/ (pārējo neaiztiek)
  if (data && data.cues) {
    for (const id of activeOrder(data)) {
      const c = data.cues[id];
      if (!c || !c.folder) continue;
      const cueAbs = resolveCI(root, c.folder);
      if (!fs.existsSync(cueAbs)) { created.push(...(await ensureCueFolder(root, data, c))); continue; }
      const refAbs = resolveCI(root, `${c.folder}/${IDEAS_SUBFOLDER}`);
      if (!fs.existsSync(refAbs)) { await fsp.mkdir(refAbs, { recursive: true }); created.push(`${c.folder}/${IDEAS_SUBFOLDER}`); }
    }
  }
  created.push(...(await ensureAeScripts(root, data)));
  return created;
}

/** Rīka līdzi nāk 6 AE skripti (ae-scripts/). Ieliek tos PROJEKTI/AE, ja to tur nav. Esošus nekad nepārraksta. */
const AE_SCRIPTS_DIR = path.join(__dirname, '..', 'ae-scripts');
function bundledAeScripts() {
  try { return fs.readdirSync(AE_SCRIPTS_DIR).filter((f) => /^\d_.*\.jsx$/i.test(f)).sort(); } catch { return []; }
}
/** Skripta versija no pirmās rindas ("… (2026-12-01, v6: …)"). */
function aeScriptVersion(abs) {
  try {
    const fd = fs.openSync(abs, 'r');
    const buf = Buffer.alloc(400);
    const n = fs.readSync(fd, buf, 0, 400, 0);
    fs.closeSync(fd);
    const m = buf.toString('utf8', 0, n).split('\n')[0].match(/\bv(\d+)\b/);
    return m ? Number(m[1]) : 1;
  } catch { return null; }
}
/** Rīka līdzi nākošo skriptu versijas pēc soļa (1–6). */
function bundledAeVersions() {
  const out = {};
  for (const name of bundledAeScripts()) out[Number(name[0])] = { name, version: aeScriptVersion(path.join(AE_SCRIPTS_DIR, name)) };
  return out;
}
async function ensureAeScripts(root, data) {
  const f = (data && data.settings && data.settings.folders) || DEFAULT_FOLDERS;
  const dirAbs = resolveCI(root, f.ae);
  await fsp.mkdir(dirAbs, { recursive: true });
  const have = new Set(fs.readdirSync(dirAbs).map((x) => x.toLowerCase()));
  const copied = [];
  for (const name of bundledAeScripts()) {
    if (have.has(name.toLowerCase())) continue;
    await fsp.copyFile(path.join(AE_SCRIPTS_DIR, name), path.join(dirAbs, name), fs.constants.COPYFILE_EXCL);
    copied.push(`${f.ae}/${name}`);
  }
  return copied;
}

async function ensureCueFolder(root, data, cue) {
  const f = data.settings.folders;
  const rel = cue.folder || `${f.materials}/${cue.title}`;
  const created = [];
  for (const sub of ['', ...CUE_FOLDERS]) {
    const abs = resolveCI(root, sub ? `${rel}/${sub}` : rel);
    if (!fs.existsSync(abs)) {
      await fsp.mkdir(abs, { recursive: true });
      created.push(sub ? `${rel}/${sub}` : rel);
    }
  }
  return created;
}

/** Relatīvu ceļu pārvērš absolūtā, katrā līmenī atrodot esošu mapi neatkarīgi no burtu lieluma. */
function resolveCI(root, rel) {
  let cur = root;
  for (const part of String(rel).split('/').filter(Boolean)) {
    cur = findDirCI(cur, part) || path.join(cur, part);
  }
  return cur;
}

function activeOrder(data) {
  const sl = data.setlists.find((s) => s.id === data.activeSetlist) || data.setlists[0];
  return sl ? sl.order.filter((id) => data.cues[id]) : [];
}

/** Numurs rīkā = vieta setlistā: 1, 2, 3… (failos numura nav; 001… tikai nodošanas paketē). */
function cueNumbers(data) {
  const map = {};
  activeOrder(data).forEach((id, i) => { map[id] = String(i + 1); });
  return map;
}

/** Standarta mapes, kuru projektā trūkst (neko neizveido). */
function missingStructure(root, data) {
  const f = (data && data.settings && data.settings.folders) || DEFAULT_FOLDERS;
  const want = [f.materials, f.shared, f.references, f.ae, `${f.projects}/${TOOL_DIR}`, f.build, f.stage, f.server, f.stageDir,
    ...STAGE_SUBFOLDERS.map((s) => `${f.stageDir}/${s}`)];
  const out0 = want.filter((rel) => !fs.existsSync(resolveCI(root, rel)));
  // 0.9.4 (8): numura mapes, kurām trūkst references/ — viens kopīgs ieraksts (nevis katrs numurs atsevišķi)
  let noRef = 0;
  if (data && data.cues) {
    for (const id of activeOrder(data)) {
      const c = data.cues[id];
      if (c && c.folder && fs.existsSync(resolveCI(root, c.folder)) && !fs.existsSync(resolveCI(root, `${c.folder}/${IDEAS_SUBFOLDER}`))) noRef++;
    }
  }
  if (noRef) out0.push(`${f.materials}/…/${IDEAS_SUBFOLDER} (${noRef} numuriem)`);
  return out0;
}

module.exports = {
  SCHEMA_VERSION, TOOL_DIR, DEFAULT_FOLDERS, CUE_SUBFOLDERS, CUE_FOLDERS, STAGE_SUBFOLDERS, IDEAS_SUBFOLDER, missingStructure,
  defaults, newCue, newId, normalize, load, save, journal, readJournal,
  toolDir, projectFile, hasProject, ensureStructure, ensureAeScripts, bundledAeScripts, bundledAeVersions, aeScriptVersion, ensureCueFolder, resolveCI, findDirCI,
  activeOrder, cueNumbers,
};
