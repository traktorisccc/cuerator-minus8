#!/usr/bin/env node
'use strict';
// Cuerator 0.9.6 (ideja 11): jaunas versijas publicēšana GitHub Releases — viena komanda uz -8 Mac.
//
//   npm run release:key                     vienreiz: izveido atslēgu pāri (privātā → ~/.cuerator/release-key.pem, chmod 600;
//                                           publiskā → core/update-key.js). Pēc tam — npm run dist (.dmg ar atslēgu).
//   npm run release                         testi → koda pakete → paraksts → latest.json → gh release create v<versija>
//   npm run release -- --app                + visa lietotne (npm run dist → Cuerator.app zip + .dmg); minApp = šī versija
//   npm run release -- --dry                visu sagatavo dist/release/<versija>/, bet nepublicē
//   … --notes "teksts" | --notes-file f.md  "Kas jauns" (citādi relizes/<versija>.md)
//   … --skip-tests                          bez npm test (nav ieteicams)
//
// Privātā atslēga nekad neiet repozitorijā un neatstāj Mac. Ceļu var mainīt ar CUERATOR_RELEASE_KEY.
// Vajag: gh (GitHub CLI) ar "gh auth login" — tikai publicēšanai (ne --dry).

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync, spawnSync } = require('child_process');
const U = require('../core/update');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const KEY = process.env.CUERATOR_RELEASE_KEY || path.join(os.homedir(), '.cuerator', 'release-key.pem');
const KEYFILE_JS = path.join(ROOT, 'core', 'update-key.js');

function die(msg) { console.error(`\nKĻŪDA: ${msg}\n`); process.exit(1); }
function sh(cmd, a, o = {}) { return execFileSync(cmd, a, { cwd: ROOT, stdio: o.capture ? 'pipe' : 'inherit', encoding: 'utf8', ...o }); }
const sha256 = (buf) => require('crypto').createHash('sha256').update(buf).digest('hex');

function writeKeyJs(pub) {
  const src = fs.readFileSync(KEYFILE_JS, 'utf8').replace(/PUBLIC_KEY:\s*(null|'[^']*')/, `PUBLIC_KEY: '${pub}'`);
  fs.writeFileSync(KEYFILE_JS, src);
}

function keygen() {
  if (fs.existsSync(KEY) && !flag('--force')) {
    const pub = U.publicOf(fs.readFileSync(KEY, 'utf8'));
    console.log(`Atslēga jau ir: ${KEY}\nPubliskā: ${pub}`);
    if (U.builtinKey() !== pub) { writeKeyJs(pub); console.log('core/update-key.js atjaunināts ar šo publisko atslēgu.'); }
    return;
  }
  const k = U.generateKeys();
  fs.mkdirSync(path.dirname(KEY), { recursive: true, mode: 0o700 });
  fs.writeFileSync(KEY, k.privatePem, { mode: 0o600 });
  fs.chmodSync(KEY, 0o600);
  writeKeyJs(k.publicB64);
  console.log(`Privātā atslēga: ${KEY} (tikai šajā Mac; nekur nesūti, nekur nekopē repozitorijā)`);
  console.log(`Publiskā atslēga (ierakstīta core/update-key.js — to drīkst rādīt visiem):\n  ${k.publicB64}`);
  console.log('\nTālāk: npm run dist → uzstādi jauno .dmg (tajā ir atslēga). Pasaki Claude, lai iekomitē core/update-key.js GitHub.');
  console.log('Rezerves kopija: saglabā release-key.pem drošā vietā (piem. paroļu pārvaldniekā). Pazaudējot — vajadzēs jaunu .dmg visiem.');
}

function notes(ver) {
  if (opt('--notes')) return opt('--notes');
  const f = opt('--notes-file') || path.join(ROOT, 'relizes', `${ver}.md`);
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim();
  die(`Nav "Kas jauns": ieraksti relizes/${ver}.md vai --notes "…"`);
}

function checkGh() {
  const v = spawnSync('gh', ['--version'], { encoding: 'utf8' });
  if (v.error || v.status !== 0) die('Nav GitHub CLI (gh). Uzstādi: brew install gh  (vai https://cli.github.com), tad: gh auth login');
  const a = spawnSync('gh', ['auth', 'status'], { encoding: 'utf8' });
  if (a.status !== 0) die('gh nav pieslēgts GitHub. Palaid: gh auth login  (GitHub.com → HTTPS → Login with a web browser)');
  const t = spawnSync('gh', ['release', 'view', `v${pkgVersion()}`, '--repo', U.REPO], { encoding: 'utf8' });
  if (t.status === 0) die(`Relīze v${pkgVersion()} jau ir. Palielini versiju package.json (piem. ${pkgVersion()}.1).`);
}

const pkgFile = path.join(ROOT, 'package.json');
const readPkg = () => JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
const pkgVersion = () => readPkg().version;

async function release() {
  const appToo = flag('--app');
  const dry = flag('--dry');
  if (!fs.existsSync(KEY)) die(`Nav privātās atslēgas ${KEY}. Vispirms: npm run release:key`);
  const priv = fs.readFileSync(KEY, 'utf8');
  const pub = U.publicOf(priv);
  if (U.builtinKey() !== pub) die('core/update-key.js publiskā atslēga neatbilst tavai privātajai atslēgai. Palaid: npm run release:key');
  if ((fs.statSync(KEY).mode & 0o077) !== 0) { fs.chmodSync(KEY, 0o600); console.log('(atslēgas faila tiesības salabotas uz 600)'); }

  const pkg = readPkg();
  const ver = pkg.version;
  if (!U.validVersion(ver)) die(`Nederīga versija package.json: ${ver}`);
  if (appToo && (!pkg.cuerator || pkg.cuerator.minApp !== ver)) {
    pkg.cuerator = { ...(pkg.cuerator || {}), minApp: ver };
    fs.writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);
    console.log(`package.json: cuerator.minApp → ${ver} (visa lietotne; vecākām lietotnēm šis kods neder). Iekomitē GitHub.`);
  }
  const minApp = (readPkg().cuerator && readPkg().cuerator.minApp) || null;
  const text = notes(ver);
  if (!dry) checkGh();

  if (!flag('--skip-tests')) { console.log('\n=== testi ==='); sh('npm', ['test']); }

  const out = path.join(ROOT, 'dist', 'release', ver);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const base = `https://github.com/${U.REPO}/releases/download/v${ver}`;
  const m = { version: ver, minApp, notes: text, date: new Date().toISOString().slice(0, 10), code: null, app: null };
  const files = [];

  console.log('\n=== koda pakete ===');
  const codeName = `cuerator-code-${ver}.zip`;
  const codeBuf = await U.buildCodeZip(ROOT);
  fs.writeFileSync(path.join(out, codeName), codeBuf);
  m.code = { url: `${base}/${codeName}`, sha256: sha256(codeBuf), size: codeBuf.length, sig: null };
  files.push(path.join(out, codeName));
  console.log(`${codeName}: ${(codeBuf.length / 1e6).toFixed(2)} MB`);

  if (appToo) {
    if (process.platform !== 'darwin') die('--app tikai uz macOS (npm run dist)');
    console.log('\n=== visa lietotne (npm run dist) ===');
    sh('npm', ['run', 'dist']);
    const app = path.join(ROOT, 'dist', 'build', 'mac-arm64', 'Cuerator.app');
    if (!fs.existsSync(app)) die(`Nav ${app}`);
    const appName = `cuerator-app-${ver}.zip`;
    sh('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, path.join(out, appName)]);
    const h = require('crypto').createHash('sha256');
    const fd = fs.openSync(path.join(out, appName), 'r');
    const buf = Buffer.alloc(1 << 20);
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
    fs.closeSync(fd);
    m.app = { url: `${base}/${appName}`, sha256: h.digest('hex'), size: fs.statSync(path.join(out, appName)).size, sig: null };
    files.push(path.join(out, appName));
    const dmg = path.join(ROOT, 'dist', `Cuerator-${ver}.dmg`);
    if (fs.existsSync(dmg)) files.push(dmg);
    console.log(`${appName}: ${(m.app.size / 1e6).toFixed(0)} MB`);
  }

  m.code.sig = U.sign(U.signedText('code', m, m.code), priv);
  if (m.app) m.app.sig = U.sign(U.signedText('app', m, m.app), priv);
  // paškontrole: tas pats, ko pārbaudīs rīks
  U.parseManifest(m);
  if (!U.verifySig(U.signedText('code', m, m.code), m.code.sig, U.builtinKey())) die('Paraksta paškontrole neizdevās');
  fs.writeFileSync(path.join(out, U.MANIFEST), `${JSON.stringify(m, null, 2)}\n`);
  fs.writeFileSync(path.join(out, 'notes.md'), `${text}\n`);
  files.unshift(path.join(out, U.MANIFEST));
  console.log(`\nSagatavots: ${path.relative(ROOT, out)}/ (${files.map((f) => path.basename(f)).join(', ')})`);

  if (dry) { console.log('--dry: nepublicēts.'); return; }
  console.log('\n=== GitHub ===');
  sh('gh', ['release', 'create', `v${ver}`, '--repo', U.REPO, '--target', 'main', '--title', `Cuerator ${ver}`, '--notes-file', path.join(out, 'notes.md'), ...files]);
  console.log(`\nPublicēts: ${U.RELEASES_URL}/tag/v${ver}\nRīkā: Iestatījumi → Atjauninājumi → Pārbaudīt → Atjaunot.`);
}

if (flag('--keygen')) keygen();
else release().catch((e) => die(e.message));
