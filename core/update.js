'use strict';
// 0.9.6 (ideja 11, -8 lēmums 2026-12-17): atjaunināšana ar pogu "Atjaunot" no GitHub Releases, bez Apple Developer konta.
//
// Relīzes pielikums latest.json (manifests):
//   { version, minApp, notes, date, code: { url, sha256, sig, size }, app: { url, sha256, sig, size } | null }
//   code — koda pakete (zip: main.js, loader.js, preload.js, package.json, core/, renderer/, web/, ae-scripts/, ae-panel/, vendor/;
//          bez node_modules) → <lietotnes dati>/app-<versija>/; ielādētājs (loader.js) to palaiž nākamajā startā;
//   app  — visa lietotne (zip ar Cuerator.app; reti — mainās Electron, ffmpeg/ffprobe, node_modules) → aizstāj Cuerator.app.
// Drošība: katrai paketei SHA-256 + ed25519 paraksts (core/update-key.js — publiskā atslēga; privātā tikai -8 Mac).
// Parakstīts teksts saista paketi ar versiju, veidu un minApp (sk. signedText). Nepareizs paraksts → neinstalē.
// Lejupielāde tikai HTTPS no GitHub (ALLOWED_HOSTS). Viss ir neatkarīgs modulis: kļūda → rīks strādā kā līdz šim.
// Nekādu fona izmaiņu: pārbaude pie palaišanas tikai nolasa; instalē tikai poga "Atjaunot".

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const loader = require('../loader');
const zip = require('./zip');

const REPO = 'traktorisccc/cuerator-minus8';
const API_LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;
const RELEASES_URL = `https://github.com/${REPO}/releases`;
// release-assets.githubusercontent.com — GitHub relīžu pielikumu adrese kopš 2025 (pieņemts, no pārlūka novērojumiem)
const ALLOWED_HOSTS = ['api.github.com', 'github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'];
const MANIFEST = 'latest.json';
const SIG_PREFIX = 'cuerator-update/1';

/** Koda paketes saturs (relatīvi lietotnes mapei). Bez node_modules. */
const CODE_ENTRIES = ['main.js', 'loader.js', 'preload.js', 'package.json', 'core', 'renderer', 'web', 'ae-scripts', 'ae-panel', 'vendor'];
const REQUIRED = ['main.js', 'preload.js', 'package.json', 'renderer/index.html', 'core/project.js'];

const { cmp, validVersion } = loader;

// ---------- paraksts ----------
/** Parakstāmais teksts: veids + versija + minApp + sha256 (nevar pārlikt paketi citai versijai vai veidam). */
function signedText(kind, manifest, part) {
  return `${SIG_PREFIX}\n${kind}\n${manifest.version}\n${manifest.minApp || ''}\n${part.sha256}`;
}
function publicKeyFrom(b64) {
  return crypto.createPublicKey({ key: Buffer.from(b64, 'base64'), format: 'der', type: 'spki' });
}
function verifySig(text, sigB64, publicKeyB64) {
  if (!publicKeyB64 || !sigB64) return false;
  try { return crypto.verify(null, Buffer.from(text, 'utf8'), publicKeyFrom(publicKeyB64), Buffer.from(sigB64, 'base64')); } catch { return false; }
}
/** Privātā atslēga (PEM) → paraksts base64. Lieto tikai relīzes skripts uz -8 Mac. */
function sign(text, privateKeyPem) {
  return crypto.sign(null, Buffer.from(text, 'utf8'), crypto.createPrivateKey(privateKeyPem)).toString('base64');
}
/** Jauns atslēgu pāris: { privatePem, publicB64 (SPKI DER base64) }. */
function generateKeys() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  return {
    privatePem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    publicB64: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
  };
}
function publicOf(privateKeyPem) {
  return crypto.createPublicKey(crypto.createPrivateKey(privateKeyPem)).export({ type: 'spki', format: 'der' }).toString('base64');
}
/** Iebūvētā publiskā atslēga vai null (atslēga vēl nav izveidota). */
function builtinKey() {
  try { const k = require('./update-key').PUBLIC_KEY; return typeof k === 'string' && k.length > 40 ? k : null; } catch { return null; }
}

// ---------- manifests ----------
const HEX64 = /^[0-9a-f]{64}$/;
function part(p, name) {
  if (!p) return null;
  if (typeof p.url !== 'string' || !HEX64.test(String(p.sha256 || '')) || typeof p.sig !== 'string') throw new Error(`Manifestā nederīgs "${name}"`);
  return { url: p.url, sha256: p.sha256, sig: p.sig, size: Number(p.size) || null };
}
function parseManifest(m) {
  if (!m || typeof m !== 'object') throw new Error('Manifests nav JSON objekts');
  if (!validVersion(m.version)) throw new Error('Manifestā nederīga versija');
  if (m.minApp != null && !validVersion(m.minApp)) throw new Error('Manifestā nederīgs minApp');
  const code = part(m.code, 'code');
  const app = part(m.app, 'app');
  if (!code && !app) throw new Error('Manifestā nav paketes');
  return { version: m.version, minApp: m.minApp || null, notes: String(m.notes || '').slice(0, 20000), date: m.date || null, code, app };
}

/**
 * Ko darīt ar manifestu: { kind: 'none' | 'code' | 'app' | 'too-old' }.
 * code — kods der šai lietotnei (minApp ≤ lietotnes versija); app — vajag visu lietotni un tā ir relīzē;
 * too-old — vajag jaunāku lietotni, bet relīzē tās nav (lejupielādēt .dmg ar roku).
 */
function decide(m, { codeVersion, appVersion }) {
  if (cmp(m.version, codeVersion) <= 0) return { kind: 'none' };
  const fits = !m.minApp || cmp(m.minApp, appVersion) <= 0;
  if (fits && m.code) return { kind: 'code' };
  if (m.app) return { kind: 'app' };
  return { kind: 'too-old' };
}

// ---------- tīkls ----------
function checkUrl(u, { allowedHosts = ALLOWED_HOSTS, allowHttp = false } = {}) {
  let x;
  try { x = new URL(u); } catch { throw new Error(`Nederīga adrese: ${u}`); }
  if (x.protocol !== 'https:' && !(allowHttp && x.protocol === 'http:')) throw new Error(`Atļauts tikai HTTPS: ${x.host}`);
  if (!allowedHosts.includes(x.hostname)) throw new Error(`Lejupielāde no ${x.hostname} nav atļauta`);
  return x;
}
async function get(url, o) {
  checkUrl(url, o);
  const res = await o.fetch(url, { headers: { Accept: o.accept || 'application/json', 'User-Agent': `Cuerator/${o.ua || '0'}` }, redirect: 'follow', signal: o.signal });
  if (res.url) checkUrl(res.url, o); // pēc pāradresācijas — arī galamērķis no atļautajiem
  if (!res.ok) {
    const e = new Error(res.status === 404 ? 'Relīze nav atrasta' : res.status === 403 ? 'GitHub ierobežojums (pārāk daudz pieprasījumu) — mēģini pēc stundas' : `Serveris atbildēja ${res.status}`);
    e.status = res.status;
    throw e;
  }
  return res;
}

/**
 * Jaunākā relīze: GitHub API → pielikums latest.json → manifests.
 * opts: { fetch, api, allowedHosts, allowHttp, ua, timeoutMs }. Atgriež { manifest, release: { tag, url, publishedAt } }.
 */
async function fetchLatest(opts) {
  const o = { ...opts, signal: AbortSignal.timeout(opts.timeoutMs || 15000) };
  const rel = await (await get(opts.api || API_LATEST, { ...o, accept: 'application/vnd.github+json' })).json();
  const asset = (rel.assets || []).find((a) => a.name === MANIFEST);
  if (!asset) throw new Error(`Relīzē ${rel.tag_name || ''} nav ${MANIFEST}`);
  const manifest = parseManifest(await (await get(asset.browser_download_url, o)).json());
  return { manifest, release: { tag: rel.tag_name || null, url: rel.html_url || RELEASES_URL, publishedAt: rel.published_at || null } };
}

/** Pārbaude: { status: 'none' | 'code' | 'app' | 'too-old', manifest, release, codeVersion, appVersion, checkedAt }. */
async function check(opts) {
  let got;
  try { got = await fetchLatest(opts); } catch (e) {
    // GitHub vēl nav nevienas relīzes (404) — tas nav kļūda
    if (e.status === 404) return { status: 'none', noRelease: true, manifest: null, release: null, codeVersion: opts.codeVersion, appVersion: opts.appVersion, checkedAt: new Date().toISOString() };
    throw e;
  }
  const { manifest, release } = got;
  const d = decide(manifest, opts);
  return { status: d.kind, manifest, release, codeVersion: opts.codeVersion, appVersion: opts.appVersion, checkedAt: new Date().toISOString() };
}

/** Lejupielādē uz failu (pa daļām), skaita SHA-256. onProgress(saņemts, kopā). */
async function download(url, dest, opts) {
  const res = await get(url, { ...opts, accept: 'application/octet-stream', signal: opts.signal || AbortSignal.timeout(opts.timeoutMs || 30 * 60 * 1000) });
  const total = Number(res.headers.get('content-length')) || opts.size || 0;
  const hash = crypto.createHash('sha256');
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const out = fs.createWriteStream(dest);
  let got = 0;
  try {
    for await (const chunk of res.body) {
      const b = Buffer.from(chunk);
      hash.update(b);
      got += b.length;
      if (!out.write(b)) await new Promise((r) => out.once('drain', r));
      if (opts.onProgress) opts.onProgress(got, total);
    }
  } finally {
    await new Promise((r) => out.end(r));
  }
  return { sha256: hash.digest('hex'), size: got };
}

/** Lejupielādē un pārbauda paketi (sha256 + paraksts). Nederīga → fails izdzēsts, kļūda. */
async function fetchVerified(kind, manifest, file, opts) {
  const p = manifest[kind];
  const key = opts.publicKey;
  if (!key) throw new Error('Šajā lietotnē nav publiskās atslēgas — atjauninājumu nevar pārbaudīt. Uzstādi jaunu .dmg.');
  const r = await download(p.url, file, { ...opts, size: p.size });
  const fail = async (msg) => { await fsp.rm(file, { force: true }); throw new Error(msg); };
  if (r.sha256 !== p.sha256) await fail('Lejupielādētais fails neatbilst manifestam (SHA-256) — neinstalē');
  if (!verifySig(signedText(kind, manifest, p), p.sig, key)) await fail('Nederīgs paraksts — neinstalē');
  return file;
}

// ---------- koda pakete ----------
/** Koda paketes faili no lietotnes mapes (relīzei). */
async function codeEntries(appDir) {
  const skip = (rel) => /(^|\/)\.DS_Store$/.test(rel) || /(^|\/)\./.test(rel) || /(^|\/)node_modules(\/|$)/.test(rel);
  const out = [];
  for (const e of CODE_ENTRIES) {
    const abs = path.join(appDir, e);
    if (!fs.existsSync(abs)) continue;
    if (fs.statSync(abs).isDirectory()) out.push(...await zip.collect(abs, { prefix: `${e}/`, filter: (rel) => !skip(rel) }));
    else out.push({ name: e, data: await fsp.readFile(abs), mode: 0o644 });
  }
  return out;
}
async function buildCodeZip(appDir) {
  return zip.write(await codeEntries(appDir));
}

/** Vecās koda paketes: paliek jaunākā un vēl viena (atgriešanai); pārējās — prom (rīka paša mapes). */
async function prune(userData, keep = 2) {
  const all = (await fsp.readdir(userData).catch(() => [])).filter((n) => n.startsWith(loader.CODE_PREFIX) && validVersion(n.slice(loader.CODE_PREFIX.length)))
    .sort((a, b) => cmp(b.slice(4), a.slice(4)));
  const removed = [];
  for (const n of all.slice(keep)) { await fsp.rm(path.join(userData, n), { recursive: true, force: true }); removed.push(n); }
  return removed;
}

/**
 * Lejupielādē, pārbauda un uzliek koda paketi: <userData>/app-<versija>/. Ielādētājs to palaidīs nākamajā startā.
 * opts: { userData, fetch, publicKey, allowedHosts, allowHttp, ua, onProgress }.
 */
async function installCode(manifest, opts) {
  const ud = opts.userData;
  const tmpDir = path.join(ud, 'atjauninajumi-tmp');
  await fsp.mkdir(tmpDir, { recursive: true });
  const rnd = crypto.randomBytes(4).toString('hex');
  const zipFile = path.join(tmpDir, `code-${manifest.version}-${rnd}.zip`);
  const stage = path.join(ud, `${loader.CODE_PREFIX}${manifest.version}.tmp-${rnd}`);
  try {
    await fetchVerified('code', manifest, zipFile, opts);
    await zip.extractTo(await fsp.readFile(zipFile), stage);
    for (const r of REQUIRED) if (!fs.existsSync(path.join(stage, r))) throw new Error(`Paketē nav ${r}`);
    const pkg = JSON.parse(await fsp.readFile(path.join(stage, 'package.json'), 'utf8'));
    if (pkg.version !== manifest.version) throw new Error(`Paketes versija ${pkg.version} ≠ ${manifest.version}`);
    const dest = path.join(ud, `${loader.CODE_PREFIX}${manifest.version}`);
    await fsp.rm(dest, { recursive: true, force: true });
    await fsp.rename(stage, dest);
    const s = loader.readState(ud);
    s.bad = (s.bad || []).filter((v) => v !== manifest.version); // no jauna uzlikta — dod vēl vienu iespēju
    s.installed = { ...(s.installed || {}), [manifest.version]: new Date().toISOString() };
    loader.writeState(ud, s);
    const removed = await prune(ud);
    return { version: manifest.version, dir: dest, removed };
  } finally {
    await fsp.rm(zipFile, { force: true }).catch(() => {});
    await fsp.rm(stage, { recursive: true, force: true }).catch(() => {});
  }
}

// ---------- visa lietotne (tikai macOS) ----------
/** Cuerator.app ceļš no izpildfaila (…/Cuerator.app/Contents/MacOS/Cuerator) vai null. */
function appBundleOf(exe) {
  const m = String(exe || '').match(/^(.*?\.app)\/Contents\/MacOS\//);
  return m ? m[1] : null;
}

/** Palīgskripts: gaida, kamēr Cuerator aizveras → aizstāj .app → atver. Neizdodas → vecais paliek un atveras. */
function replaceScript() {
  return `#!/bin/bash
# Cuerator 0.9.6: visas lietotnes nomaiņa pēc aizvēršanas. Argumenti: PID JAUNAIS.app MĒRĶIS.app ŽURNĀLS
PID="$1"; NEW="$2"; DEST="$3"; LOG="$4"
for i in $(seq 1 600); do kill -0 "$PID" 2>/dev/null || break; sleep 0.2; done
OLD="$DEST.cuerator-vecais"
rm -rf "$OLD"
if mv "$DEST" "$OLD" 2>>"$LOG" && mv "$NEW" "$DEST" 2>>"$LOG"; then
  xattr -dr com.apple.quarantine "$DEST" 2>/dev/null
  rm -rf "$OLD"
  echo "ok $(date)" >> "$LOG"
else
  [ -d "$DEST" ] || mv "$OLD" "$DEST" 2>>"$LOG"
  echo "fail $(date)" >> "$LOG"
fi
open "$DEST"
`;
}

/**
 * Visa lietotne: lejupielādē → pārbauda → atpako (ditto) → pārbauda versiju → palīgskripts gaida aizvēršanu.
 * opts: { userData, exe, pid, fetch, publicKey, run (execFile promisified), spawn, onProgress }.
 * Atgriež { pending: true } — izsaucējs aizver lietotni.
 */
async function installApp(manifest, opts) {
  if (process.platform !== 'darwin') throw new Error('Visas lietotnes atjaunināšana — tikai macOS');
  const dest = appBundleOf(opts.exe);
  if (!dest) throw new Error('Lietotne nav palaista no Cuerator.app (izstrādes režīms?) — uzstādi .dmg ar roku');
  const ud = opts.userData;
  const dir = path.join(ud, 'atjauninajumi-tmp', `app-${manifest.version}`);
  await fsp.rm(dir, { recursive: true, force: true });
  await fsp.mkdir(dir, { recursive: true });
  const zipFile = path.join(dir, 'Cuerator.zip');
  await fetchVerified('app', manifest, zipFile, opts);
  await opts.run('/usr/bin/ditto', ['-x', '-k', zipFile, path.join(dir, 'x')]);
  await fsp.rm(zipFile, { force: true });
  const app = path.join(dir, 'x', 'Cuerator.app');
  if (!fs.existsSync(app)) throw new Error('Paketē nav Cuerator.app');
  const { stdout } = await opts.run('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', path.join(app, 'Contents', 'Info.plist')]);
  if (String(stdout).trim() !== manifest.version) throw new Error(`Lietotnes versija ${String(stdout).trim()} ≠ ${manifest.version}`);
  const script = path.join(dir, 'nomainit.sh');
  await fsp.writeFile(script, replaceScript(), { mode: 0o755 });
  const log = path.join(ud, 'atjauninajumi-lietotne.log');
  const s = loader.readState(ud);
  s.appPending = { version: manifest.version, at: new Date().toISOString() };
  loader.writeState(ud, s);
  opts.spawn('/bin/bash', [script, String(opts.pid), app, dest, log]);
  return { pending: true, dest, version: manifest.version };
}

module.exports = {
  REPO, API_LATEST, RELEASES_URL, ALLOWED_HOSTS, MANIFEST, CODE_ENTRIES,
  cmp, validVersion, signedText, verifySig, sign, generateKeys, publicOf, builtinKey,
  parseManifest, decide, checkUrl, fetchLatest, check, download, codeEntries, buildCodeZip, installCode, installApp, prune, appBundleOf, replaceScript,
};
