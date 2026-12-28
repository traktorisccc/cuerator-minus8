'use strict';
// 0.9.7: ekrāni (ideja 15) un audio ar oriģinālo nosaukumu (ideja 14).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('../core/project');
const S = require('../core/screens');
const names = require('../core/names');
const intake = require('../core/intake');
const ops = require('../core/ops');
const delivery = require('../core/delivery');
const { scan } = require('../core/scan');
const { parseSetlist } = require('../core/setlist');

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cuerator97-'));
async function project(list = '1. Saule\n2. Jūra\n3. Centrs') {
  const d = P.defaults({ title: 'Ekrāni' });
  d.tech.output = { width: 3840, height: 1080, source: '' };
  await ops.applySetlist(null, d, parseSetlist(list));
  const { root, data } = await ops.createProject(tmpDir(), d);
  const id = Object.fromEntries(Object.entries(data.cues).map(([k, c]) => [c.shortName, k]));
  return { root, data, id };
}
const put = (root, rel, body = rel) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); };
/** MAIN (server = build), LEFT (atsevišķs render mapping), "Centrs" (tāds pats nosaukums kā numuram). */
function withScreens(data) {
  data.tech.displays = [
    { id: 'e1', name: 'MAIN', fileName: 'MAIN', oldFileNames: [] },
    { id: 'e2', name: 'LEFT', fileName: 'LEFT', oldFileNames: ['UPPERLEFT'], output: { width: 1024, height: 768 }, serverMapping: 'compact', serverOutput: { width: 512, height: 384 } },
    { id: 'e3', name: 'Centrs', fileName: 'Centrs', oldFileNames: [], output: { width: 960, height: 1080 } },
  ];
  return P.normalize(data);
}

test('0.9.7 ekrāni: nosaukums failos un aizliegtās formas', () => {
  assert.equal(S.toFileName('Slice 1'), 'Slice_1');
  assert.equal(S.toFileName('Ekrāns Ā'), 'Ekrans_A');
  const D = [{ id: 'e1', name: 'MAIN', fileName: 'MAIN', oldFileNames: ['GALV'] }];
  for (const bad of ['', 'v2', 'LED_v2', 'alpha', 'LED_alpha', 'build', 'Stage_LED', '12', 'Ā', 'a b', 'main', 'galv']) assert.ok(S.checkFileName(bad, D, 'e2'), bad);
  for (const ok of ['LED', 'Slice_1', 'Main_Stage', 'UPPERLEFT', 'L1']) assert.equal(S.checkFileName(ok, D, 'e2'), null, ok);
  assert.equal(S.checkFileName('MAIN', D, 'e1'), null);
  for (const raw of ['v2', '12', 'alpha', 'build', 'Stage 1', 'LED v3']) assert.equal(S.checkFileName(S.toFileName(raw), [], 'x'), null, `${raw} → ${S.toFileName(raw)}`);
});

test('0.9.7 ekrāni: atpazīšana — ekrāns pēc lomas, tad variants; numurs tikai pirms lomas', () => {
  const cues = [{ id: 'a', shortName: 'Saule' }, { id: 'b', shortName: 'Centrs' }, { id: 'c', shortName: 'Saule_MAIN' }];
  const D = { tech: { displays: [{ id: 'e1', fileName: 'MAIN' }, { id: 'e2', fileName: 'Centrs' }, { id: 'e3', fileName: 'Slice_1' }, { id: 'e4', fileName: 'LED' }, { id: 'e5', fileName: 'LED_2' }], displaysRemoved: [{ id: 'e9', fileName: 'VECS' }] } };
  const K = S.known(D);
  const t = (f, cs = cues) => { const r = S.parseRender(f, cs, K); return [r.cueId, r.screen && r.screen.id, r.version, r.alpha]; };
  assert.deepEqual(t('Saule_build_Centrs_v2.mp4'), ['a', 'e2', 2, false]);
  assert.deepEqual(t('Saule_Centrs_v2.mp4'), ['a', 'e2', 2, false]);
  assert.deepEqual(t('Centrs_build_v2.mp4'), ['b', null, 2, false]);
  assert.deepEqual(t('Centrs_Centrs_v2.mp4'), ['b', 'e2', 2, false]);
  assert.deepEqual(t('Saule_Slice_1_v3.mp4'), ['a', 'e3', 3, false]);
  assert.deepEqual(t('Saule_Slice_1.mp4'), ['a', 'e3', 1, false]);
  assert.deepEqual(t('Saule_LED_2_v3.mp4'), ['a', 'e5', 3, false]);
  assert.deepEqual(t('Saule_LED_v2.mp4'), ['a', 'e4', 2, false]);
  assert.deepEqual(t('Saule_MAIN_v4.mp4', cues.slice(0, 2)), ['a', 'e1', 4, false]);
  assert.deepEqual(t('Saule_MAIN_build_v4.mp4'), ['c', null, 4, false]);
  assert.deepEqual(t('Saule_MAIN_MAIN_v4.mp4'), ['c', 'e1', 4, false]);
  assert.deepEqual(t('Saule_server_alpha_MAIN_v4.mov'), ['a', 'e1', 4, true]);
  assert.deepEqual(t('Saule_server_MAIN_alpha_v4.mov'), ['a', 'e1', 4, true]);
  assert.deepEqual(t('010_Saule_build_v7.mp4'), ['a', null, 7, false]);
  assert.deepEqual(t('Saule_VECS_v7.mp4'), ['a', 'e9', 7, false]);
  assert.equal(S.splitName('Saule_build_MAIN_V2', cues, K).variant, 'v2');
  // Bez ekrānu nosaukumiem — tieši tas pats, kas līdz 0.9.6
  for (const f of ['Saule_build_Centrs_v2.mp4', '010_Saule_server_alpha_v4.mov', 'nezinams.mp4', 'Saule_build.mp4']) {
    const { screen, ...r } = S.parseRender(f, cues, []);
    assert.deepEqual(r, names.parseRenderName(f, cues));
    assert.equal(screen, null);
  }
});

test('0.9.7 ekrāni: skenēšana — lomas pa ekrāniem, vecie faili pirmajam, agrākie nosaukumi, noņemts ekrāns', async () => {
  const { root, data, id } = await project();
  for (const f of ['BUILD/Saule_build_v3.mp4', 'BUILD/Saule_MAIN_v4.mp4', 'BUILD/Saule_build_LEFT_v4.mp4', 'BUILD/Saule_build_UPPERLEFT_v2.mp4', 'BUILD/Saule_Centrs_v3.mp4', 'STAGE/Saule_stage_v1.mp4',
    'SERVERIEM/Saule_MAIN_v4.mov', 'SERVERIEM/Saule_server_LEFT_v4.mov']) put(root, `RENDER/${f}`);
  const before = await scan(root, data);
  assert.deepEqual(Object.keys(before.cues[id.Saule].roles).sort(), ['build', 'server', 'stage'], 'viens ekrāns — tikai parastās lomas');
  let d = withScreens(data);
  let s = (await scan(root, d)).cues;
  const v = (k) => (s[id.Saule].roles[k] || []).map((f) => f.version);
  assert.deepEqual(v('build'), [4, 3]);
  assert.deepEqual(v('build@e2'), [4, 2]);
  assert.deepEqual(v('build@e3'), [3]);
  assert.deepEqual(v('stage'), [1]);
  assert.deepEqual(v('server'), [4]);
  assert.deepEqual(v('server@e2'), [4]);
  assert.equal(s[id.Saule].active['build@e3'].screenName, 'Centrs');
  assert.deepEqual(s[id.Centrs].roles, {}, 'ekrāns "Centrs" netraucē numuram "Centrs"');
  // zvaigznīte katram ekrānam sava
  d.cues[id.Saule].final['build@e2'] = 'RENDER/BUILD/Saule_build_UPPERLEFT_v2.mp4';
  s = (await scan(root, d)).cues;
  assert.equal(s[id.Saule].active['build@e2'].version, 2);
  assert.equal(s[id.Saule].active.build.version, 4);
  // noņemts ekrāns: tā faili nekļūst par pirmā ekrāna versijām
  d.tech.displaysRemoved = [d.tech.displays.pop()];
  d = P.normalize(d);
  s = (await scan(root, d)).cues;
  assert.equal(s[id.Saule].roles['build@e3'], undefined);
  assert.deepEqual(v('build'), [4, 3]);
  assert.deepEqual(s[id.Saule].removedScreenFiles.map((f) => f.name), ['Saule_Centrs_v3.mp4']);
});

test('0.9.7 ekrāni: project.json — vecs projekts nemainās, veco sarakstu nepārveido, bojāti ieraksti', () => {
  const old = P.defaults({ title: 'V' });
  old.tech.screens = [{ name: 'LED centrs', width: 1920, height: 1080 }];
  delete old.tech.displays; delete old.tech.displaysRemoved;
  const n = P.normalize(old);
  assert.deepEqual(n.tech.displays, []);
  assert.equal(n.tech.screens.length, 1);
  assert.equal(S.isMulti(n), false);
  assert.equal(S.list(n).length, 1);
  const bad = P.normalize({ ...old, tech: { ...old.tech, displays: [null, { name: 'Slice 1' }, { id: 'e1', name: 'B' }, 5] } });
  assert.deepEqual(bad.tech.displays.map((s) => [s.fileName, s.id]), [['Slice_1', 'e1'], ['B', 'e1_']]);
  const many = P.normalize({ ...old, tech: { ...old.tech, displays: Array.from({ length: 14 }, (_, i) => ({ id: `x${i}`, name: `S${i}` })) } });
  assert.equal(many.tech.displays.length, 10);
});

test('0.9.7 ekrāni: nodošana — rinda katram ekrānam, ★ vai lielākā versija, nosaukums, cue sheet, atsaukt, gala', async () => {
  const { root, data, id } = await project('1. Saule\n2. Jūra');
  const d = withScreens(data);
  d.tech.displays.pop();
  for (const f of ['Saule_MAIN_v4.mov', 'Saule_MAIN_v3.mov', 'Saule_server_LEFT_v4.mov', 'Saule_server_LEFT_v3.mov', 'Jura_MAIN_v2.mov', 'Jura_server_LEFT_v1.mov']) put(root, `RENDER/SERVERIEM/${f}`);
  d.cues[id.Saule].final['server@e2'] = 'RENDER/SERVERIEM/Saule_server_LEFT_v3.mov';
  let sc = (await scan(root, d)).cues;
  const pl = await delivery.plan(root, d, sc, []);
  assert.deepEqual(pl.rows.map((r) => [r.key, r.name]), [
    [id.Saule, '001_saule_MAIN_v04.mov'], [`${id.Saule}@e2`, '001_saule_LEFT_v03.mov'],
    [id.Jura, '002_jura_MAIN_v02.mov'], [`${id.Jura}@e2`, '002_jura_LEFT_v01.mov'],
  ]);
  const warn = (i) => pl.rows[i].checks.some((c) => /Komplekts nesakrīt/.test(c.text));
  assert.equal(warn(1), false, '★ ir apzināta izvēle');
  assert.equal(warn(3), true, 'LEFT v1, MAIN v2');
  const r = await delivery.create(root, d, sc, [id.Saule, `${id.Saule}@e2`]);
  const dir = path.join(root, r.folder);
  assert.ok(fs.existsSync(path.join(dir, '001_saule_MAIN_v04.mov')) && fs.existsSync(path.join(dir, '001_saule_LEFT_v03.mov')));
  const csv = fs.readFileSync(path.join(dir, 'cue_sheet.csv'), 'utf8').split('\r\n');
  assert.match(csv[0], /Izpildītājs;Ekrāns;Fails/);
  assert.equal(csv.filter((l) => l.startsWith('001;')).length, 2);
  assert.match(fs.readFileSync(path.join(dir, 'izmainas.txt'), 'utf8'), /Saule · LEFT/);
  let deliv = await delivery.listDeliveries(root, d);
  let now = delivery.serverNow(deliv);
  assert.deepEqual(Object.keys(now).sort(), [id.Saule, `${id.Saule}@e2`].sort());
  sc = (await scan(root, d)).cues;
  assert.equal(sc[id.Saule].active['server@e2'].version, 3, 'nodotais fails paliek sava ekrāna versija');
  assert.equal(sc[id.Saule].active.server.version, 4);
  const pl2 = await delivery.plan(root, d, sc, deliv);
  assert.deepEqual(pl2.rows.slice(0, 2).map((x) => x.change), [null, null]);
  // ekrāns noņemts → tā fails serverī ir "izņemts", nevis pazudis
  const less = P.normalize({ ...d, tech: { ...d.tech, displays: d.tech.displays.slice(0, 1), displaysRemoved: [d.tech.displays[1]] } });
  const pl3 = await delivery.plan(root, less, (await scan(root, less)).cues, deliv);
  assert.deepEqual(pl3.removed.map((x) => x.title), ['Saule · LEFT']);
  const gala = await delivery.createGala(root, d, sc);
  assert.deepEqual(gala.items.map((x) => x.file), ['001_saule_MAIN_v04.mov', '001_saule_LEFT_v03.mov']);
  assert.deepEqual(gala.missing, ['Jūra · MAIN', 'Jūra · LEFT']);
  if (!gala.moved) {
    await delivery.undoApply(root, d, await delivery.undoPrepare(root, d));
    assert.ok(fs.existsSync(path.join(root, 'RENDER/SERVERIEM/Saule_server_LEFT_v3.mov')));
  }
});

test('0.9.7 viens → vairāki ekrāni: vecās nodošanas pieder pirmajam ekrānam', async () => {
  const { root, data, id } = await project('1. Saule');
  put(root, 'RENDER/SERVERIEM/Saule_server_v2.mov');
  await delivery.create(root, data, (await scan(root, data)).cues, [id.Saule]);
  const d = withScreens(data);
  const deliv = await delivery.listDeliveries(root, d);
  assert.equal(deliv[0].items[0].key, undefined, 'viena ekrāna manifests kā līdz šim');
  const pl = await delivery.plan(root, d, (await scan(root, d)).cues, deliv);
  assert.equal(pl.rows[0].prev.version, 2);
  assert.equal(pl.rows[0].change, null);
  assert.equal(pl.rows[1].prev, null);
});

test('0.9.7 audio: oriģinālais nosaukums, loma un versija project.json, " (2)", "jau bija"', async () => {
  const { root, data, id } = await project('1. Saule');
  const src = tmpDir();
  const mk = (n, b) => { fs.writeFileSync(path.join(src, n), b); return path.join(src, n); };
  const dir = 'MATERIALI/Saule/audio';
  const drop = (...f) => intake.dropOnCue(root, data, id.Saule, f);
  let r = await drop(mk('Saule_FINAL_mix3.wav', 'a'), mk('saule instrumental.wav', 'b'), mk('Saule 2024.wav', 'c'));
  assert.deepEqual(r.done.map((x) => [x.to, x.pin.role, x.pin.version]), [
    [`${dir}/Saule_FINAL_mix3.wav`, 'audio-master', 3], [`${dir}/saule instrumental.wav`, 'audio-minus', 1], [`${dir}/Saule 2024.wav`, 'audio-master', 4]]);
  let s = (await scan(root, data)).cues[id.Saule];
  assert.equal(s.active['audio-master'].name, 'Saule 2024.wav', 'tikko atsūtītais ir aktīvais');
  assert.equal(s.active['audio-minus'].name, 'saule instrumental.wav');
  // tāds pats nosaukums, cits saturs → " (2)"; tāds pats saturs → jau bija
  fs.writeFileSync(path.join(src, 'Saule 2024.wav'), 'cc');
  r = await drop(path.join(src, 'Saule 2024.wav'));
  assert.equal(r.done[0].to, `${dir}/Saule 2024 (2).wav`);
  assert.equal(r.done[0].pin.version, 5);
  r = await drop(path.join(src, 'Saule 2024.wav'));
  assert.equal(r.done.length, 0);
  assert.equal(r.skipped.length, 1);
  // -8 izlabo lomu; der arī datu shēmā rakstītā forma un saīsinātā
  data.cues[id.Saule].pinnedFiles[`${dir}/Saule 2024.wav`] = { role: 'ref', version: 1 };
  s = (await scan(root, data)).cues[id.Saule];
  assert.equal(s.roles['audio-ref'][0].name, 'Saule 2024.wav');
  // Finder ielikts un līdz 0.9.6 pārsaukts fails — loma no nosaukuma; izdzēsts audio nav "trūkst"
  put(root, `${dir}/Saule_audio_click_v2.wav`);
  fs.unlinkSync(path.join(root, dir, 'Saule_FINAL_mix3.wav'));
  s = (await scan(root, data)).cues[id.Saule];
  assert.equal(s.active.click.version, 2);
  assert.deepEqual(s.missingPinned, []);
});

test('0.9.7 audio: piesaiste strādā arī ar macOS sadalītajām garumzīmēm (NFD)', async () => {
  const { root, data, id } = await project('1. Saule');
  const nfd = 'Četri krasti ā.wav'.normalize('NFD');
  put(root, `MATERIALI/Saule/audio/${nfd}`);
  data.cues[id.Saule].pinnedFiles[`MATERIALI/Saule/audio/${nfd.normalize('NFC')}`] = { role: 'audio-minus', version: 2 };
  const s = (await scan(root, data)).cues[id.Saule];
  assert.equal(s.roles['audio-minus'].length, 1);
  assert.equal(s.active['audio-minus'].version, 2);
});

test('0.9.7 audio: melnrakstā ievilkts audio pēc mapju izveides saglabā lomu', async () => {
  const src = tmpDir();
  fs.writeFileSync(path.join(src, 'Saule playback.wav'), 'x');
  const draft = P.defaults({ title: 'M' });
  await ops.applySetlist(null, draft, parseSetlist('1. Saule'));
  draft.pendingIntake = intake.propose(await intake.expand([src]), draft);
  const { root } = await ops.createProject(tmpDir(), draft);
  const saved = (await P.load(root)).data;
  assert.deepEqual(Object.values(saved.cues)[0].pinnedFiles, { 'MATERIALI/Saule/audio/Saule playback.wav': { role: 'audio-minus', version: 1 } });
});

test('0.9.7 ekrāni: saskarnes likumi (renderer/js/screen-rules.js) sakrīt ar core/screens.js', async () => {
  const R = await import('../renderer/js/screen-rules.js');
  assert.equal(R.MAX_SCREENS, S.MAX);
  const D = [{ id: 'e1', name: 'MAIN', fileName: 'MAIN', oldFileNames: ['GALV'] }, { id: 'e2', name: 'x', fileName: 'Slice_1' }];
  for (const n of ['', 'MAIN', 'main', 'galv', 'Slice 1', 'v2', 'LED v3', 'alpha', 'Stage 1', '12', 'Ekrāns Ā', 'L1', 'a__b', '(1)', 'Main Stage']) {
    assert.equal(R.toFileName(n), S.toFileName(n), n);
    for (const x of [n, S.toFileName(n)]) assert.equal(R.checkFileName(x, D, 'e9'), S.checkFileName(x, D, 'e9'), x);
  }
});

test('0.9.7 versijas ar diviem cipariem: v3 un v04 ir viena secība', async () => {
  const { root, data, id } = await project('1. Saule');
  for (const f of ['Saule_build_v3.mp4', 'Saule_build_v04.mp4', 'Saule_build_v14.mp4', 'Saule_build_v08.mp4']) put(root, `RENDER/BUILD/${f}`);
  assert.deepEqual((await scan(root, data)).cues[id.Saule].roles.build.map((f) => f.version), [14, 8, 4, 3]);
  assert.deepEqual([1, 9, 10, 104].map(names.verTag), ['v01', 'v09', 'v10', 'v104']);
});

test('0.9.8: "stage no mapping" bloks 2. un 5. AE skriptā ir vienāds', () => {
  const dir = path.join(__dirname, '..', 'ae-scripts');
  const block = (n) => { const m = fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((f) => f.startsWith(n))), 'utf8').match(/\/\/ ---- STAGE NO MAPPING[^\n]*\n([\s\S]*?)\/\/ ---- \/STAGE NO MAPPING/); return m && m[1]; };
  assert.ok(block('2_'));
  assert.equal(block('5_'), block('2_'));
});
