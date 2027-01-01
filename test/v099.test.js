'use strict';
// 0.9.9: publicēšanas rezultāts pareizajā projektā (K7), ielādes sargs (K8), "renderē no jauna" (21), 6. skripts (18), panelis (19).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const P = require('../core/project');
const ops = require('../core/ops');
const names = require('../core/names');
const publish = require('../core/publish');
const { scan } = require('../core/scan');
const { parseSetlist } = require('../core/setlist');

const APP = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(APP, rel), 'utf8');
async function project(list = '1. Saule') {
  const d = P.defaults({ title: 'Tests' });
  await ops.applySetlist(null, d, parseSetlist(list));
  const { root, data } = await ops.createProject(fs.mkdtempSync(path.join(os.tmpdir(), 'cuerator99-')), d);
  return { root, data, id: Object.fromEntries(Object.entries(data.cues).map(([k, c]) => [c.shortName, k])) };
}
const put = (root, rel, mtime) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, rel); if (mtime) fs.utimesSync(f, mtime / 1000, mtime / 1000); };

test('K7: publicēšanas rezultāts nonāk tā projekta failā, no kura publicēts; parole — kāda tagad ir', async () => {
  const a = await project();
  a.data.publish = { password: 'jauna' };
  await P.save(a.root, a.data);
  await publish.saveResult(a.root, { key: 'k', url: 'https://x/y/', password: null, lastPassword: null, versions: { c: { build: 2 } }, links: true });
  const { data } = await P.load(a.root);
  assert.equal(data.publish.url, 'https://x/y/');
  assert.equal(data.publish.password, 'jauna');
  assert.equal(data.publish.links, true);
});

test('K8: ielādes josla — tikai, kamēr lapa nav uzzīmēta', () => {
  const run = (children) => {
    const on = {};
    const body = { appendChild: () => { body.bar = true; } };
    const el = () => ({ style: {}, setAttribute() {}, appendChild() {} });
    const ctx = { document: { body, getElementById: () => ({ children: { length: children } }), createElement: el, addEventListener() {} }, navigator: { userAgent: 'iPhone' }, location: { origin: 'https://x' }, setTimeout() {}, TypeError, ReferenceError, SyntaxError, String };
    ctx.window = { addEventListener: (t, f) => { on[t] = f; } };
    vm.runInNewContext(publish.LOAD_GUARD.replace(/<\/?script>/g, ''), ctx);
    return { on, ctx, body };
  };
  for (const [children, want] of [[3, false], [0, true]]) {
    const r = run(children);
    r.on.unhandledrejection({ reason: new r.ctx.TypeError('el.requestFullscreen is not a function') });
    r.on.error({ target: r.ctx.window, message: 'x', filename: 'https://x/a.js' });
    assert.equal(!!r.body.bar, want, `elementi lapā: ${children}`);
  }
  // neielādēts skripts ir ielādes kļūda arī vēlāk
  const r = run(3);
  r.on.error({ target: { tagName: 'SCRIPT' } });
  assert.equal(!!r.body.bar, true);
});

test('21: pēc "↻ Mapping" vecākie renderi — "renderē no jauna"; pazūd pēc jauna rendera vai "Nav vajadzīgs"', async () => {
  const { root, data, id } = await project('1. Saule\n2. Jūra');
  const t = Date.now() - 1e6;
  put(root, 'RENDER/BUILD/Saule_build_v01.mp4', t - 5000);
  put(root, 'RENDER/STAGE/Saule_stage_v01.mp4', t - 5000);
  put(root, 'RENDER/SERVERIEM/Saule_server_v01.mov', t + 5000);
  fs.writeFileSync(path.join(P.toolDir(root), 'ae-mapping.json'), JSON.stringify({ cues: { [id.Saule]: { build: t, stage: t, server: t }, [id.Jura]: { build: t }, nav: { build: t } } }));
  let s = await scan(root, data);
  assert.deepEqual(s.cues[id.Saule].rerender, { at: t, keys: ['build', 'stage'] });
  assert.equal(s.cues[id.Jura].rerender, undefined, 'bez renderiem nav ko renderēt no jauna');
  put(root, 'RENDER/BUILD/Saule_build_v02.mp4', t + 5000);
  assert.deepEqual((await scan(root, data)).cues[id.Saule].rerender.keys, ['stage']);
  data.cues[id.Saule].rerenderOk = t;
  await P.save(root, data);
  s = await scan(root, (await P.load(root)).data);
  assert.equal(s.cues[id.Saule].rerender, undefined);
  fs.writeFileSync(path.join(P.toolDir(root), 'ae-mapping.json'), '{bojāts');
  await scan(root, data);
});

test('18: 6. AE skripta audio un nosaukumu likumi sakrīt ar rīku (core/names.js)', () => {
  const src = read('ae-scripts/6_Materials_to_AE_Cuerator_script.jsx');
  const part = src.slice(src.indexOf('    // ---- CEĻI ----'), src.indexOf('    // ---- KAS DISKĀ ----'));
  const ctx = {};
  vm.runInNewContext(`${part}; this.R = { nfc: nfc, plainKey: plainKey, audioRole: audioRole, audioVersion: audioVersion, activeAudio: activeAudio };`, ctx);
  const { R } = ctx;
  for (const t of ['Ceļš ā č ē ģ ī ķ ļ ņ š ū ž Ā Č Ģ', 'Õun über žąsis ėę å ș ñ']) assert.equal(R.nfc(t.normalize('NFD')), t.normalize('NFC'));
  for (const n of ['Saule_FINAL_mix3', 'Saule MINUS final', 'saule instrumental', 'Klikšķis klik', 'Saule 2024', 'demo_v2', 'Jūra (v12)', 'Saule 24-48', 'mix21', 'Saule5', 'LTC', 'Mixtape', 'Ceļš-v03', '01 Saule']) {
    assert.equal(R.plainKey(n), names.normKey(n), n);
    assert.equal(R.audioRole(n), names.audioSubrole(n) || '', n);
    assert.equal(R.audioVersion(n), names.audioVersion(n).version, n);
  }
  const f = (name, t = 1) => ({ audio: true, name, rel: `MATERIALI/S/audio/${name}`, file: { modified: new Date(t) } });
  const pick = (cue, ...l) => { const r = R.activeAudio(cue, l); return r && r.name; };
  assert.equal(pick({}, f('S minus v9.wav'), f('S.wav'), f('S master v1.wav'), f('S master v2.wav')), 'S master v2.wav');
  assert.equal(pick({}, f('S minus v9.wav'), f('S.wav')), 'S.wav');
  assert.equal(pick({}, f('click.wav'), f('demo.wav')), null);
  assert.equal(pick({ final: { 'audio-master': 'MATERIALI/S/audio/S master v1.wav' } }, f('S master v1.wav'), f('S master v2.wav')), 'S master v1.wav');
  assert.equal(pick({ pinnedFiles: { 'MATERIALI/S/audio/x.wav': { role: 'audio-master', version: 5 } } }, f('S master v2.wav'), f('x.wav')), 'x.wav');
  assert.equal(pick({}, f('a.wav', 1), f('b.wav', 2)), 'b.wav');
});

test('19: AE paneļa pogas, secība un skaidrojumi — tie paši, kas rīkā', () => {
  const panel = [...read('ae-panel/Cuerator.jsx').matchAll(/\{ step: (\d), label: "([^"]+)", tip: "([^"]+)" \}/g)].map((m) => [Number(m[1]), m[2], m[3]]);
  const tool = read('renderer/js/ae.js');
  const get = (n) => vm.runInNewContext(`(${tool.match(new RegExp(`export const ${n} = ([\\s\\S]*?);\\n`))[1]})`);
  assert.equal(panel.length, 6);
  assert.deepEqual(panel.map((x) => x[0]), [...get('AE_ORDER')]);
  for (const [n, label, tip] of panel) { assert.equal(get('AE_LABELS')[n], label); assert.equal(get('AE_TIPS')[n], tip); }
});

test('19: AE panelis — divas kolonnas, šaurā viena; bez projekta — skaidrs teksts', () => {
  const mk = (type) => { const c = { type, kids: [], size: { width: 400 }, layout: { n: 0, layout() { this.n++; }, resize() {} }, add(t, _b, text) { const k = mk(t); k.text = text; c.kids.push(k); return k; } }; return c; };
  class Panel {}
  const w = Object.assign(new Panel(), mk('panel'));
  w.add = (t, _b, text) => { const k = mk(t); k.text = text; w.kids.push(k); return k; };
  vm.runInNewContext(`(function () { ${read('ae-panel/Cuerator.jsx')} }).call(W)`, { W: w, Panel, app: { project: null }, Folder: class {}, Window: class {} });
  const rows = w.kids.slice(1);
  assert.equal(w.kids[0].kids[0].text, 'Nav Cuerator projekta');
  assert.deepEqual(rows.map((r) => r.kids.map((b) => b.text)), [['Mapping projekts', 'Šova projekts'], ['Materiāli → AE', '↻ Mapping'], ['Komentāri → AE', 'Renderēt iezīmētās']]);
  for (const b of rows.flatMap((r) => r.kids)) assert.ok(b.helpTip.split('\n').every((l) => l.length <= 60), b.helpTip);
  w.size.width = 200; w.onResize();
  assert.ok(rows.every((r) => r.orientation === 'column'));
  w.size.width = 400; w.onResize();
  assert.ok(rows.every((r) => r.orientation === 'row'));
});
