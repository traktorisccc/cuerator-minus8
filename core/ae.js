'use strict';
// AE skriptu palaišana no Cuerator (0.6, autora lēmums 2026-12-02).
// macOS AppleScript → After Effects "DoScript": iestata (pēc vajadzības) numuru un palaiž projekta skriptu ar $.evalFile.
// Tas pats, kas File → Scripts → Run Script File, tikai ar pogu. AE AppleScript komandas DoScript / DoScriptFile —
// pieņemts no AE skriptēšanas dokumentācijas, ar autora AE versiju jāpārbauda.
// 5. princips: pirms palaišanas rīks pajautā AE, kurš .aep ir atvērts; 2.–4. skriptam tam jābūt no šī projekta mapes.

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const P = require('./project');

// AE nosaukums netiek fiksēts (0.6.1, kļūda -1728): bundle id "com.adobe.AfterEffects" -8 Mac neatrodas.
// Rīks atrod ATVĒRTO AE procesu un uzrunā to pēc programmas nosaukuma (piem. "Adobe After Effects 2027").

/** AppleScript teksta literālis. */
const asStr = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
/** JS teksta literālis (ExtendScript), kas pēc tam ieiet AppleScript literālī. */
const jsStr = (s) => JSON.stringify(String(s));

function osa(script, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'darwin') { reject(new Error('AE palaišana ar pogu darbojas tikai macOS.')); return; }
    execFile('/usr/bin/osascript', ['-e', script], { timeout: timeoutMs, maxBuffer: 1 << 20 }, (err, stdout, stderr) => {
      if (err) {
        const msg = String(stderr || err.message);
        if (/-1743|not authori[sz]ed|Not authorized/i.test(msg)) {
          reject(new Error('macOS neļauj Cuerator vadīt After Effects. Atļauj: Sistēmas iestatījumi → Privātums un drošība → Automatizācija → Cuerator (vai Electron) → Adobe After Effects.'));
        } else if (/-600|isn.t running|not running/i.test(msg)) {
          reject(new Error('After Effects nav atvērts.'));
        } else reject(new Error(msg.trim().split('\n').pop() || 'AppleScript kļūda'));
        return;
      }
      resolve(String(stdout).trim());
    });
  });
}

/** No `ps` izvades: atvērto AE programmu nosaukumi (bez .app), piem. ["Adobe After Effects 2027"]. */
function parseAeProcesses(psOut) {
  const names = new Set();
  for (const line of String(psOut).split('\n')) {
    const m = line.match(/\/([^/]*After Effects[^/]*)\.app\/Contents\/MacOS\//i);
    if (m && !/Render Engine|aerender/i.test(m[1])) names.add(m[1]);
  }
  return [...names].sort();
}

/** Atvērtās AE versijas (pēc procesiem; atļaujas nevajag). */
function runningApps() {
  return new Promise((resolve) => {
    if (process.platform !== 'darwin') { resolve([]); return; }
    execFile('/bin/ps', ['-axo', 'comm='], { maxBuffer: 4 << 20 }, (err, stdout) => resolve(err ? [] : parseAeProcesses(stdout)));
  });
}

/** Kuru AE uzrunāt: tieši vienam jābūt atvērtam. */
async function targetApp() {
  const apps = await runningApps();
  if (!apps.length) throw new Error('After Effects nav atvērts. Atver AE un mēģini vēlreiz.');
  if (apps.length > 1) throw new Error(`Atvērtas vairākas AE versijas (${apps.join(', ')}). Aizver liekās un mēģini vēlreiz.`);
  return apps[0];
}

const tellAe = (app, cmd) => `tell application ${asStr(app)} to ${cmd}`;

/** Vai AE ir atvērts? */
async function isRunning() {
  return (await runningApps()).length > 0;
}

/** AE atvērtā projekta .aep ceļš ('' — nesaglabāts / tukšs projekts). */
// AE DoScript atgriež nevis skripta vērtību, bet "0" (pārbaudīts -8 Mac, AE 2027, 2026-12-02).
// Tāpēc atbildi skripts ieraksta pagaidu failā, un rīks to nolasa.
async function openProjectPath(app) {
  const tmp = path.join(os.tmpdir(), `cuerator-ae-${process.pid}-${Date.now()}.txt`);
  const js = `var f = new File(${jsStr(tmp)}); f.encoding = "UTF-8"; f.open("w"); `
    + 'f.write(app.project && app.project.file ? app.project.file.fsName : ""); f.close();';
  try {
    await osa(tellAe(app || await targetApp(), `DoScript ${asStr(js)}`));
    return fs.readFileSync(tmp, 'utf8').trim();
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error('After Effects neatbildēja (nevar nolasīt atvērto projektu). Pārbaudi, vai AE nav atvērts dialoga logs, un mēģini vēlreiz.');
    throw e;
  } finally { try { fs.unlinkSync(tmp); } catch { /* nav */ } }
}

/** Projekta skripts pēc soļa (1–4) no PROJEKTI/AE. */
function projectScript(root, data, step) {
  const dir = P.resolveCI(root, data.settings.folders.ae || 'PROJEKTI/AE');
  let names = [];
  try { names = fs.readdirSync(dir); } catch { /* nav mapes */ }
  const hit = names.filter((n) => new RegExp(`^${step}[_\\- ].*\\.jsx(bin)?$`, 'i').test(n)).sort().pop();
  return hit ? path.join(dir, hit) : null;
}

const inside = (child, parent) => {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
};

/**
 * Pārbaude pirms palaišanas: kas ir atvērts AE un vai drīkst palaist šo soli.
 * 1., 2. skripts — nesaglabāts (tukšs) projekts vai .aep no šī projekta; 3., 4. — tikai .aep no šī projekta.
 */
async function check(root, step, { needShow = false } = {}) {
  let app;
  try { app = await targetApp(); } catch (e) { return { ok: false, reason: e.message }; }
  const aep = await openProjectPath(app);
  const mine = aep && inside(aep, root);
  if (needShow) {
    // "Izveidot AE comps" vienam numuram: tikai šī projekta SHOW .aep (tukšā projektā 2. skripts uzbūvētu visu šovu no jauna)
    if (mine && /_SHOW[^/]*\.aep$/i.test(aep)) return { ok: true, aep, app };
    return { ok: false, aep, reason: mine ? `AE atvērts ${path.basename(aep)}. Atver šī projekta SHOW .aep (PROJEKTI/AE).` : 'Atver AE šī projekta SHOW .aep (PROJEKTI/AE) un mēģini vēlreiz.' };
  }
  if (step <= 2 && (!aep || mine)) return { ok: true, aep, app };
  if (step >= 3 && mine) return { ok: true, aep, app };
  if (step >= 3 && !aep) return { ok: false, aep, reason: 'AE atvērts nesaglabāts projekts. Atver šī projekta SHOW .aep (PROJEKTI/AE).' };
  return { ok: false, aep, reason: `AE atvērts cits projekts: ${path.basename(aep)} (${path.dirname(aep)}). Atver šī projekta .aep${step <= 2 ? ' vai jaunu tukšu projektu' : ''}.` };
}

/**
 * Palaiž projekta AE skriptu. opts.cue — tikai šim numuram (4. skripts).
 * AE tiek iznests priekšplānā; skripta jautājumi (confirm/alert) parādās AE. Atgriež, kad skripts beidzis.
 */
async function run(root, data, step, opts = {}) {
  const file = projectScript(root, data, step);
  if (!file) throw new Error(`Mapē PROJEKTI/AE nav ${step}. skripta — "Ielikt AE skriptus mapē" Projekta datos.`);
  const c = await check(root, step, { needShow: step === 2 && !!opts.cue });
  if (!c.ok) throw new Error(c.reason);
  const set = opts.cue ? `$.global.CUERATOR_CUE = ${jsStr(opts.cue)}; ` : '$.global.CUERATOR_CUE = undefined; ';
  const js = `${set}try { $.evalFile(new File(${jsStr(file)})); } finally { $.global.CUERATOR_CUE = undefined; } "ok"`;
  await osa(tellAe(c.app, 'activate'));
  // skripts var gaidīt autora atbildi AE dialogā — ilgs gaidīšanas laiks
  const out = await osa(`with timeout of 3600 seconds\n${tellAe(c.app, `DoScript ${asStr(js)}`)}\nend timeout`, 3600 * 1000);
  await P.journal(root, 'ae-run', { script: path.basename(file), cue: opts.cue || null, aep: c.aep || null });
  return { script: path.basename(file), aep: c.aep, out };
}

// ---------- AE panelis (ScriptUI) ----------
const PANEL_SRC = path.join(__dirname, '..', 'ae-panel', 'Cuerator.jsx');

/** Instalētās AE mapes (/Applications/Adobe After Effects 20xx). */
function aeInstallDirs() {
  const out = [];
  try {
    for (const n of fs.readdirSync('/Applications')) {
      if (/^Adobe After Effects/i.test(n) && fs.existsSync(path.join('/Applications', n, 'Scripts'))) out.push(path.join('/Applications', n));
    }
  } catch { /* nav macOS */ }
  return out.sort().reverse();
}

/** Iekopē paneli visās instalētajās AE versijās. Kur nav rakstīšanas tiesību — visas kopā ar VIENU administratora paroli. */
async function installPanel() {
  const dirs = aeInstallDirs();
  if (!dirs.length) return { installed: [], failed: [], manual: true, reason: 'After Effects mape /Applications nav atrasta.', src: PANEL_SRC };
  const installed = [];
  const needAdmin = [];
  for (const d of dirs) {
    const target = path.join(d, 'Scripts', 'ScriptUI Panels', 'Cuerator.jsx');
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(PANEL_SRC, target);
      installed.push(target);
    } catch { needAdmin.push(target); }
  }
  const failed = [];
  if (needAdmin.length) {
    const q = (x) => `'${String(x).replace(/'/g, `'\\''`)}'`;
    // Administratora čaula nedrīkst lasīt no ārējā diska (ārējs disks — macOS "Operation not permitted", pārbaudīts -8 Mac
    // 2026-12-02). Tāpēc paneli vispirms nokopē pagaidu mapē (to dara pats rīks), un no turienes — ar paroli.
    const tmpSrc = path.join(os.tmpdir(), `Cuerator-panel-${process.pid}.jsx`);
    fs.copyFileSync(PANEL_SRC, tmpSrc);
    const sh = needAdmin.map((t) => `mkdir -p ${q(path.dirname(t))} && cp ${q(tmpSrc)} ${q(t)} && chmod 644 ${q(t)}`).join(' && ');
    try {
      await osa(`do shell script ${asStr(sh)} with administrator privileges`, 120000);
      installed.push(...needAdmin);
    } catch (e) {
      const cancelled = /-128|User canceled|lietotājs atcēla/i.test(e.message);
      for (const t of needAdmin) failed.push({ target: t, error: cancelled ? 'parole netika ievadīta' : e.message });
    } finally { try { fs.unlinkSync(tmpSrc); } catch { /* nav */ } }
  }
  const version = (t) => (t.match(/Adobe After Effects ([^/]+)/) || [])[1] || t;
  return { installed, failed, versions: installed.map(version), failedVersions: failed.map((f) => version(f.target)), manual: !installed.length, src: PANEL_SRC, dirs };
}

module.exports = { run, check, isRunning, runningApps, parseAeProcesses, openProjectPath, projectScript, installPanel, aeInstallDirs, PANEL_SRC };
