'use strict';
// Cuerator ielādētājs (0.9.6, ideja 11). Lietotnes ieejas punkts (package.json "main").
//
// Izvēlas, kuru kodu palaist:
//   - iebūvēto (Cuerator.app/Contents/Resources/app — tā pati mape, kur šis fails), vai
//   - jaunāku koda paketi no atjauninājuma: <lietotnes dati>/app-<versija>/ (Iestatījumi → Atjauninājumi → "Atjaunot").
// Koda paketē nav node_modules (ffmpeg, ffprobe, fonti) — tos ņem no lietotnes (saite app-<versija>/node_modules).
//
// Pārbaudes režīms: jauna koda versija pirmo reizi tiek palaista "uz pārbaudi". Ja tā nesasniedz "gatavs"
// (saskarne ielādējusies — main.js izsauc confirm()), nākamajā startā tā tiek atzīmēta kā slikta un rīks atgriežas
// pie iepriekšējās derīgās vai iebūvētās versijas + paziņojums Iestatījumos.
// Izstrādes režīmā (npm start) vienmēr iebūvētais kods (avots), ja vien nav CUERATOR_LOADER=1.
//
// Šis fails ir līgums starp lietotni un koda paketēm — mainīt uzmanīgi (vecākas lietotnes ar to ielādē jaunāku kodu).

const fs = require('fs');
const path = require('path');

const STATE_FILE = 'atjauninajumi.json';
const CODE_PREFIX = 'app-';

/** Versiju salīdzināšana: "0.9.6" < "0.9.6.1" < "0.9.10". */
function cmp(a, b) {
  const pa = String(a || '0').split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b || '0').split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}
const validVersion = (v) => typeof v === 'string' && /^\d+(\.\d+){1,3}$/.test(v);

function readState(userData) {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(userData, STATE_FILE), 'utf8'));
    return { ok: s.ok || null, trial: s.trial || null, bad: Array.isArray(s.bad) ? s.bad : [], notice: s.notice || null, installed: s.installed || {} };
  } catch { return { ok: null, trial: null, bad: [], notice: null, installed: {} }; }
}
function writeState(userData, s) {
  fs.mkdirSync(userData, { recursive: true });
  const f = path.join(userData, STATE_FILE);
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
  fs.renameSync(tmp, f);
}

/** Koda paketes userData mapē: derīgas (package.json versija = mapes nosaukums, ir main.js), jaunākā pirmā. */
function candidates(userData, builtinVersion) {
  let names = [];
  try { names = fs.readdirSync(userData); } catch { return []; }
  const out = [];
  for (const n of names) {
    if (!n.startsWith(CODE_PREFIX)) continue;
    const v = n.slice(CODE_PREFIX.length);
    if (!validVersion(v) || cmp(v, builtinVersion) <= 0) continue;
    const dir = path.join(userData, n);
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
      if (pkg.version !== v || !fs.existsSync(path.join(dir, 'main.js'))) continue;
      const minApp = (pkg.cuerator && pkg.cuerator.minApp) || '0';
      if (cmp(minApp, builtinVersion) > 0) continue; // vajag jaunāku lietotni
      out.push({ version: v, dir, minApp });
    } catch { /* nepilnīga mape — izlaiž */ }
  }
  return out.sort((a, b) => cmp(b.version, a.version));
}

/**
 * Kuru kodu palaist. Atgriež { dir, version, trial, failed: [versijas, kas pārbaudē nesasniedza "gatavs"], state }.
 * state — jaunais stāvoklis (jāsaglabā).
 */
function pick({ userData, builtinDir, builtinVersion, state, now = new Date().toISOString() }) {
  const s = { ...state, bad: [...(state.bad || [])] };
  const failed = [];
  for (const c of candidates(userData, builtinVersion)) {
    if (s.bad.includes(c.version)) continue;
    if (s.ok === c.version) { s.trial = null; return { dir: c.dir, version: c.version, trial: false, failed, state: s }; }
    if (s.trial && s.trial.version === c.version) {
      // iepriekšējā palaišana pārbaudes režīmā nesasniedza "gatavs" → slikta
      s.bad.push(c.version);
      failed.push(c.version);
      s.trial = null;
      continue;
    }
    s.trial = { version: c.version, at: now };
    return { dir: c.dir, version: c.version, trial: true, failed, state: s };
  }
  s.trial = null;
  return { dir: builtinDir, version: builtinVersion, trial: false, failed, state: s };
}

function failNotice(versions, back) {
  return { at: new Date().toISOString(), kind: 'rollback', text: `Atjauninājums ${versions.join(', ')} neielādējās — rīks atgriezās pie ${back}. Projekta faili nav aiztikti.` };
}

/** Koda paketei — lietotnes node_modules (saite; atjauno, ja lietotne pārvietota). */
function linkModules(codeDir, builtinDir) {
  const target = path.join(builtinDir, 'node_modules');
  const link = path.join(codeDir, 'node_modules');
  try {
    const st = fs.lstatSync(link);
    if (st.isSymbolicLink() && fs.readlinkSync(link) === target) return;
    if (st.isSymbolicLink()) fs.unlinkSync(link); else return; // īsta mape — neaiztiek
  } catch { /* nav */ }
  try { fs.symlinkSync(target, link, 'dir'); } catch { /* paliek NODE_PATH */ }
  process.env.NODE_PATH = [target, process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
  require('module').Module._initPaths();
}

function boot() {
  const { app } = require('electron');
  const builtinDir = __dirname;
  const builtinVersion = require('./package.json').version;
  const info = { builtinDir, builtinVersion, codeDir: builtinDir, codeVersion: builtinVersion, trial: false, userData: null, confirm: () => {} };
  global.__cuerator_loader = info;
  let chosen = null;
  if (app.isPackaged || process.env.CUERATOR_LOADER === '1') {
    try {
      const userData = app.getPath('userData');
      info.userData = userData;
      const st = readState(userData);
      const r = pick({ userData, builtinDir, builtinVersion, state: st });
      if (r.failed.length) r.state.notice = failNotice(r.failed, r.version);
      writeState(userData, r.state);
      chosen = r;
      info.confirm = () => {
        try {
          const s = readState(userData);
          if (s.ok === info.codeVersion && !s.trial) return;
          s.ok = info.codeVersion === builtinVersion ? s.ok : info.codeVersion;
          s.trial = null;
          writeState(userData, s);
        } catch { /* nav kritiski */ }
      };
    } catch { chosen = null; }
  }
  if (chosen && chosen.dir !== builtinDir) {
    info.codeDir = chosen.dir;
    info.codeVersion = chosen.version;
    info.trial = chosen.trial;
    try {
      linkModules(chosen.dir, builtinDir);
      require(path.join(chosen.dir, 'main.js'));
      return;
    } catch (err) {
      // jaunais kods neielādējas uzreiz (sintakse, trūkst faila) → slikts; tajā pašā palaišanā — iebūvētais
      try {
        const s = readState(info.userData);
        s.bad = [...new Set([...(s.bad || []), chosen.version])];
        s.trial = null;
        s.notice = failNotice([chosen.version], builtinVersion);
        s.notice.detail = String(err && err.message || err).slice(0, 300);
        writeState(info.userData, s);
      } catch { /* nav kritiski */ }
      info.codeDir = builtinDir;
      info.codeVersion = builtinVersion;
      info.trial = false;
    }
  }
  require('./main.js');
}

module.exports = { cmp, validVersion, readState, writeState, candidates, pick, linkModules, STATE_FILE, CODE_PREFIX };

if (require.main === module) boot();
