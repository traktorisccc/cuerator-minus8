'use strict';
// 0.9.6 (ideja 11): atjauninātājs — zip, manifests, paraksts, versijas, minApp, lejupielāde no lokāla "GitHub",
// koda paketes uzlikšana, ielādētāja izvēle un atgriešanās. Palaišana: node --test test/

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const zip = require('../core/zip');
const U = require('../core/update');
const L = require('../loader');

const ROOT = path.join(__dirname, '..');
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), `cuerator-upd-${p}-`));

test('0.9.6 zip: raksta un lasa (deflate + store), CRC, atsakās no .. un saitēm', async () => {
  const big = Buffer.from('a'.repeat(5000));
  const buf = zip.write([{ name: 'main.js', data: Buffer.from('x') }, { name: 'core/a.js', data: big }, { name: 'bin/run', data: Buffer.from('#!/bin/sh'), mode: 0o755 }]);
  const items = zip.read(buf);
  assert.deepEqual(items.map((x) => x.name), ['bin/run', 'core/a.js', 'main.js']);
  assert.equal(items.find((x) => x.name === 'core/a.js').data.toString(), big.toString());
  assert.equal(items.find((x) => x.name === 'bin/run').mode, 0o755);
  // vienāds saturs → vienāds zip (atkārtojama būve)
  assert.ok(zip.write([{ name: 'main.js', data: Buffer.from('x') }]).equals(zip.write([{ name: 'main.js', data: Buffer.from('x') }])));
  const dir = tmp('zip');
  assert.equal(await zip.extractTo(buf, path.join(dir, 'out')), 3);
  assert.equal(fs.readFileSync(path.join(dir, 'out', 'main.js'), 'utf8'), 'x');
  assert.throws(() => zip.write([{ name: '../evil', data: Buffer.from('x') }]) && zip.read(zip.write([{ name: '../evil', data: Buffer.from('x') }])), /Nederīgs ceļš/);
  // bojāts saturs → kļūda
  const bad = Buffer.from(buf);
  bad[40] ^= 0xff;
  assert.throws(() => zip.read(bad));
  // simboliskā saite (Unix mode 0120000) → atsakās
  const sl = zip.write([{ name: 'link', data: Buffer.from('/etc/passwd') }]);
  const cd = sl.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  sl.writeUInt32LE(((0o120777) << 16) >>> 0, cd + 38);
  assert.throws(() => zip.read(sl), /saite/);
});

test('0.9.6 versijas, manifests, decide (code / app / too-old / none)', () => {
  assert.equal(U.cmp('0.9.6', '0.9.6.1'), -1);
  assert.equal(U.cmp('0.9.10', '0.9.9'), 1);
  assert.equal(U.cmp('1.0', '1.0.0'), 0);
  assert.ok(U.validVersion('0.9.6.1') && !U.validVersion('0.9.6-beta') && !U.validVersion('v0.9.6'));
  const part = { url: 'https://github.com/x', sha256: 'a'.repeat(64), sig: 'x' };
  const m = U.parseManifest({ version: '0.9.7', minApp: '0.9.6', notes: 'n', code: part, app: null });
  assert.equal(U.decide(m, { codeVersion: '0.9.6', appVersion: '0.9.6' }).kind, 'code');
  assert.equal(U.decide(m, { codeVersion: '0.9.7', appVersion: '0.9.6' }).kind, 'none');
  assert.equal(U.decide(m, { codeVersion: '0.9.8', appVersion: '0.9.6' }).kind, 'none');
  const m2 = U.parseManifest({ version: '0.9.8', minApp: '0.9.8', code: part, app: part });
  assert.equal(U.decide(m2, { codeVersion: '0.9.7', appVersion: '0.9.6' }).kind, 'app');
  const m3 = U.parseManifest({ version: '0.9.8', minApp: '0.9.8', code: part, app: null });
  assert.equal(U.decide(m3, { codeVersion: '0.9.7', appVersion: '0.9.6' }).kind, 'too-old');
  assert.throws(() => U.parseManifest({ version: 'x', code: part }), /versija/);
  assert.throws(() => U.parseManifest({ version: '1.0', code: { ...part, sha256: 'zz' } }), /code/);
  assert.throws(() => U.parseManifest({ version: '1.0' }), /paketes/);
});

test('0.9.6 adreses: tikai HTTPS un GitHub', () => {
  assert.ok(U.checkUrl('https://api.github.com/repos/x'));
  assert.ok(U.checkUrl('https://release-assets.githubusercontent.com/a'));
  assert.throws(() => U.checkUrl('http://github.com/x'), /HTTPS/);
  assert.throws(() => U.checkUrl('https://evil.example.com/x'), /nav atļauta/);
  assert.throws(() => U.checkUrl('https://github.com.evil.com/x'), /nav atļauta/);
});

test('0.9.6 paraksts: derīgs / viltots / cita versija / cits veids / cita atslēga', () => {
  const k = U.generateKeys();
  assert.equal(U.publicOf(k.privatePem), k.publicB64);
  const m = { version: '0.9.7', minApp: '0.9.6' };
  const p = { sha256: 'b'.repeat(64) };
  const sig = U.sign(U.signedText('code', m, p), k.privatePem);
  assert.ok(U.verifySig(U.signedText('code', m, p), sig, k.publicB64));
  assert.ok(!U.verifySig(U.signedText('app', m, p), sig, k.publicB64), 'cits veids');
  assert.ok(!U.verifySig(U.signedText('code', { ...m, version: '0.9.8' }, p), sig, k.publicB64), 'cita versija');
  assert.ok(!U.verifySig(U.signedText('code', { ...m, minApp: '0.1' }, p), sig, k.publicB64), 'cits minApp');
  assert.ok(!U.verifySig(U.signedText('code', m, { sha256: 'c'.repeat(64) }), sig, k.publicB64), 'cits fails');
  assert.ok(!U.verifySig(U.signedText('code', m, p), sig, U.generateKeys().publicB64), 'cita atslēga');
  assert.ok(!U.verifySig(U.signedText('code', m, p), 'AAAA', k.publicB64));
  assert.ok(!U.verifySig(U.signedText('code', m, p), sig, null), 'bez atslēgas');
});

test('0.9.6 koda pakete: tikai kods (bez node_modules, test, scripts, .git)', async () => {
  const items = await U.codeEntries(ROOT);
  const names = items.map((x) => x.name);
  for (const r of ['main.js', 'loader.js', 'preload.js', 'package.json', 'core/update.js', 'renderer/index.html', 'web/api.php', 'ae-scripts/4_Comments_to_AE_Cuerator_script.jsx', 'vendor']) {
    assert.ok(names.some((n) => n === r || n.startsWith(`${r}/`)), r);
  }
  assert.ok(!names.some((n) => /node_modules|^test\/|^scripts\/|^\.git|DS_Store|^launcher\//.test(n)), names.filter((n) => /node_modules|^test\//.test(n)).join());
  const buf = zip.write(items);
  assert.ok(buf.length < 8e6, `koda pakete ${buf.length}`);
});

/** Lokāls "GitHub": /repos/…/releases/latest → assets; /dl/<fails>. */
function fakeGithub(files) {
  const srv = http.createServer((req, res) => {
    const port = srv.address().port;
    if (req.url === '/api/latest') {
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ tag_name: 'v0.9.7', html_url: `http://localhost:${port}/rel`, assets: Object.keys(files).map((n) => ({ name: n, browser_download_url: `http://localhost:${port}/dl/${n}` })) }));
    }
    const m = req.url.match(/^\/dl\/(.+)$/);
    if (m && files[m[1]]) { res.setHeader('Content-Length', files[m[1]].length); return res.end(files[m[1]]); }
    res.statusCode = 404; res.end('{}');
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

async function makeRelease(version, { minApp = '0.9.6', key, tamper = null, pkgVersion = version } = {}) {
  const items = (await U.codeEntries(ROOT)).map((x) => (x.name === 'package.json'
    ? { ...x, data: Buffer.from(JSON.stringify({ ...JSON.parse(x.data), version: pkgVersion, cuerator: { minApp } })) } : x));
  let code = zip.write(items);
  const m = { version, minApp, notes: `Kas jauns ${version}`, code: { url: '', sha256: require('crypto').createHash('sha256').update(code).digest('hex'), size: code.length, sig: '' }, app: null };
  m.code.sig = U.sign(U.signedText('code', m, m.code), key.privatePem);
  if (tamper === 'zip') { code = Buffer.from(code); code[code.length - 30] ^= 1; }
  if (tamper === 'sig') m.code.sig = U.sign(U.signedText('code', m, m.code), U.generateKeys().privatePem);
  return { m, code };
}

test('0.9.6 pārbaude + lejupielāde + uzlikšana no lokāla "GitHub"; viltots / mainīts → neinstalē', async () => {
  const key = U.generateKeys();
  const ud = tmp('ud');
  for (const tamper of [null, 'zip', 'sig']) {
    const { m, code } = await makeRelease('0.9.7', { key, tamper });
    const files = { 'cuerator-code-0.9.7.zip': code };
    const srv = await fakeGithub(files);
    const port = srv.address().port;
    m.code.url = `http://localhost:${port}/dl/cuerator-code-0.9.7.zip`;
    files['latest.json'] = Buffer.from(JSON.stringify(m));
    const opts = { fetch, api: `http://localhost:${port}/api/latest`, allowedHosts: ['localhost', '127.0.0.1'], allowHttp: true, codeVersion: '0.9.6', appVersion: '0.9.6', userData: ud, publicKey: key.publicB64 };
    try {
      const st = await U.check(opts);
      assert.equal(st.status, 'code');
      assert.equal(st.manifest.notes, 'Kas jauns 0.9.7');
      let prog = 0;
      if (!tamper) {
        const r = await U.installCode(st.manifest, { ...opts, onProgress: (g) => { prog = g; } });
        assert.equal(r.version, '0.9.7');
        assert.ok(prog > 0);
        assert.equal(JSON.parse(fs.readFileSync(path.join(ud, 'app-0.9.7', 'package.json'), 'utf8')).version, '0.9.7');
        assert.ok(fs.existsSync(path.join(ud, 'app-0.9.7', 'core', 'update.js')));
        assert.ok(!fs.readdirSync(ud).some((n) => n.includes('.tmp-')), 'pagaidu mapes notīrītas');
        // cits hosts (nav atļauts) → kļūda pirms lejupielādes
        await assert.rejects(U.check({ ...opts, allowedHosts: ['api.github.com'] }), /nav atļauta/);
        await assert.rejects(U.installCode(st.manifest, { ...opts, publicKey: null }), /publiskās atslēgas/);
      } else {
        fs.rmSync(path.join(ud, 'app-0.9.7'), { recursive: true, force: true });
        await assert.rejects(U.installCode(st.manifest, opts), tamper === 'zip' ? /SHA-256/ : /paraksts/);
        assert.ok(!fs.existsSync(path.join(ud, 'app-0.9.7')), 'nekas nav uzlikts');
        assert.deepEqual(fs.readdirSync(path.join(ud, 'atjauninajumi-tmp')), [], 'lejupielāde izdzēsta');
      }
    } finally { srv.close(); }
  }
  // vēl nav nevienas relīzes (404) → "none", nevis kļūda
  const srv404 = await fakeGithub({});
  try {
    const st = await U.check({ fetch, api: `http://localhost:${srv404.address().port}/nav`, allowedHosts: ['localhost'], allowHttp: true, codeVersion: '0.9.6', appVersion: '0.9.6' });
    assert.equal(st.status, 'none');
    assert.equal(st.noRelease, true);
  } finally { srv404.close(); }
  // bez interneta → kļūda (main.js pārbaudē pie palaišanas to klusē)
  await assert.rejects(U.check({ fetch, api: 'http://localhost:9/api/latest', allowedHosts: ['localhost'], allowHttp: true, codeVersion: '0.9.6', appVersion: '0.9.6' }));
});

test('0.9.6 paketes versija neatbilst manifestam → neinstalē', async () => {
  const key = U.generateKeys();
  const ud = tmp('ud2');
  const { m, code } = await makeRelease('0.9.7', { key, pkgVersion: '0.9.9' });
  const files = { 'c.zip': code };
  const srv = await fakeGithub(files);
  try {
    m.code.url = `http://localhost:${srv.address().port}/dl/c.zip`;
    await assert.rejects(U.installCode(U.parseManifest(m), { fetch, allowedHosts: ['localhost'], allowHttp: true, userData: ud, publicKey: key.publicB64 }), /0\.9\.9/);
    assert.ok(!fs.existsSync(path.join(ud, 'app-0.9.7')));
  } finally { srv.close(); }
});

/** Ielādētājam: koda mape userData/app-<v> ar package.json (+ main.js). */
function fakeCode(ud, v, { minApp = '0.9.6', main = true, pkgV = v } = {}) {
  const d = path.join(ud, `app-${v}`);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ version: pkgV, cuerator: { minApp } }));
  if (main) fs.writeFileSync(path.join(d, 'main.js'), '');
  return d;
}

test('0.9.6 ielādētājs: izvēle (jaunākā derīgā), minApp, pārbaudes režīms, atgriešanās, sliktās', () => {
  const ud = tmp('ld');
  const B = '/builtin';
  const pick = (state) => L.pick({ userData: ud, builtinDir: B, builtinVersion: '0.9.6', state, now: 't' });
  // nekā nav → iebūvētais
  let r = pick(L.readState(ud));
  assert.equal(r.dir, B);
  fakeCode(ud, '0.9.5'); // vecāka par lietotni — ignorē
  fakeCode(ud, '0.9.7');
  fakeCode(ud, '0.9.8', { minApp: '0.9.8' }); // vajag jaunāku lietotni
  fakeCode(ud, '0.9.9', { main: false }); // nepilnīga
  fakeCode(ud, '0.9.10', { pkgV: '0.9.1' }); // versija neatbilst mapei
  assert.deepEqual(L.candidates(ud, '0.9.6').map((c) => c.version), ['0.9.7']);
  // 1. starts ar 0.9.7 → pārbaudes režīms
  r = pick(L.readState(ud));
  assert.equal(r.version, '0.9.7');
  assert.equal(r.trial, true);
  L.writeState(ud, r.state);
  // saskarne ielādējās → apstiprināts (to dara confirm() main.js) → nākamreiz bez pārbaudes
  const s = L.readState(ud); s.ok = '0.9.7'; s.trial = null; L.writeState(ud, s);
  r = pick(L.readState(ud));
  assert.equal(r.version, '0.9.7');
  assert.equal(r.trial, false);
  // jauna 0.9.11 — pārbaudē NEsasniedz "gatavs" → nākamajā startā slikta, atpakaļ uz 0.9.7
  fakeCode(ud, '0.9.11');
  r = pick(L.readState(ud));
  assert.equal(r.version, '0.9.11');
  assert.equal(r.trial, true);
  L.writeState(ud, r.state);
  r = pick(L.readState(ud));
  assert.equal(r.version, '0.9.7');
  assert.deepEqual(r.failed, ['0.9.11']);
  assert.ok(r.state.bad.includes('0.9.11'));
  L.writeState(ud, r.state);
  // slikto vairs nemēģina
  r = pick(L.readState(ud));
  assert.equal(r.version, '0.9.7');
  assert.deepEqual(r.failed, []);
  // ja arī 0.9.7 kļūst slikta → iebūvētais
  const s2 = L.readState(ud); s2.bad.push('0.9.7'); L.writeState(ud, s2);
  r = pick(L.readState(ud));
  assert.equal(r.dir, B);
  assert.equal(r.state.trial, null);
});

test('0.9.6 ielādētājs: pirmā versija pārbaudē neizdodas, nav iepriekšējās → iebūvētais + node_modules saite', () => {
  const ud = tmp('ld2');
  fakeCode(ud, '0.9.7');
  let r = L.pick({ userData: ud, builtinDir: '/b', builtinVersion: '0.9.6', state: L.readState(ud) });
  L.writeState(ud, r.state);
  r = L.pick({ userData: ud, builtinDir: '/b', builtinVersion: '0.9.6', state: L.readState(ud) });
  assert.equal(r.dir, '/b');
  assert.deepEqual(r.failed, ['0.9.7']);
  // uzliekot no jauna (installCode) slikto atzīmi noņem — sk. update.installCode; te — saite uz lietotnes node_modules
  const b = tmp('builtin');
  fs.mkdirSync(path.join(b, 'node_modules'));
  const code = fakeCode(ud, '0.9.8');
  L.linkModules(code, b);
  assert.equal(fs.readlinkSync(path.join(code, 'node_modules')), path.join(b, 'node_modules'));
  const b2 = tmp('builtin2'); // lietotne pārvietota → saite atjaunota
  L.linkModules(code, b2);
  assert.equal(fs.readlinkSync(path.join(code, 'node_modules')), path.join(b2, 'node_modules'));
});

test('0.9.6 vecās koda paketes: paliek 2 jaunākās', async () => {
  const ud = tmp('pr');
  for (const v of ['0.9.7', '0.9.8', '0.9.10', '0.9.9']) fakeCode(ud, v);
  const removed = await U.prune(ud);
  assert.deepEqual(removed.sort(), ['app-0.9.7', 'app-0.9.8']);
  assert.deepEqual(fs.readdirSync(ud).sort(), ['app-0.9.10', 'app-0.9.9']);
});

test('0.9.6 visa lietotne: .app ceļš un nomaiņas skripts', () => {
  assert.equal(U.appBundleOf('/Applications/Cuerator.app/Contents/MacOS/Cuerator'), '/Applications/Cuerator.app');
  assert.equal(U.appBundleOf('/usr/bin/electron'), null);
  const sh = U.replaceScript();
  assert.match(sh, /kill -0 "\$PID"/);
  assert.match(sh, /mv "\$OLD" "\$DEST"/, 'neizdodoties — vecais atpakaļ');
  assert.match(sh, /open "\$DEST"/);
});

test('0.9.6 relīzes skripts: --dry ar pagaidu atslēgu → latest.json, ko rīks pieņem', async () => {
  const { execFileSync } = require('child_process');
  const home = tmp('home');
  const keyFile = path.join(home, 'k.pem');
  const k = U.generateKeys();
  fs.writeFileSync(keyFile, k.privatePem, { mode: 0o600 });
  // relīzes skripts prasa, lai core/update-key.js atbilst atslēgai → strādā pagaidu kopijā
  const copy = tmp('app');
  for (const e of [...U.CODE_ENTRIES, 'scripts']) if (fs.existsSync(path.join(ROOT, e))) fs.cpSync(path.join(ROOT, e), path.join(copy, e), { recursive: true });
  fs.writeFileSync(path.join(copy, 'core', 'update-key.js'), `module.exports = { PUBLIC_KEY: '${k.publicB64}' };\n`);
  execFileSync(process.execPath, [path.join(copy, 'scripts', 'release.js'), '--dry', '--skip-tests', '--notes', 'Tests'], { env: { ...process.env, CUERATOR_RELEASE_KEY: keyFile }, cwd: copy, stdio: 'pipe' });
  const ver = JSON.parse(fs.readFileSync(path.join(copy, 'package.json'), 'utf8')).version;
  const out = path.join(copy, 'dist', 'release', ver);
  const m = U.parseManifest(JSON.parse(fs.readFileSync(path.join(out, 'latest.json'), 'utf8')));
  assert.equal(m.version, ver);
  assert.equal(m.notes, 'Tests');
  assert.match(m.code.url, new RegExp(`^https://github.com/${U.REPO}/releases/download/v${ver}/cuerator-code-${ver}.zip$`));
  const buf = fs.readFileSync(path.join(out, `cuerator-code-${ver}.zip`));
  assert.equal(require('crypto').createHash('sha256').update(buf).digest('hex'), m.code.sha256);
  assert.ok(U.verifySig(U.signedText('code', m, m.code), m.code.sig, k.publicB64));
  assert.ok(zip.read(buf).some((x) => x.name === 'loader.js'));
});

test('0.9.6 ielādētājs boot(): palaiž jauno kodu ar lietotnes node_modules; ja tas neielādējas — tajā pašā startā iebūvētais', () => {
  const { execFileSync } = require('child_process');
  const b = tmp('boot-b');
  const ud = tmp('boot-ud');
  fs.copyFileSync(path.join(ROOT, 'loader.js'), path.join(b, 'loader.js'));
  fs.writeFileSync(path.join(b, 'package.json'), JSON.stringify({ version: '0.9.6' }));
  fs.writeFileSync(path.join(b, 'main.js'), "global.RAN = 'builtin';");
  fs.mkdirSync(path.join(b, 'node_modules', 'lietotnes-modulis'), { recursive: true });
  fs.writeFileSync(path.join(b, 'node_modules', 'lietotnes-modulis', 'index.js'), "module.exports = 'no lietotnes';");
  // "electron" imitācija: app.isPackaged, getPath('userData')
  const mock = path.join(b, 'electron-mock.js');
  fs.writeFileSync(mock, `module.exports = { app: { isPackaged: true, getPath: () => ${JSON.stringify(ud)} } };`);
  const run = () => JSON.parse(execFileSync(process.execPath, ['-e', `
    const Module = require('module'); const orig = Module._resolveFilename;
    Module._resolveFilename = function (r, ...a) { return r === 'electron' ? ${JSON.stringify(mock)} : orig.call(this, r, ...a); };
    process.argv[1] = ${JSON.stringify(path.join(b, 'loader.js'))};
    const m = new Module(${JSON.stringify(path.join(b, 'loader.js'))}, null); m.filename = ${JSON.stringify(path.join(b, 'loader.js'))}; m.paths = Module._nodeModulePaths(${JSON.stringify(b)});
    process.mainModule = m; require.main = m;
    m.load(m.filename);
    const L = global.__cuerator_loader;
    console.log(JSON.stringify({ ran: global.RAN, mod: global.MOD || null, code: L.codeVersion, trial: L.trial }));
  `], { encoding: 'utf8' }).trim().split('\n').pop());
  // bez atjauninājuma → iebūvētais
  assert.deepEqual(run(), { ran: 'builtin', mod: null, code: '0.9.6', trial: false });
  // derīga koda pakete → tā, pārbaudes režīmā; node_modules no lietotnes
  const d = fakeCode(ud, '0.9.7');
  fs.writeFileSync(path.join(d, 'main.js'), "global.RAN = 'app-0.9.7'; global.MOD = require('lietotnes-modulis');");
  assert.deepEqual(run(), { ran: 'app-0.9.7', mod: 'no lietotnes', code: '0.9.7', trial: true });
  // bojāta jaunāka pakete (sintakses kļūda) → tajā pašā startā iebūvētais + paziņojums, 0.9.8 atzīmēta kā slikta
  const d8 = fakeCode(ud, '0.9.8');
  fs.writeFileSync(path.join(d8, 'main.js'), 'this is not javascript (');
  // (0.9.7 netika apstiprināta, bet nav arī atzīmēta kā slikta — nākamajā startā to mēģinās vēlreiz)
  const r = run();
  assert.equal(r.ran, 'builtin');
  assert.equal(r.code, '0.9.6');
  const st = L.readState(ud);
  assert.ok(st.bad.includes('0.9.8'));
  assert.match(st.notice.text, /0\.9\.8 neielādējās/);
});
