'use strict';
// Kodola testi. Palaišana: node --test test/
// Ar īstu projektu (tikai lasa, neko neraksta): CUERATOR_TEST_PROJECT=/ceļš/uz/projektu node --test test/

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const names = require('../core/names');
const { parseSetlist, fmtDur } = require('../core/setlist');
const P = require('../core/project');
const ops = require('../core/ops');
const { scan } = require('../core/scan');
const intake = require('../core/intake');

test('versijas', () => {
  const v = (s) => names.parseVersion(s).version;
  assert.equal(v('010_Saule_server_v3'), 3);
  assert.equal(v('010_Saule_server_v03'), 3);
  assert.equal(v('MASTER 2'), 2);
  assert.equal(v('LED_Preview_13'), 13);
  assert.equal(v('Eirovizija5'), 5);
  assert.equal(names.parseVersion('010_Saule_server').explicit, false);
});

test('renderu nosaukumi', () => {
  const cues = [{ id: 'a', shortName: 'All_We_Ever_Had' }, { id: 'b', shortName: 'We' }];
  const r = names.parseRenderName('010_All_We_Ever_Had_server_alpha_v10.mov', cues);
  assert.equal(r.cueId, 'a');
  assert.equal(r.version, 10);
  assert.equal(r.alpha, true);
  assert.equal(r.nameRole, 'server');
  assert.equal(names.parseRenderName('020_Jura_build_v1.mp4', cues).cueId, null);
  assert.equal(names.toShortName('Mājās (bis)'), 'Majas_bis');
  assert.equal(names.toShortName('Ķēķis'), 'Kekis');
});

test('setlist', () => {
  const rows = parseSetlist('INTRO (tape) 1:12\n1. Saule – 3:58\n2. Zvaigznes 4.21\n-- gaismas pāreja 20 sek --\n5) Vējš\nENCORE: Mājās 4:35\n???');
  assert.deepEqual(rows.map((r) => r.type), ['intro', 'dziesma', 'dziesma', 'pāreja', 'dziesma', 'encore', 'dziesma']);
  assert.deepEqual(rows.map((r) => fmtDur(r.duration)), ['1:12', '3:58', '4:21', '0:20', '', '4:35', '']);
  assert.equal(rows[5].title, 'Mājās');
  assert.deepEqual(rows[4].flags, []); // ilgums nav obligāts
  assert.equal(rows[6].include, false);
});

test('setlist: izpildītājs un piedēkļi', () => {
  const rows = parseSetlist('1. Ogles - Live — Prāta Vētra\n2. Lidmašīnas — Prāta Vētra\n3. Saule (Remastered 2020) — Prāta Vētra');
  assert.deepEqual(rows.map((r) => [r.title, r.artist]), [['Ogles', 'Prāta Vētra'], ['Lidmašīnas', 'Prāta Vētra'], ['Saule', 'Prāta Vētra']]);
  assert.equal(rows[0].note, 'Live');
  const rev = parseSetlist('Prāta Vētra - Ogles\nPrāta Vētra - Jūra');
  assert.deepEqual(rev.map((r) => r.title), ['Ogles', 'Jūra']);
});

test('jauns projekts, setlist, materiāli, .ics (pagaidu mapē)', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cuerator-'));
  // melnraksts: setlist bez mapes, tad "Izveidot mapju struktūru"
  const draft = P.defaults({ title: 'Koncerts X' });
  draft.project.event.date = '2027-03-15';
  await ops.applySetlist(null, draft, parseSetlist('1. Saule 3:58\n2. Jūra 5:04'));
  assert.equal(P.activeOrder(draft).length, 2);
  const { root, data, created } = await ops.createProject(tmp, draft);
  assert.equal(path.basename(root), '2027-03_Koncerts_X');
  assert.ok(fs.existsSync(path.join(root, 'RENDER/BUILD')));
  assert.ok(!fs.existsSync(path.join(root, 'RENDER/TESTI')));
  assert.ok(fs.existsSync(path.join(root, 'MATERIALI/Jūra/audio')));
  assert.ok(created.includes('MATERIALI/Saule'));
  assert.ok(fs.existsSync(path.join(root, 'PROJEKTI/Cuerator/project.json')));

  // jauns setlist pievieno, esošos neizmet (merge)
  const r2 = await ops.applySetlist(root, data, parseSetlist('Vējš', Object.entries(data.cues).map(([id, c]) => ({ id, ...c }))));
  assert.equal(r2.added, 1);
  assert.ok(r2.createdFolders.includes('MATERIALI/Vējš'));
  let loaded = (await P.load(root)).data;
  assert.deepEqual(P.activeOrder(loaded).map((id) => loaded.cues[id].title), ['Vējš', 'Saule', 'Jūra']);
  assert.deepEqual(Object.values(P.cueNumbers(loaded)), ['1', '2', '3']);
  // izņemt var tikai apzināti (include:false)
  const vejs = P.activeOrder(loaded)[0];
  await ops.applySetlist(root, loaded, [{ cueId: vejs, include: false, keepExisting: true }]);
  loaded = (await P.load(root)).data;
  assert.equal(P.activeOrder(loaded).length, 2);
  assert.ok(loaded.cues[vejs]); // nav dzēsts — ārpus setlist

  // vienlaicīgas saglabāšanas nesabojā failu
  await Promise.all(Array.from({ length: 12 }, (_, i) => P.save(root, { ...loaded, project: { ...loaded.project, notes: 'n' + i } })));
  const after = JSON.parse(fs.readFileSync(path.join(root, 'PROJEKTI/Cuerator/project.json'), 'utf8'));
  assert.equal(after.project.notes, 'n11');

  // fails no "mūziķa" → nokopēts ar ORIĢINĀLO nosaukumu (0.9.7), loma — project.json; oriģināls paliek
  const src = path.join(tmp, 'Saule MINUS final.wav');
  fs.writeFileSync(src, 'x');
  const files = await intake.expand([src]);
  const prop = intake.propose(files, loaded);
  assert.equal(prop[0].dest, 'MATERIALI/Saule/audio');
  assert.equal(prop[0].audioRole, 'minus');
  const res = await intake.copyItems(root, loaded, prop);
  assert.equal(res.done[0].to, 'MATERIALI/Saule/audio/Saule MINUS final.wav');
  assert.ok(fs.existsSync(src));
  // tas pats fails vēlreiz → izlaists, nevis " (2)" vai v2
  const res2 = await intake.copyItems(root, loaded, intake.propose(await intake.expand([src]), loaded));
  assert.equal(res2.done.length, 0);
  assert.equal(res2.skipped.length, 1);
  // bilde uz numura → idejas
  const img = path.join(tmp, 'ref.png');
  fs.writeFileSync(img, 'png');
  const dr = await intake.dropOnCue(root, loaded, P.activeOrder(loaded)[0], [img]);
  assert.equal(dr.done[0].to, 'MATERIALI/Saule/references/ref.png');

  // render + skenēšana
  fs.writeFileSync(path.join(root, 'RENDER/BUILD/010_Saule_build_v1.mp4'), 'x'); // vecais nosaukums ar numuru
  fs.writeFileSync(path.join(root, 'RENDER/BUILD/Saule_build_v2.mp4'), 'x');
  fs.writeFileSync(path.join(root, 'RENDER/BUILD/nezinams.mp4'), 'x');
  fs.mkdirSync(path.join(root, 'RENDER/TESTI'));
  fs.writeFileSync(path.join(root, 'RENDER/TESTI/Saule_build_v9.mp4'), 'x'); // vecs projekts ar TESTI
  const sauleId = P.activeOrder(loaded)[0];
  loaded.cues[sauleId].ignoredFiles.push('RENDER/BUILD/010_Saule_build_v1.mp4');
  const s = await scan(root, loaded);
  assert.equal(s.cues[sauleId].active.build.version, 2);
  assert.deepEqual(s.cues[sauleId].roles.build.map((f) => f.version), [2, 9]);
  assert.ok(s.cues[sauleId].roles.build[1].fromTests);
  assert.equal(s.cues[sauleId].hiddenFiles.length, 1);
  assert.equal(s.cues[sauleId].active['audio-minus'].name, 'Saule MINUS final.wav');
  assert.equal(s.cues[sauleId].ideas.length, 1);
  assert.equal(s.unattached.length, 1);
  assert.deepEqual(s.missingFolders, []);

  loaded.project.rehearsals = [{ from: '2027-03-10', to: '2027-03-12', timeFrom: '10:00', timeTo: '18:00', note: 'Montāža' }];
  const ics = ops.buildIcs(loaded);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 4);
});

test('0.3: AE skripti tiek ielikti, esošie netiek pārrakstīti', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cuerator-'));
  const draft = P.defaults({ title: 'Skripti' });
  const { root } = await ops.createProject(tmp, draft);
  const ae = path.join(root, 'PROJEKTI/AE');
  const names3 = fs.readdirSync(ae).filter((f) => f.endsWith('.jsx')).sort();
  assert.deepEqual(names3.map((f) => f[0]), ['1', '2', '3', '4', '5', '6']);
  fs.writeFileSync(path.join(ae, names3[1]), '// autora versija');
  fs.unlinkSync(path.join(ae, names3[2]));
  const again = await P.ensureAeScripts(root, P.normalize(draft));
  assert.deepEqual(again, [`PROJEKTI/AE/${names3[2]}`]);
  assert.equal(fs.readFileSync(path.join(ae, names3[1]), 'utf8'), '// autora versija');
});

test('0.3: projekts tieši izvēlētajā (tukšajā) mapē', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuerator-tuksa-'));
  const draft = P.defaults({ title: 'Tieši šeit' });
  await ops.applySetlist(null, draft, parseSetlist('1. Saule\n2. Jūra'));
  const { root, created } = await ops.createProject(dir, draft, { inPlace: true });
  assert.equal(root, dir);
  assert.ok(fs.existsSync(path.join(dir, 'RENDER/BUILD')));
  assert.ok(fs.existsSync(path.join(dir, 'MATERIALI/Saule/audio')));
  assert.ok(created.includes('SKATUVE'));
  await assert.rejects(ops.createProject(dir, draft, { inPlace: true }), /jau ir projekts/);
});

test('0.3: trūkstošās mapes projektā, kas sākts no tukšas mapes (0.2 ceļš)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuerator-02-'));
  const data = await ops.bootstrap(dir);
  await P.save(dir, data);
  await ops.applySetlist(dir, data, parseSetlist('1. Saule'));
  const miss = P.missingStructure(dir, data);
  assert.ok(miss.includes('RENDER/BUILD') && miss.includes('SKATUVE'));
  await P.ensureStructure(dir, data);
  assert.deepEqual(P.missingStructure(dir, data), []);
  assert.equal(data.project.type, 'koncerts');
});

test('0.4: melnrakstā ievilktie materiāli tiek nokopēti, izveidojot mapes', async () => {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'cuerator-src-'));
  fs.writeFileSync(path.join(src, 'SN_pixelmap.png'), Buffer.from('89504e470d0a1a0a0000000d4948445200000064000000320806000000', 'hex'));
  fs.writeFileSync(path.join(src, 'skatuve.skp'), 'x');
  const draft = P.defaults({ title: 'Melnraksts' });
  await ops.applySetlist(null, draft, parseSetlist('1. Saule'));
  const files = await intake.expand([src]);
  draft.pendingIntake = intake.propose(files, draft);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cuerator-'));
  const { root, data, intakeResult } = await ops.createProject(tmp, draft);
  assert.equal(intakeResult.done.length, 2);
  assert.ok(fs.existsSync(path.join(root, 'SKATUVE/mapping/SN_pixelmap.png')));
  assert.ok(fs.existsSync(path.join(root, 'SKATUVE/3D/skatuve.skp')));
  assert.equal(data.pendingIntake, undefined);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'PROJEKTI/Cuerator/project.json'), 'utf8')).pendingIntake, undefined);
  assert.deepEqual(require('../core/media').imageSize(path.join(root, 'SKATUVE/mapping/SN_pixelmap.png')), { width: 100, height: 50 });
});

test('0.4: komentāri — tikai pievieno, stāvoklis no notikumiem', async () => {
  const C = require('../core/comments');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cuerator-k-'));
  const c = await C.append(root, 'minus8', { type: 'comment', cue: 'c1', role: 'build', file: 'RENDER/BUILD/Saule_build_v2.mp4', version: 2, fps: 25, tcIn: 100, text: 'Par tumšu' });
  await C.append(root, 'minus8', { type: 'reply', replyTo: c.id, text: 'Arī logo' });
  await C.append(root, 'minus8', { type: 'state', comment: c.id, state: 'done' });
  fs.appendFileSync(path.join(C.dir(root), 'minus8.jsonl'), '{bojāta rinda\n');
  await new Promise((r) => setTimeout(r, 5));
  await C.append(root, 'klients', { type: 'state', comment: c.id, state: 'verified' });
  const list = await C.load(root);
  assert.equal(list.length, 1);
  assert.equal(list[0].state, 'done'); // 0.8: vecais "verified" rādās kā ✓
  assert.equal(list[0].doneBy, 'klients');
  assert.equal(list[0].replies.length, 1);
  assert.equal(fs.readFileSync(path.join(C.dir(root), 'minus8.jsonl'), 'utf8').trim().split('\n').length, 4);
});

test('0.5: nodošana — pārvieto uz NODOTS, versijas turpinās, atsaukt, gala komplekts', async () => {
  const D = require('../core/delivery');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cuerator-'));
  const draft = P.defaults({ title: 'Nodosana' });
  await ops.applySetlist(null, draft, parseSetlist('1. Saule\n2. Jūra'));
  const { root, data } = await ops.createProject(tmp, draft);
  const srv = path.join(root, 'RENDER/SERVERIEM');
  fs.writeFileSync(path.join(srv, 'Saule_server_v1.mov'), 'a');
  fs.writeFileSync(path.join(srv, 'Jura_server_alpha_v2.mov'), 'b');
  let s = await scan(root, data);
  let pl = await D.plan(root, data, s.cues, []);
  assert.deepEqual(pl.rows.map((r) => r.name), ['001_saule_v01.mov', '002_jura_alpha_v02.mov']);
  assert.ok(pl.rows.every((r) => r.select && r.change === 'jauns'));
  assert.ok(pl.rows[0].tech && 'codec' in pl.rows[0].tech);
  const ids = P.activeOrder(data);
  const r1 = await D.create(root, data, s.cues, ids, { note: 'pirmā' });
  assert.match(r1.folder, /^RENDER\/SERVERIEM\/NODOTS\/Nodosana_nodots_01_\d{4}-\d{2}-\d{2}$/);
  assert.equal(fs.readFileSync(path.join(root, r1.folder, '001_saule_v01.mov'), 'utf8'), 'a'); // pārvietots, saturs tas pats
  assert.ok(!fs.existsSync(path.join(srv, 'Saule_server_v1.mov'))); // SERVERIEM vairs nav
  assert.ok(fs.existsSync(path.join(root, r1.folder, 'izmainas.txt')));
  assert.ok(fs.existsSync(path.join(root, r1.folder, 'cue_sheet.csv')));
  assert.deepEqual(r1.items.map((x) => x.op), ['move', 'move']);
  // skenēšana atrod nodotos failus (ar sākotnējo nosaukumu) — versijas, ★ un serverī tagad turpinās
  s = await scan(root, data);
  const saule = s.cues[ids[0]];
  assert.equal(saule.active.server.version, 1);
  assert.equal(saule.active.server.origRel, 'RENDER/SERVERIEM/Saule_server_v1.mov');
  assert.ok(saule.active.server.delivered);
  data.cues[ids[0]].final = { server: 'RENDER/SERVERIEM/Saule_server_v1.mov' }; // ★ pēc sākotnējā ceļa
  s = await scan(root, data);
  assert.ok(s.cues[ids[0]].active.server.final);
  delete data.cues[ids[0]].final.server;
  // jauna versija + secības maiņa
  fs.writeFileSync(path.join(srv, 'Saule_server_v2.mov'), 'c');
  data.setlists[0].order.reverse();
  s = await scan(root, data);
  let list = await D.listDeliveries(root, data);
  pl = await D.plan(root, data, s.cues, list);
  const byTitle = Object.fromEntries(pl.rows.map((r) => [r.title, r]));
  assert.equal(byTitle.Saule.change, 'aizstāt');
  assert.equal(byTitle.Saule.nr, '002');
  assert.equal(byTitle['Jūra'].change, 'pārnumurēts');
  assert.ok(byTitle['Jūra'].file.delivered);
  const r2 = await D.create(root, data, s.cues, ids, {});
  assert.match(r2.folder, /_nodots_02_/);
  assert.match(r2.changesText, /AIZSTĀT/);
  assert.match(r2.changesText, /PĀRNUMURĒTI/);
  const jura = r2.items.find((x) => x.cue === ids[1]);
  assert.ok(['clone', 'move-from'].includes(jura.op)); // APFS — klons; citur (exFAT, šī testa disks) — pārvieto
  assert.ok(fs.existsSync(path.join(root, r2.folder, '002_saule_v02.mov')));
  list = await D.listDeliveries(root, data);
  const now = D.serverNow(list);
  assert.equal(now[ids[0]].file, '002_saule_v02.mov');
  s = await scan(root, data);
  assert.equal(s.cues[ids[0]].roles.server.length, 2); // v1 (01. mapē) + v2 (02. mapē)
  assert.equal(s.cues[ids[1]].roles.server.length, 1); // klons/pārvietotais netiek skaitīts divreiz
  // atsaukt pēdējo nodošanu
  const prep = await D.undoPrepare(root, data);
  assert.equal(prep.problems.length, 0);
  await D.undoApply(root, data, prep);
  assert.equal(fs.readFileSync(path.join(srv, 'Saule_server_v2.mov'), 'utf8'), 'c');
  if (jura.op === 'move-from') assert.ok(fs.existsSync(path.join(root, r1.folder, '002_jura_alpha_v02.mov')));
  fs.rmSync(prep.dirAbs, { recursive: true }); // (lietotnē — uz miskasti)
  list = await D.listDeliveries(root, data);
  assert.equal(list.length, 1);
  // gala komplekts no pēdējām nodotajām versijām
  s = await scan(root, data);
  const g = await D.createGala(root, data, s.cues);
  assert.match(g.folder, /^RENDER\/SERVERIEM\/GALA_Nodosana_\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(g.items.map((x) => x.file).sort(), ['001_jura_alpha_v02.mov', '002_saule_v01.mov']);
  s = await scan(root, data);
  assert.equal(s.cues[ids[1]].roles.server.length, 1);
  const cl = await D.galaCleanupCandidates(root, data);
  assert.equal(cl.files.length, 0); // nekas vecs nav nodots ārpus gala
  // manuāla atzīmēšana — faili paliek vietā
  const r3 = await D.create(root, data, s.cues, [ids[0]], { method: 'manual' });
  assert.ok(fs.existsSync(path.join(srv, 'Saule_server_v2.mov')));
  assert.ok(!fs.existsSync(path.join(root, r3.folder, '002_saule_v02.mov')));
});

test('0.5: DXV alfa — kadru tags apgrieztā secībā (5TXD / 1TXD)', async () => {
  const D = require('../core/delivery');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cuerator-'));
  const a = path.join(tmp, 'a.mov');
  const b = path.join(tmp, 'b.mov');
  fs.writeFileSync(a, Buffer.concat([Buffer.from('....DXD3....'), Buffer.from('5TXD'), Buffer.alloc(100)]));
  fs.writeFileSync(b, Buffer.concat([Buffer.from('....DXD3....'), Buffer.from('1TXD'), Buffer.alloc(100)]));
  assert.equal((await D.detectAlpha(a, { codec: 'dxv', codecTag: 'DXD3' })).alpha, true);
  assert.equal((await D.detectAlpha(b, { codec: 'dxv', codecTag: 'DXD3' })).alpha, false);
});

test('0.5: AE skripti — sintakse un versijas', () => {
  for (const f of P.bundledAeScripts()) new Function(fs.readFileSync(path.join(__dirname, '..', 'ae-scripts', f), 'utf8')); // eslint-disable-line no-new-func
  const v = P.bundledAeVersions();
  assert.equal(v[1].version, 6); // 0.9.9: arī MAPPING_server satur ekrānus
  assert.equal(v[2].version, 6); // 0.9.9: _server no MAPPING_server; 0.9.8: _stage = MAPPING_stage kopija
  assert.equal(v[3].version, 8); // 0.9.9: servera faili bez skaņas
  assert.equal(v[4].version, 7); // 0.9.7: v7 — ekrāni; 0.9.6: v6 — reference komentārus marķieros neliek
  assert.equal(v[5].version, 2); // 0.9.9: build, server un stage
  assert.equal(v[6].version, 1);
});

test('0.6: klienta dati — bez failu ceļiem; web kopija ar ffmpeg', async () => {
  const C = require('../core/client');
  const media = require('../core/media');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cuerator-'));
  const draft = P.defaults({ title: 'Klients' });
  await ops.applySetlist(null, draft, parseSetlist('1. Saule\n2. Jūra'));
  const { root, data } = await ops.createProject(tmp, draft);
  let ff = media.findBinaries().ffmpeg;
  const src = path.join(root, 'RENDER/BUILD/Saule_build_v3.mp4');
  try {
    if (!ff) throw new Error('nav ffmpeg');
    require('child_process').execFileSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=2400x400:r=25:d=1', '-pix_fmt', 'yuv420p', src], { stdio: 'ignore' });
  } catch { ff = null; fs.writeFileSync(src, 'x'); } // (piem. macOS ffmpeg Linux testu vidē) — web kopiju neveido
  data.cues[P.activeOrder(data)[0]].notes = 'iekšēja piezīme';
  const s = await scan(root, data);
  const cd = C.clientData(data, s);
  const json = JSON.stringify(cd);
  assert.ok(!json.includes(root) && !json.includes('RENDER/') && !json.includes('iekšēja') && !json.includes('shortName'));
  assert.equal(cd.cues[0].media.build.web, 'web/saule_build_v3.mp4');
  assert.equal(cd.cues[0].status, 'review');
  assert.equal(cd.cues[1].status, 'novideo');
  const plan = C.webCopyPlan(root, data, s);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].ready, false);
  if (ff) {
    await C.makeWebCopy(plan[0].src, plan[0].abs);
    const m = await media.probe(plan[0].abs);
    assert.equal(m.width, 1920); // ≤1920 px plata
    assert.equal(C.webCopyPlan(root, data, s)[0].ready, true);
  }
});

test('0.6: AE — projekta skripts pēc soļa; AE panelis', () => {
  const AE = require('../core/ae');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cuerator-'));
  fs.mkdirSync(path.join(tmp, 'PROJEKTI/AE'), { recursive: true });
  for (const f of ['3_Render_Cuerator_script.jsx', '4_Comments_to_AE_Cuerator_script.jsx', 'Eirovizija.aep']) fs.writeFileSync(path.join(tmp, 'PROJEKTI/AE', f), '');
  const d = P.defaults({ title: 'x' });
  assert.match(AE.projectScript(tmp, d, 4), /4_Comments_to_AE_Cuerator_script\.jsx$/);
  assert.equal(AE.projectScript(tmp, d, 1), null);
  new Function(fs.readFileSync(AE.PANEL_SRC, 'utf8')); // eslint-disable-line no-new-func
});

const real = process.env.CUERATOR_TEST_PROJECT;
test('īstais testa projekts (tikai lasīšana)', { skip: !real }, async () => {
  const data = await ops.bootstrap(real);
  const ids = P.activeOrder(data);
  console.log('numuri:', ids.map((id) => data.cues[id].title), 'tech:', data.tech.output, data.tech.serverOutput, 'fps', data.tech.fps, data.settings.serverMapping);
  const s = await scan(real, data);
  const c = s.cues[ids[0]];
  for (const [role, list] of Object.entries(c.roles)) console.log(role, list.map((f) => `v${f.version}${f.alpha ? 'α' : ''}${f.variant ? '←' + f.variant : ''}`).join(' '), '→ aktīvā', c.active[role] && c.active[role].name);
  console.log('materiāli:', c.materials, 'AE skripti:', s.aeScripts.map((x) => x.name), 'trūkst mapju:', s.missingFolders);
  console.log('nepiesaistīti:', s.unattached.map((f) => f.rel), 'skatuve:', s.stage.images.length, 'bildes,', s.stage.mapping.length, 'mapping,', s.stage.docs.map((f) => f.name));
  // versiju numuri mainās, autoram renderējot — pārbauda tikai, ka katrai lomai ir aktīvā versija
  assert.ok(c.active.build && c.active.build.version >= 1);
  assert.ok(c.active.stage && c.active.stage.version >= 1);
  assert.ok(c.active.server && c.active.server.version >= 1);
  assert.ok(c.active['audio-master']);
  assert.ok(c.active['audio-minus']);
});

// ---------- 0.6.1: LTC saraksts, AE procesu atpazīšana ----------
test('LTC: teksta parsēšana un piesaiste', () => {
  const L = require('../core/ltc');
  const text = 'LTC\nSong\tStart\tEnd\n01 Signāls\t08:29:56:05\t08:34:41:05\n07 Dieviņš\tNo LTC\n3. Medus pods 01:18:50:24 01:22:06:08\n10 Hollow 05:50:52:07 05:53:41:17\nKļūda 01:00:00:30 01:00:01:00\n';
  const rows = L.parseText(text, 25);
  assert.equal(rows.length, 5);
  assert.deepEqual([rows[0].nr, rows[0].title, rows[0].start, rows[0].end], [1, 'Signāls', '08:29:56:05', '08:34:41:05']);
  assert.ok(rows[1].none && !rows[1].error);
  assert.match(rows[4].error, /nederīgs/);
  const m = L.match(rows, [{ id: 'a', title: 'Signals' }, { id: 'b', title: 'Cits' }, { id: 'c', title: 'Medus pods' }, { id: 'd', title: 'Dieviņš' }]);
  assert.equal(m[0].cueId, 'a'); assert.equal(m[1].cueId, 'd'); assert.equal(m[2].cueId, 'c');
  assert.equal(m[3].cueId, null, 'nr 10 setlistā nav');
  assert.equal(L.framesToTc(L.tcToFrames('08:34:41:05', 25) - L.tcToFrames('08:29:56:05', 25), 25), '00:04:45:00');
  const d = P.defaults({ title: 'Tests' });
  d.cues.a = P.newCue({ title: 'Signāls', ltc: { start: '08:29:56:05', end: '08:34:41:05' } });
  d.cues.b = P.newCue({ title: 'Dieviņš', ltc: { none: true } });
  d.setlists[0].order = ['a', 'b'];
  const t = L.table(d, ['a', 'b'], { a: 285.4 });
  assert.equal(t.rows[0].ltcDur, '00:04:45:00'); assert.equal(t.rows[0].clipDur, '00:04:45:10'); assert.ok(t.rows[1].none);
  assert.match(L.html(d, ['a', 'b'], {}), /No LTC/);
  assert.equal(d.cues.a.status, 'noae', 'jauns numurs — "Nav AE"');
});

test('AE: atvērtās versijas no ps izvades', () => {
  const ps = '/Applications/Adobe After Effects 2027/Adobe After Effects 2027.app/Contents/MacOS/After Effects\n/Applications/Adobe After Effects 2026/aerender\n/Applications/Adobe After Effects 2027/Adobe After Effects Render Engine.app/Contents/MacOS/x\n/usr/bin/login\n';
  const AE = require('../core/ae');
  assert.deepEqual(AE.parseAeProcesses(ps), ['Adobe After Effects 2027']);
});

// ---------- 0.7: publicēšana klientam ----------
test('Publicēšana: klienta dati bez ceļiem un iekšējā, sinhronizācija tikai izmaiņām', async () => {
  const pub = require('../core/publish');
  const os = require('os');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pub-'));
  fs.mkdirSync(path.join(root, 'PROJEKTI/Cuerator/komentari'), { recursive: true });
  const d = P.defaults({ title: 'Šova Tests' });
  d.cues.a = P.newCue({ title: 'Saule', shortName: 'Saule', notes: 'SLEPENS', ltc: { start: '01:00:00:00' } });
  d.setlists[0].order = ['a'];
  d.publish = { key: pub.newKey() };
  assert.match(d.publish.key, /^[a-z2-9]{10}$/);
  const scan = { cues: { a: { active: { build: { rel: 'RENDER/BUILD/Saule_build_v3.mp4', abs: '/x/RENDER/BUILD/Saule_build_v3.mp4', version: 3, meta: { duration: 10, width: 1920, height: 540 }, thumbs: [] } } } } };
  const events = [
    { type: 'comment', id: 'k1', cue: 'a', author: 'klients', text: 'kl', at: '1' },
    { type: 'comment', id: 'k2', cue: 'a', author: 'minus8', text: 'IEKŠĒJS', at: '2' },
    { type: 'state', comment: 'k1', state: 'done', author: 'minus8', at: '3' },
    { type: 'state', comment: 'k2', state: 'done', author: 'minus8', at: '4' },
  ];
  const { pub: p, media } = pub.buildPub(root, d, scan, events);
  const txt = JSON.stringify(p);
  assert.ok(!txt.includes('/x/') && !txt.includes('Saule_build_v3') && !txt.includes('SLEPENS') && !txt.includes('01:00:00:00') && !txt.includes('IEKŠĒJS'));
  assert.equal(p.scan.cues.a.active.build.url, 'web/saule_build_v3.mp4');
  assert.equal(p.authorEvents.length, 1);
  assert.equal(media[0].remote, 'web/saule_build_v3.mp4');
  assert.equal(pub.siteDir(d), `sova-tests-${d.publish.key}`);
  assert.match(pub.htaccess('/h/_c/.htpasswd'), /AuthUserFile "\/h\/_c\/\.htpasswd"/);
  assert.ok(!/Auth/.test(pub.htaccess(null)));
  // sinhronizācija: otrreiz — nekas; mainīts — tikai tas
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'site-'));
  const t = pub.folderTarget(base);
  const files = [{ remote: 'a.txt', content: 'A' }, { remote: 'web/x.mp4', content: 'XX', big: true }, { remote: '_c/.htaccess', content: 'deny', keep: true }];
  const r1 = await pub.sync(t, 's', files, {});
  assert.equal(r1.uploaded.length, 3);
  const r2 = await pub.sync(t, 's', files, r1.prints);
  assert.deepEqual(r2.uploaded, []);
  fs.writeFileSync(path.join(base, 's/web/old.mp4'), 'old');
  fs.writeFileSync(path.join(base, 's/_c/klients.jsonl'), '{}\n');
  const r3 = await pub.sync(t, 's', [{ remote: 'a.txt', content: 'B' }, ...files.slice(1)], r2.prints);
  assert.deepEqual(r3.uploaded, ['a.txt']);
  assert.deepEqual(r3.removed, ['web/old.mp4']);
  assert.ok(fs.existsSync(path.join(base, 's/_c/klients.jsonl')), 'klienta komentārus neaiztiek');
});

test('0.8: komentāri — ○ / ✓ (kas un kad), dzēsts, klienta apstiprinājums numuram', async () => {
  const C = require('../core/comments');
  const ev = [
    { type: 'comment', id: 'k1', cue: 'a', author: 'klients', text: 'x', at: '2026-12-03T10:00:00Z' },
    { type: 'comment', id: 'k2', cue: 'a', author: 'minus8', text: 'y', at: '2026-12-03T10:01:00Z' },
    { type: 'state', comment: 'k1', state: 'done', author: 'minus8', at: '2026-12-03T10:02:00Z' },
    { type: 'state', comment: 'k2', state: 'wontfix', author: 'minus8', at: '2026-12-03T10:03:00Z' },
    { type: 'state', comment: 'k2', state: 'open', author: 'minus8', at: '2026-12-03T10:04:00Z' },
    { type: 'approval', id: 'a1', cue: 'a', state: 'changes', versions: { build: 2 }, author: 'klients', at: '2026-12-03T10:05:00Z' },
    { type: 'approval', id: 'a2', cue: 'a', state: 'approved', versions: { build: 3 }, author: 'klients', at: '2026-12-03T10:06:00Z' },
    { type: 'approval', id: 'a3', cue: 'b', state: 'nezinu', author: 'klients', at: '2026-12-03T10:07:00Z' },
  ];
  const list = C.fold(ev);
  const k1 = list.find((c) => c.id === 'k1');
  const k2 = list.find((c) => c.id === 'k2');
  assert.equal(k1.state, 'done');
  assert.equal(k1.doneBy, 'minus8');
  assert.equal(k1.doneAt, '2026-12-03T10:02:00Z');
  assert.equal(k2.state, 'open');
  assert.equal(k2.doneBy, null);
  const ap = C.approvals(ev);
  assert.deepEqual(Object.keys(ap), ['a']);
  assert.equal(ap.a.state, 'approved');
  assert.deepEqual(ap.a.versions, { build: 3 });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cuerator-k8-'));
  await C.append(root, 'klients', { type: 'approval', cue: 'a', state: 'changes', versions: { stage: 1 } });
  await assert.rejects(C.append(root, 'klients', { type: 'approval', cue: 'a', state: 'x' }));
  const all = await C.loadAll(root);
  assert.equal(all.approvals.a.state, 'changes');
  assert.match(all.approvals.a.id, /^a_/);
});

test('0.8: publicēšana — tukšs index.html konta saknē, klienta versijas; "Pārbaudīt serveri"', async () => {
  const pub = require('../core/publish');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pub8-'));
  fs.mkdirSync(path.join(root, 'PROJEKTI/Cuerator/komentari'), { recursive: true });
  const src = path.join(root, 'b.mp4');
  fs.writeFileSync(src, 'video');
  const d = P.defaults({ title: 'Tests' });
  d.cues.a = P.newCue({ title: 'Saule', shortName: 'Saule' });
  d.setlists[0].order = ['a'];
  d.publish = { key: pub.newKey() };
  const scan = { cues: { a: { active: { build: { rel: 'RENDER/BUILD/Saule_build_v3.mp4', abs: src, version: 3, meta: {}, thumbs: [] } } } } };
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'site8-'));
  const r = await pub.run(root, d, { target: pub.folderTarget(base), baseUrl: 'http://x', scan, makeWebCopy: async (a, b) => { fs.mkdirSync(path.dirname(b), { recursive: true }); fs.copyFileSync(a, b); } });
  assert.equal(fs.readFileSync(path.join(base, 'index.html'), 'utf8'), pub.ROOT_INDEX);
  assert.deepEqual(r.versions, { a: { build: 3 } });
  fs.writeFileSync(path.join(base, 'index.html'), 'mans');
  await pub.run(root, d, { target: pub.folderTarget(base), baseUrl: 'http://x', scan, makeWebCopy: async () => {} });
  assert.equal(fs.readFileSync(path.join(base, 'index.html'), 'utf8'), 'mans', 'esošu index.html nepārraksta');

  // serveris, kas atdod failus no mapes kā Apache (Range, .htaccess deny, PHP) — un viens, kas ne
  // 0.9.1: .htaccess ar "Require all denied" → 403; ar "Cache-Control" (mod_headers) → galvene json/html/js/css/php failiem
  const fake = (site, { php = true, range = true, deny = true, wrongDir = false, headers = true } = {}) => async (url, o = {}) => {
    const rel = decodeURIComponent(new URL(url).pathname.slice(1));
    const abs = path.join(site, wrongDir ? `x/${rel}` : rel);
    const htf = path.join(path.dirname(abs), '.htaccess');
    const ht = fs.existsSync(htf) ? fs.readFileSync(htf, 'utf8') : '';
    const hdr = headers && /Cache-Control "no-cache"/.test(ht) && /\.(json|html|js|css|php)$/.test(abs) ? { 'cache-control': 'no-cache' } : {};
    const res = (status, body) => ({ status, arrayBuffer: async () => Buffer.from(body), headers: { get: (k) => hdr[k.toLowerCase()] || null } });
    if (!fs.existsSync(abs)) return res(404, 'nav');
    if (deny && /Require all denied/.test(ht)) return res(403, 'forbidden');
    const buf = fs.readFileSync(abs);
    if (abs.endsWith('.php')) return php ? res(200, 'cuerator-php:8.2.1') : res(200, buf);
    const m = range && o.headers && o.headers.Range && /bytes=(\d+)-(\d+)/.exec(o.headers.Range);
    if (m) return res(206, buf.subarray(+m[1], +m[2] + 1));
    return res(200, buf);
  };
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'chk-'));
  const good = await pub.serverCheck(pub.folderTarget(site), 'http://srv/', { fetchFn: fake(site), host: 'ftp.x' });
  assert.deepEqual(good.map((x) => [x.id, x.ok]), [['ftp', true], ['url', true], ['php', true], ['range', true], ['deny', true], ['cache', true]]);
  assert.deepEqual(fs.readdirSync(site), [], 'testa faili izdzēsti');
  const bad = await pub.serverCheck(pub.folderTarget(site), 'http://srv', { fetchFn: fake(site, { php: false, range: false, deny: false, headers: false }) });
  assert.deepEqual(bad.map((x) => x.ok), [true, true, false, false, false, null], 'bez Cache-Control — nav kritiski (null)');
  assert.match(bad[5].detail, /Nav kritiski/);
  assert.match(bad[2].detail, /nevarēs komentēt/);
  const wrong = await pub.serverCheck(pub.folderTarget(site), 'http://srv', { fetchFn: fake(site, { wrongDir: true }) });
  assert.deepEqual(wrong.map((x) => x.ok), [true, false, null, null, null, null]);
  assert.match(wrong[1].detail, /public_html\/cuerator/);
  assert.deepEqual(fs.readdirSync(site), []);
});

test('0.8: api.php — klients dzēš tikai savus, apstiprina numuru', { skip: !(() => { try { require('child_process').execFileSync('php', ['-v']); return true; } catch { return false; } })() && 'nav php' }, async () => {
  const { spawn, execFileSync } = require('child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'api8-'));
  fs.copyFileSync(path.join(__dirname, '../web/api.php'), path.join(dir, 'api.php'));
  const port = 18000 + Math.floor(Math.random() * 1000);
  const srv = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', dir], { stdio: 'ignore' });
  try {
    await new Promise((r) => setTimeout(r, 400));
    const post = async (body) => { const r = await fetch(`http://127.0.0.1:${port}/api.php`, { method: 'POST', body: JSON.stringify(body) }); return { status: r.status, j: await r.json() }; };
    const c = await post({ type: 'comment', cue: 'a', text: 'Par gaišu', tcIn: 50, author: 'minus8' });
    assert.equal(c.status, 200);
    assert.equal(c.j.author, 'klients');
    assert.equal((await post({ type: 'state', comment: c.j.id, state: 'done' })).status, 400, '✓ atzīmē tikai -8');
    assert.equal((await post({ type: 'state', comment: 'k_svesais', state: 'hidden' })).status, 403);
    assert.equal((await post({ type: 'state', comment: c.j.id, state: 'hidden' })).status, 200);
    const a = await post({ type: 'approval', cue: 'a', state: 'approved', versions: { build: 4, stage: '2', x: 9 } });
    assert.equal(a.status, 200);
    assert.deepEqual(a.j.versions, { build: 4, stage: 2 });
    assert.match(a.j.id, /^a_/);
    assert.equal((await post({ type: 'approval', cue: 'a', state: 'varbūt' })).status, 400);
    const all = await (await fetch(`http://127.0.0.1:${port}/api.php`)).json();
    assert.deepEqual(all.map((e) => e.type), ['comment', 'state', 'approval']);
    const C = require('../core/comments');
    assert.equal(C.fold(all)[0].state, 'hidden');
    assert.equal(C.approvals(all).a.state, 'approved');
    void execFileSync;
  } finally { srv.kill(); }
});

test('0.9: RENDER/WEB — skenēšana web kopijas neredz; pub.json bez operatora; Projekti serverī; Noņemt no servera', async () => {
  const pub = require('../core/publish');
  const client = require('../core/client');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'p09-'));
  const d = P.defaults({ title: 'Web Tests' });
  d.cues.a = P.newCue({ title: 'Saule', shortName: 'Saule' });
  d.setlists[0].order = ['a'];
  d.tech.contacts = [{ role: 'Mediju servera operators', name: 'Operators X', phone: '+371 1' }];
  d.tech.mediaServer = 'Resolume';
  for (const dir of ['RENDER/BUILD', 'RENDER/WEB', 'PROJEKTI/Cuerator', 'SKATUVE/bildes', 'SKATUVE/rasejumi']) fs.mkdirSync(path.join(root, dir), { recursive: true });
  fs.writeFileSync(path.join(root, 'RENDER/BUILD/Saule_build_v1.mp4'), 'x');
  fs.writeFileSync(path.join(root, 'RENDER/WEB/saule_build_v3.mp4'), 'web kopija');
  assert.equal(P.DEFAULT_FOLDERS.web, 'RENDER/WEB');
  assert.equal(client.webDir(root, d), path.join(root, 'RENDER/WEB'));
  let s = await scan(root, d);
  assert.deepEqual(s.cues.a.roles.build.map((f) => f.rel), ['RENDER/BUILD/Saule_build_v1.mp4']);
  d.settings.folders.build = 'RENDER'; // pat ja build mape ir viss RENDER
  s = await scan(root, d);
  assert.ok(!Object.values(s.cues.a.roles).flat().some((f) => /WEB/.test(f.rel)) && !s.unattached.some((f) => /WEB/.test(f.rel)));
  d.settings.folders.build = 'RENDER/BUILD';
  // pub.json: tehniskie dati jā, operators nē; PDF rasējums jā, DWG nē
  fs.writeFileSync(path.join(root, 'SKATUVE/rasejumi/Plans.pdf'), '%PDF');
  const stage = { images: [], mapping: [], models: [], docs: [{ rel: 'SKATUVE/rasejumi/Plans.pdf', abs: path.join(root, 'SKATUVE/rasejumi/Plans.pdf'), name: 'Plans.pdf', size: 4 }, { rel: 'SKATUVE/rasejumi/P.dwg', abs: '/x/P.dwg', name: 'P.dwg' }], other: [] };
  const { pub: p, media } = pub.buildPub(root, d, { cues: { a: { active: {} } }, stage }, []);
  const txt = JSON.stringify(p);
  assert.ok(!txt.includes('Operators X') && !txt.includes('+371') && !txt.includes(root));
  assert.equal(p.data.tech.mediaServer, 'Resolume');
  assert.deepEqual(p.scan.stage.docs.map((x) => x.url), ['skatuve/rasejumi_plans.pdf']);
  assert.ok(media.some((m) => m.remote === 'skatuve/rasejumi_plans.pdf'));
  // atgādinājums 30+ dienas
  const now = Date.parse('2026-11-25T12:00:00');
  assert.equal(pub.staleNote({ eventDate: '2026-10-14' }, now), 'Pasākums bija pirms 42 dienām (14.10.2026). Ja klientam saite vairs nav vajadzīga — noņem.');
  assert.equal(pub.staleNote({ eventDate: null, publishedAt: '2026-10-11T10:00:00Z' }, now), 'Nav pasākuma datuma; pēdējo reizi publicēts pirms 45 dienām.');
  assert.equal(pub.staleNote({ eventDate: '2026-11-01' }, now), null);
  // noņemšana: komentāri vispirms ievilkti; ievilkšana vēlāk (tukšs serveris) tos nedzēš
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'site09-'));
  d.publish = { key: 'abcdefgh23' };
  const dir = pub.siteDir(d);
  fs.mkdirSync(path.join(base, dir, '_c'), { recursive: true });
  fs.writeFileSync(path.join(base, dir, 'pub.json'), JSON.stringify({ format: 'cuerator-pub', publishedAt: new Date().toISOString(), data: { project: { title: 'Web Tests', event: {} }, setlists: [{ order: ['a'] }] } }));
  fs.writeFileSync(path.join(base, dir, '_c/klients.jsonl'), JSON.stringify({ type: 'comment', id: 'k_1', cue: 'a', text: 'kl', author: 'klients', at: '2026-12-03T10:00:00Z' }) + '\n');
  const t = pub.folderTarget(base);
  assert.deepEqual((await pub.listSites(t)).map((x) => x.title), ['Web Tests']);
  const r = await pub.removeSite(t, { root, data: d });
  assert.ok(r.removed && r.current && r.pulled.count === 1 && !fs.existsSync(path.join(base, dir)));
  await pub.mergeClientEvents(root, []);
  assert.match(fs.readFileSync(path.join(root, 'PROJEKTI/Cuerator/komentari/klients.jsonl'), 'utf8'), /k_1/);
  await assert.rejects(pub.removeSite(t, { dir: '../..', confirm: async () => true }), /Nederīgs/);
});

test('0.9.1: klienta skats versijas mapē (app-<versija>-<nospiedums>), vecais noņemts, kļūdu josla, augšupielādes secība', async () => {
  const pub = require('../core/publish');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pub91-'));
  fs.mkdirSync(path.join(root, 'PROJEKTI/Cuerator/komentari'), { recursive: true });
  const src = path.join(root, 'b.mp4');
  fs.writeFileSync(src, 'video');
  const d = P.defaults({ title: 'Tests' });
  d.cues.a = P.newCue({ title: 'Saule', shortName: 'Saule' });
  d.setlists[0].order = ['a'];
  d.publish = { key: pub.newKey() };
  const scan = { cues: { a: { active: { build: { rel: 'RENDER/BUILD/Saule_build_v3.mp4', abs: src, version: 3, mtime: 1, meta: {}, thumbs: [] } } } } };
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'site91-'));
  const dir = pub.siteDir(d);
  const S = (p) => path.join(base, dir, p);
  // kā pēc 0.9.0 publicēšanas: klienta skats saknē + kāda veca versijas mape; citi faili, ko rīks neaiztiek
  for (const f of ['js/app.js', 'js/views/cue.js', 'styles/app.css', 'assets/logo-cuerator.png', 'web-api.js', 'app-0.9.0-aaaaaa/js/app.js', 'fonts/inter/400.css', '_c/klients.jsonl', 'cits.txt', 'jsx/x.txt']) {
    fs.mkdirSync(path.dirname(S(f)), { recursive: true });
    fs.writeFileSync(S(f), 'vecs');
  }
  const mk = async (a, b) => { fs.mkdirSync(path.dirname(b), { recursive: true }); fs.copyFileSync(a, b); };
  const r = await pub.run(root, d, { target: pub.folderTarget(base), baseUrl: 'http://x', scan, makeWebCopy: mk });
  const ver = require('../package.json').version;
  assert.match(r.appDir, new RegExp(`^app-${ver.replace(/\./g, '\\.')}-[0-9a-f]{6}$`));
  assert.equal((await pub.appFiles()).dir, r.appDir, 'nospiedums nemainās, ja faili tie paši');
  for (const f of ['js/app.js', 'js/views/cue.js', 'styles/app.css', 'assets/logo-cuerator.png', 'web-api.js']) assert.ok(fs.existsSync(S(`${r.appDir}/${f}`)), f);
  const html = fs.readFileSync(S('index.html'), 'utf8');
  assert.ok(html.includes(`<script type="module" src="${r.appDir}/js/app.js">`));
  assert.ok(html.includes(`<link rel="stylesheet" href="${r.appDir}/styles/app.css">`));
  assert.ok(html.includes(`<script src="${r.appDir}/web-api.js">`));
  assert.ok(!/(href|src)="(js|styles|assets)\//.test(html), 'nekas no saknes');
  assert.ok(html.indexOf('cuerator-reload') > 0 && html.indexOf('cuerator-reload') < html.indexOf('web-api.js'), 'josla pirms lietotnes');
  assert.ok(!html.includes('Content-Security-Policy'));
  // vecais noņemts; pārējais paliek
  for (const f of ['js', 'styles', 'assets', 'web-api.js', 'app-0.9.0-aaaaaa']) assert.ok(!fs.existsSync(S(f)), `${f} noņemts`);
  for (const f of ['fonts/inter/400.css', '_c/klients.jsonl', 'cits.txt', 'jsx/x.txt', 'web/saule_build_v3.mp4']) assert.ok(fs.existsSync(S(f)), `${f} paliek`);
  assert.deepEqual(r.removed.filter((x) => !x.startsWith('web/')).sort(), ['app-0.9.0-aaaaaa/', 'assets/', 'js/', 'styles/', 'web-api.js']);
  // secība: .htaccess → video → lietotne → index.html → pub.json (klients redz jauno tikai, kad viss augšā)
  const u = r.uploaded;
  assert.equal(u[0], '.htaccess');
  assert.ok(u.indexOf('web/saule_build_v3.mp4') < u.indexOf(`${r.appDir}/js/app.js`));
  assert.ok(u.indexOf(`${r.appDir}/js/app.js`) < u.indexOf('index.html'));
  assert.equal(u[u.length - 1], 'pub.json');
  assert.equal(u[u.length - 2], 'a.json'); // 0.9.2
  assert.equal(u[u.length - 3], 'index.html');
  // atkārtoti — tikai pub.json, nekas netiek noņemts
  const r2 = await pub.run(root, d, { target: pub.folderTarget(base), baseUrl: 'http://x', scan, makeWebCopy: mk });
  assert.deepEqual(r2.uploaded, ['pub.json']);
  assert.deepEqual(r2.removed, []);
  // ar paroli: .htpasswd augšupielādē pirms .htaccess (citādi starplaikā serveris atbildētu ar kļūdu)
  d.publish = { ...d.publish, password: 'x', serverDir: '/srv/x' };
  const r3 = await pub.run(root, d, { target: pub.folderTarget(base), baseUrl: 'http://x', scan, makeWebCopy: mk });
  assert.equal(r3.uploaded[0], '_c/.htpasswd');
  assert.equal(r3.uploaded[1], '.htaccess');
  // web skatītājs bez versijas mapes (vecā signatūra) — kā līdz šim
  assert.ok((await pub.webIndex()).includes('<script type="module" src="js/app.js">'));
});

test('0.9.2: a.json — -8 izmaiņas klienta komentāros klientam automātiski; stāvokļa notikumiem id', async () => {
  const pub = require('../core/publish');
  const C = require('../core/comments');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pub92-'));
  const kdir = path.join(root, 'PROJEKTI/Cuerator/komentari');
  fs.mkdirSync(kdir, { recursive: true });
  const src = path.join(root, 'b.mp4');
  fs.writeFileSync(src, 'video');
  const d = P.defaults({ title: 'Tests' });
  d.cues.a = P.newCue({ title: 'Saule', shortName: 'Saule' });
  d.setlists[0].order = ['a'];
  d.publish = { key: pub.newKey() };
  const scan = { cues: { a: { active: { build: { rel: 'RENDER/BUILD/Saule_build_v3.mp4', abs: src, version: 3, mtime: 1, meta: {}, thumbs: [] } } } } };
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'site92-'));
  const dir = pub.siteDir(d);
  const A = () => JSON.parse(fs.readFileSync(path.join(base, dir, 'a.json'), 'utf8'));
  // klienta komentārs (kā ievilkts no servera) + -8 iekšējais
  fs.writeFileSync(path.join(kdir, 'klients.jsonl'), JSON.stringify({ type: 'comment', id: 'k_kl1', author: 'klients', cue: 'a', tcIn: 10, fps: 25, text: 'Klienta', at: '2026-12-04T10:00:00.000Z' }) + '\n');
  const own = await C.append(root, 'minus8', { type: 'comment', cue: 'a', tcIn: 5, fps: 25, text: 'Iekšējais' });
  const mk = async (a, b) => { fs.mkdirSync(path.dirname(b), { recursive: true }); fs.copyFileSync(a, b); };
  // nav publicēts → neko nedara
  let opened = 0;
  const open = async () => { opened++; return pub.folderTarget(base); };
  assert.equal((await pub.syncAuthor(root, d, open)).skipped, 'nav publicēts');
  await pub.run(root, d, { target: pub.folderTarget(base), baseUrl: 'http://x', scan, makeWebCopy: mk });
  d.publish = { ...d.publish, lastAt: new Date().toISOString() };
  assert.deepEqual(A(), { format: 'cuerator-a', version: 1, events: [] }, 'publicējot — a.json');
  // nekas nav mainījies → serverim nepieslēdzas
  assert.ok((await pub.syncAuthor(root, d, open)).unchanged);
  assert.equal(opened, 0);
  // -8 iekšējā komentāra izmaiņa klientu neskar → nepieslēdzas
  const st0 = await C.append(root, 'minus8', { type: 'state', comment: own.id, state: 'done' });
  assert.match(st0.id, /^s_/, 'stāvokļa notikumam id');
  assert.ok((await pub.syncAuthor(root, d, open)).unchanged);
  assert.equal(opened, 0);
  // -8 izdzēš klienta komentāru → a.json ar "hidden"; vienreiz
  await C.append(root, 'minus8', { type: 'state', comment: 'k_kl1', state: 'hidden' });
  const r1 = await pub.syncAuthor(root, d, open);
  assert.ok(r1.uploaded);
  assert.equal(opened, 1);
  assert.deepEqual(A().events.map((e) => [e.type, e.comment, e.state, e.author]), [['state', 'k_kl1', 'hidden', 'minus8']]);
  assert.match(A().events[0].id, /^s_/);
  assert.ok((await pub.syncAuthor(root, d, open)).unchanged);
  assert.equal(opened, 1);
  // bez interneta → kļūda; nākamā reize mēģina vēlreiz (nospiedums vēl atšķiras)
  await C.append(root, 'minus8', { type: 'state', comment: 'k_kl1', state: 'open' }); // "Atjaunot"
  await C.append(root, 'minus8', { type: 'reply', replyTo: 'k_kl1', text: 'Izlabošu' });
  await assert.rejects(pub.syncAuthor(root, d, async () => { throw new Error('ENOTFOUND'); }), /ENOTFOUND/);
  assert.ok((await pub.syncAuthor(root, d, open)).uploaded);
  assert.deepEqual(A().events.map((e) => e.type + ':' + (e.state || e.text)), ['state:hidden', 'state:open', 'reply:Izlabošu']);
  // klienta skats (tas pats salikums): atjaunots, ar atbildi
  const folded = C.fold([...A().events, ...fs.readFileSync(path.join(kdir, 'klients.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))]);
  assert.equal(folded.find((c) => c.id === 'k_kl1').state, 'open');
  assert.equal(folded.find((c) => c.id === 'k_kl1').replies.length, 1);
  // vienlaikus vairākas reizes → viena augšupielāde (pa vienam)
  await C.append(root, 'minus8', { type: 'state', comment: 'k_kl1', state: 'done' });
  const before = opened;
  const rr = await Promise.all([pub.syncAuthor(root, d, open), pub.syncAuthor(root, d, open), pub.syncAuthor(root, d, open)]);
  assert.equal(opened - before, 1);
  assert.equal(rr.filter((x) => x.uploaded).length, 1);
  // atkārtota publicēšana: a.json nemainīts → netiek augšupielādēts vēlreiz
  const r2 = await pub.run(root, d, { target: pub.folderTarget(base), baseUrl: 'http://x', scan, makeWebCopy: mk });
  assert.ok(!r2.uploaded.includes('a.json'));
  // vecie notikumi bez id joprojām nolasās
  assert.equal(C.fold([{ type: 'comment', id: 'k1', text: 'x', at: '1' }, { type: 'state', comment: 'k1', state: 'done', author: 'minus8', at: '2' }])[0].state, 'done');
});

test('0.9.2: api.php — klienta stāvokļa notikumam id (dotais vai servera)', { skip: !(() => { try { require('child_process').execFileSync('php', ['-v']); return true; } catch { return false; } })() && 'nav php' }, async () => {
  const { spawn } = require('child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'api92-'));
  fs.copyFileSync(path.join(__dirname, '../web/api.php'), path.join(dir, 'api.php'));
  const port = 19000 + Math.floor(Math.random() * 1000);
  const srv = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', dir], { stdio: 'ignore' });
  try {
    await new Promise((r) => setTimeout(r, 400));
    const post = async (body) => { const r = await fetch(`http://127.0.0.1:${port}/api.php`, { method: 'POST', body: JSON.stringify(body) }); return { status: r.status, j: await r.json() }; };
    const c1 = (await post({ type: 'comment', cue: 'a', text: 'A', tcIn: 1 })).j;
    const c2 = (await post({ type: 'comment', cue: 'a', text: 'B', tcIn: 2 })).j;
    const s1 = await post({ type: 'state', comment: c1.id, state: 'hidden', id: 's_mansid1234' });
    assert.equal(s1.status, 200);
    assert.equal(s1.j.id, 's_mansid1234', 'klienta dotais id');
    const s2 = await post({ type: 'state', comment: c2.id, state: 'hidden', id: '<b>slikts</b>' });
    assert.match(s2.j.id, /^s_[a-z0-9]+$/, 'nederīgs → servera id');
    const s3 = await post({ type: 'state', comment: c2.id, state: 'hidden' });
    assert.match(s3.j.id, /^s_[a-z0-9]+$/, 'nav → servera id');
    const all = await (await fetch(`http://127.0.0.1:${port}/api.php`)).json();
    assert.ok(all.every((e) => e.id), 'visiem notikumiem id');
  } finally { srv.kill(); }
});

test('0.9.5: logo — viens .dmg, Cuerator logo noklusējumā, savs logo klienta lapā (pub.json logo); favicon', async () => {
  const pkg = require('../package.json');
  assert.equal(pkg.brand, undefined, '0.9.5: zīmola atzīmes vairs nav');
  assert.ok(!fs.existsSync(path.join(__dirname, '../core/brand.js')));
  const pub = require('../core/publish');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'logo95-'));
  const d = P.defaults({ title: 'Logo' });
  d.publish = { key: 'abcdefghij' };
  d.authors = { minus8: '-8' };
  const r0 = pub.buildPub(root, d, { cues: {}, stage: {} }, []);
  assert.equal(r0.pub.logo, undefined, 'bez sava logo — Cuerator logo (pub.json bez logo)');
  assert.equal(r0.pub.brand, undefined);
  assert.deepEqual(r0.pub.data.authors, { minus8: '-8' }, 'autoru vārdi klienta lapai');
  const logo = path.join(root, 'mans.PNG');
  fs.writeFileSync(logo, 'x');
  const r1 = pub.buildPub(root, d, { cues: {}, stage: {} }, [], { logo });
  assert.equal(r1.pub.logo, 'logo.png');
  assert.ok(r1.media.some((m) => m.remote === 'logo.png' && m.local === logo), 'logo augšupielādējas');
  const app = await pub.appFiles();
  const rels = app.list.map((f) => f.rel);
  assert.ok(rels.includes('assets/logo-cuerator.png') && !rels.includes('assets/logo-8.png') && rels.includes('assets/favicon.png'));
  const html = await pub.webIndex(app.dir);
  assert.ok(html.includes(`<link rel="icon" type="image/png" href="${app.dir}/assets/favicon.png">`), 'favicon no versijas mapes');
  assert.equal(pkg.build.mac.identity, '-');
  assert.equal(pkg.build.mac.icon, 'Cuerator.icns');
  assert.ok(fs.existsSync(path.join(__dirname, '..', pkg.build.directories.buildResources, 'Cuerator.icns')));
  const dist = fs.readFileSync(path.join(__dirname, '../scripts/dist.sh'), 'utf8');
  assert.ok(!dist.includes('extraMetadata.brand') && dist.includes('build build "Cuerator-$V.dmg"'));
});

test('0.9.5: iestatījumi — autors (id/vārds), savs logo (kopija, atjaunot), project.json authors', async () => {
  const S = require('../core/settings');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'set95-'));
  let s = await S.load(dir);
  assert.deepEqual(s.author, { id: 'autors', name: '' });
  assert.equal(s.saved, false);
  s = await S.saveAuthor(dir, { name: '-8', id: 'minus8' });
  assert.deepEqual(s.author, { id: 'minus8', name: '-8' });
  assert.equal((await S.load(dir)).saved, true);
  assert.equal((await S.saveAuthor(dir, { name: 'Jānis Bērziņš' })).author.id, 'janis-berzins', 'id no vārda');
  assert.equal((await S.saveAuthor(dir, { name: '-8' })).author.id, '8');
  assert.equal((await S.saveAuthor(dir, { name: 'X', id: 'klients' })).author.id, 'x', 'klients — rezervēts');
  assert.equal((await S.saveAuthor(dir, { name: '', id: '../../a b' })).author.id, 'a-b');
  // logo — kopija iestatījumu mapē; oriģināls paliek; nepareizs tips — kļūda
  const src = path.join(dir, 'src.png'); fs.writeFileSync(src, 'png');
  s = await S.setLogo(dir, src);
  assert.equal(s.logo, 'logo.png');
  assert.ok(fs.existsSync(src) && fs.existsSync(path.join(dir, 'logo.png')));
  assert.equal(S.logoPath(dir, s), path.join(dir, 'logo.png'));
  const svg = path.join(dir, 'src.svg'); fs.writeFileSync(svg, '<svg/>');
  s = await S.setLogo(dir, svg);
  assert.equal(s.logo, 'logo.svg');
  assert.ok(!fs.existsSync(path.join(dir, 'logo.png')), 'iepriekšējais paša logo fails noņemts');
  await assert.rejects(S.setLogo(dir, path.join(dir, 'iestatijumi.json')), /PNG/);
  s = await S.resetLogo(dir);
  assert.equal(s.logo, null);
  assert.ok(!fs.existsSync(path.join(dir, 'logo.svg')) && fs.existsSync(svg));
  assert.equal(S.normalize({ logo: '../x.png' }).logo, null, 'tikai faila nosaukums');
  // project.json authors — saglabājas, tukšie izmesti
  const d = P.normalize({ ...P.defaults({ title: 'A' }), authors: { minus8: '-8', tuks: ' ', x: 5 } });
  assert.deepEqual(d.authors, { minus8: '-8' });
  assert.deepEqual(P.normalize(P.defaults({ title: 'B' })).authors, {});
  // klienta komentāru autora notikumi saglabā savu id (0.9.4: visi kļuva par "minus8")
  const pub = require('../core/publish');
  const ev = [{ type: 'comment', id: 'k1', author: 'klients' }, { type: 'reply', id: 'r1', replyTo: 'k1', author: 'janis' }];
  assert.equal(pub.authorEvents(ev)[0].author, 'janis');
});

test('0.9.5: references klientam (refsClient) — kopiju plāns, pub.json tikai atzīmētās', async () => {
  const C = require('../core/client');
  const pub = require('../core/publish');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'refs95-'));
  const d = P.defaults({ title: 'Skices' });
  await ops.applySetlist(null, d, parseSetlist('1. Saule'));
  const id = Object.keys(d.cues)[0];
  d.cues[id].shortName = 'Saule';
  const nd = P.normalize(d);
  assert.deepEqual(nd.cues[id].refsClient, [], 'noklusējums — klients neredz neko');
  nd.cues[id].refsClient = ['M/Saule/references/a.png', 'M/Saule/references/v.mov', 'M/Saule/references/noņemts.png'];
  const src = path.join(root, 'src'); fs.mkdirSync(src);
  const mk = (n) => { const f = path.join(src, n); fs.writeFileSync(f, 'x'); return f; };
  const scan = { cues: { [id]: { active: {}, roles: {}, ideas: [
    { rel: 'M/Saule/references/a.png', name: 'a.png', kind: 'image', abs: mk('a.png'), mtime: 1 },
    { rel: 'M/Saule/references/b.png', name: 'b.png', kind: 'image', abs: mk('b.png'), mtime: 1 },
    { rel: 'M/Saule/references/v.mov', name: 'v.mov', kind: 'video', abs: mk('v.mov'), mtime: 1, thumbs: [], meta: { duration: 4, codec: 'prores' } },
  ] } }, stage: {} };
  const plan = C.refCopyPlan(root, nd, scan);
  assert.deepEqual(plan.map((x) => [x.kind, x.remote]), [['image', 'skices/saule_a.jpg'], ['video', 'skices/saule_v.mp4']], 'tikai atzīmētās un redzamās; video → mp4');
  assert.ok(plan.every((x) => !x.ready && x.abs.includes(path.join('WEB', 'skices'))));
  // pub.json: tikai tās kopijas, kas izveidotas
  fs.mkdirSync(path.dirname(plan[0].abs), { recursive: true });
  fs.writeFileSync(plan[0].abs, 'jpg');
  nd.publish = { key: 'abcdefghij' };
  const r = pub.buildPub(root, nd, scan, []);
  const ideas = r.pub.scan.cues[id].ideas;
  assert.deepEqual(ideas.map((x) => [x.kind, x.url]), [['image', 'skices/saule_a.jpg']]);
  // 0.9.6 (ideja 13): origRel — klienta komentārs pie skices nonāk pie oriģinālās references
  assert.deepEqual(ideas.map((x) => x.origRel), ['M/Saule/references/a.png']);
  assert.deepEqual(r.pub.data.cues[id].refsClient, ['skices/saule_a.jpg']);
  assert.ok(r.media.some((m) => m.remote === 'skices/saule_a.jpg'));
  assert.ok(!JSON.stringify(r.pub).includes(src), 'bez lokāliem ceļiem');
  // bez atzīmēm — klientam nekas
  nd.cues[id].refsClient = [];
  assert.deepEqual(pub.buildPub(root, nd, scan, []).pub.scan.cues[id].ideas, []);
});

test('0.9.5: publiskais kods — nav servera datu un personīgu ceļu', () => {
  const { execFileSync } = require('child_process');
  const root = path.join(__dirname, '..');
  if (!fs.existsSync(path.join(root, '.git'))) return; // nav git mapes (piem. kopija bez vēstures) — pārbaude tikai repozitorijā
  let out = '';
  try {
    out = execFileSync('git', ['grep', '-n', '-I', '--untracked', '-E', 'ftp\\.minus8|cuerator@minus8|minus8\\.lv/cuerator|ILoVeyOu|/Volumes/|Supernova', '--', '.', ':!test/core.test.js', ':!node_modules'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch (e) { if (e.status !== 1) throw e; } // 1 = nekas nav atrasts
  assert.equal(out, '', out);
});

// ---------- 0.9.4 ----------
const refsLib = require('../core/refs');

test('0.9.4: references secība (orderRefs / pruneOrder / replaceInOrder)', () => {
  const f = (rel, mtime) => ({ rel, name: rel.split('/').pop(), mtime });
  const files = [f('a/references/1.png', 10), f('a/references/2.mp4', 20), f('a/references/3.png', 30)];
  // bez secības — pēc mtime augošā (jaunie beigās)
  assert.deepEqual(refsLib.orderRefs(files, []).map((x) => x.name), ['1.png', '2.mp4', '3.png']);
  // saglabātā secība, nepastāvošie izlaisti, jaunie (nav sarakstā) beigās
  assert.deepEqual(refsLib.orderRefs(files, ['a/references/3.png', 'a/references/nav.png', 'a/references/1.png']).map((x) => x.name), ['3.png', '1.png', '2.mp4']);
  // saglabājot: paslēptais paliek beigās, dzēstais (diskā nav) pazūd
  assert.deepEqual(refsLib.pruneOrder(['x', 'z'], ['y', 'x', 'gone'], ['x', 'y', 'z']), ['x', 'z', 'y']);
  // aizstāšana: jaunais ieņem vecā vietu
  assert.deepEqual(refsLib.replaceInOrder(['a', 'b', 'c'], 'b', 'n'), ['a', 'n', 'c']);
  assert.deepEqual(refsLib.replaceInOrder(['a'], 'zz', 'n'), ['a', 'n']);
  assert.deepEqual(refsLib.move(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a']);
});

test('0.9.4 (8): jauna numura mape uzreiz ar references/; _kopejie bez tās; esošajām pievieno tikai references/', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuerator-094-'));
  const data = await ops.bootstrap(dir);
  await P.save(dir, data);
  await ops.applySetlist(dir, data, parseSetlist('1. Saule\n2. Jūra'));
  const cue = Object.values(data.cues)[0];
  for (const sub of ['audio', 'bildes', 'prerender', 'stock', 'references']) assert.ok(fs.existsSync(path.join(dir, cue.folder, sub)), sub);
  assert.ok(!fs.existsSync(path.join(dir, 'MATERIALI/_kopejie/references')), '_kopejie nedrīkst iegūt references/');
  // vecs projekts: numura mape bez references/ → missingStructure paziņo, ensureStructure pievieno TIKAI references/
  fs.rmSync(path.join(dir, cue.folder, 'references'), { recursive: true });
  fs.writeFileSync(path.join(dir, cue.folder, 'stock', 'x.txt'), 'x');
  assert.ok(P.missingStructure(dir, data).some((m) => /references/.test(m)));
  const created = await P.ensureStructure(dir, data);
  assert.ok(created.includes(`${cue.folder}/references`));
  assert.ok(fs.existsSync(path.join(dir, cue.folder, 'stock', 'x.txt')), 'esošais netiek aiztikts');
  assert.deepEqual(P.missingStructure(dir, data), []);
});

test('0.9.4 (9, 7): video references scan — nekad nav versija/render; secība; noņemšana', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuerator-094b-'));
  const data = await ops.bootstrap(dir);
  await P.save(dir, data);
  await ops.applySetlist(dir, data, parseSetlist('1. Saule'));
  const [id, cue] = Object.entries(data.cues)[0];
  const refs = path.join(dir, cue.folder, 'references');
  const put = (n, t) => { fs.writeFileSync(path.join(refs, n), n); fs.utimesSync(path.join(refs, n), t, t); };
  put('a.png', 1000); put('b_build_v9.mp4', 2000); put('c.mov', 3000); put('d.pdf', 4000);
  let s = await scan(dir, data);
  assert.deepEqual(s.cues[id].ideas.map((f) => f.name), ['a.png', 'b_build_v9.mp4', 'c.mov']); // pdf neņem
  assert.deepEqual(s.cues[id].ideas.map((f) => f.kind), ['image', 'video', 'video']);
  assert.equal(Object.keys(s.cues[id].roles).length, 0, 'video reference nav render/versija pat ar build nosaukumu');
  assert.equal(s.unattached.length, 0);
  // secība
  data.cues[id].refOrder = [`${cue.folder}/references/c.mov`, `${cue.folder}/references/a.png`];
  s = await scan(dir, data);
  assert.deepEqual(s.cues[id].ideas.map((f) => f.name), ['c.mov', 'a.png', 'b_build_v9.mp4']);
  // noņemt no rīka: fails diskā paliek, tiek parādīts hiddenFiles
  data.cues[id].ignoredFiles.push(`${cue.folder}/references/a.png`);
  s = await scan(dir, data);
  assert.deepEqual(s.cues[id].ideas.map((f) => f.name), ['c.mov', 'b_build_v9.mp4']);
  assert.equal(s.cues[id].hiddenFiles.length, 1);
  assert.ok(fs.existsSync(path.join(refs, 'a.png')));
});

test('0.9.4 (9): dropOnCue — video → prerender/, ar target "references" → references/', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuerator-094c-'));
  const data = await ops.bootstrap(dir);
  await P.save(dir, data);
  await ops.applySetlist(dir, data, parseSetlist('1. Saule'));
  const [id, cue] = Object.entries(data.cues)[0];
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'cuerator-src-'));
  fs.writeFileSync(path.join(src, 'ref1.mp4'), 'video-1');
  fs.writeFileSync(path.join(src, 'ref2.mp4'), 'video-2');
  const r1 = await intake.dropOnCue(dir, data, id, [path.join(src, 'ref1.mp4')]);
  assert.ok(r1.done[0].to.startsWith(`${cue.folder}/prerender/`));
  const r2 = await intake.dropOnCue(dir, data, id, [path.join(src, 'ref2.mp4')], { target: 'references' });
  assert.ok(r2.done[0].to.startsWith(`${cue.folder}/references/`));
  const r3 = await intake.dropOnCue(dir, data, id, [path.join(src, 'ref2.mp4')], { target: 'references' });
  assert.equal(r3.skipped.length, 1, 'tāds pats fails jau ir → izlaists');
});

test('0.9.4 (K5): jaunais ffprobe nolasa H.264 / ProRes / HAP; proxy tikai neatskaņojamiem kodekiem', async (t) => {
  const media = require('../core/media');
  const { execFileSync } = require('child_process');
  const { ffprobe, ffmpeg } = media.findBinaries();
  if (!ffprobe || !ffmpeg) return t.skip('nav ffprobe/ffmpeg');
  try { execFileSync(ffmpeg, ['-version'], { stdio: 'ignore' }); execFileSync(ffprobe, ['-version'], { stdio: 'ignore' }); } catch { return t.skip('ffmpeg/ffprobe šeit nav palaižams (cita platforma)'); }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuerator-094d-'));
  const mk = (name, args) => { const out = path.join(dir, name); execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=320x180:d=1:r=25', ...args, out]); return out; };
  const h264 = mk('a.mp4', ['-c:v', 'libx264', '-pix_fmt', 'yuv420p']);
  let prores = null;
  try { prores = mk('b.mov', ['-c:v', 'prores_ks', '-profile:v', '3']); } catch { /* nav kodeka */ }
  const m = await media.probe(h264);
  assert.equal(m.codec, 'h264');
  assert.equal(m.width, 320);
  assert.equal(media.needsProxy(m), false);
  if (prores) {
    const mp = await media.probe(prores);
    assert.equal(mp.codec, 'prores');
    assert.equal(media.needsProxy(mp), true);
    // playable: ProRes → proxy mp4 kešatmiņā; avots neskarts
    const data = await ops.bootstrap(dir);
    await P.save(dir, data);
    const rel = 'b.mov';
    const r = await refsLib.playable(dir, rel);
    assert.equal(r.proxy, true);
    assert.ok(r.abs && fs.existsSync(r.abs) && r.abs.endsWith('.mp4'));
    assert.ok(r.abs.includes(path.join('cache', 'refs')));
    assert.ok(fs.existsSync(prores));
    const n = await refsLib.playable(dir, 'a.mp4');
    assert.equal(n.proxy, false);
  }
});

test('0.9.4 (K5): findBinaries lieto @ffprobe-installer/ffprobe (nevis ffprobe-static)', () => {
  const pkg = require('../package.json');
  assert.ok(pkg.dependencies['@ffprobe-installer/ffprobe']);
  assert.ok(!pkg.dependencies['ffprobe-static']);
  assert.ok(!/ffprobe-static/.test(fs.readFileSync(path.join(__dirname, '../core/media.js'), 'utf8').replace(/\/\/.*$/gm, '')));
  assert.ok(!/ffprobe-static/.test(fs.readFileSync(path.join(__dirname, '../scripts/dist.sh'), 'utf8')));
});
