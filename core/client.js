'use strict';
// Klientu daļas pamati (0.6). 2. posmā: "Publicēt klientam" → web kopijas + šie dati uz autora serveri (MochaHost).
// Šeit — tikai lokāli, bez publicēšanas:
//   clientData()    — projekta dati klientam: bez failu ceļiem, īsajiem nosaukumiem, tehniskajiem datiem, iekšējiem
//                     komentāriem un autora statusiem (tas pats, ko rāda "Klienta skats" Cuerator);
//   webCopyPlan()   — kuras web kopijas vajag (build + stage aktīvās versijas) un kā tās sauksies;
//   makeWebCopy()   — viena web kopija ar ffmpeg (≤1920 px plata, H.264, AAC, faststart);
//   stageCopyPlan() — 0.9: skatuves bildes klientam (JPEG ≤2560 px) + PDF rasējumi (oriģināls);
//   makeImageCopy() — 0.9: viena bildes web kopija (ffmpeg; macOS — ja ffmpeg nevar, sips).
// 0.9 (-8 ideja): web kopijas glabājas renderu mapē RENDER/WEB/ (iestatāms: settings.folders.web), bildes — RENDER/WEB/skatuve/.
// Tie ir rīka paša faili (izmetami): mapi var droši izdzēst — nākamajā publicēšanā kopijas izveidojas no jauna.
// Skenēšana un mapes vērošana RENDER/WEB ignorē (citādi saule_build_v3.mp4 izskatītos pēc build versijas).

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { execFile } = require('child_process');
const P = require('./project');
const names = require('./names');
const media = require('./media');

const WEB_DIR = 'web'; // mape serverī (un līdz 0.8 — arī lokāli PROJEKTI/Cuerator/web/)
const STAGE_DIR = 'skatuve'; // 0.9: skatuves bildes — serverī skatuve/, lokāli RENDER/WEB/skatuve/
const REFS_DIR = 'skices'; // 0.9.5: references ar "Rādīt klientam" — serverī skices/, lokāli RENDER/WEB/skices/
const ROLES = ['build', 'stage'];

/** Lokālā web kopiju mape: RENDER/WEB (vai settings.folders.web). */
function webDir(root, data) {
  const F = (data && data.settings && data.settings.folders) || P.DEFAULT_FOLDERS;
  return P.resolveCI(root, F.web || P.DEFAULT_FOLDERS.web);
}

/**
 * Vienreiz (0.9): līdz 0.8 web kopijas bija PROJEKTI/Cuerator/web/ → pārvieto uz RENDER/WEB/ (rīka paši faili — drīkst).
 * Pārvietojot mtime paliek tas pats → serverī nekas netiek augšupielādēts no jauna. Ja pārvietot neizdodas (cits disks,
 * fails jau ir) — vecā kopija paliek, jaunā izveidosies no jauna. Tukšo veco mapi noņem.
 */
async function migrateWebCopies(root, data) {
  const old = path.join(P.toolDir(root), WEB_DIR);
  let list;
  try { list = (await fsp.readdir(old)).filter((n) => /\.mp4$/i.test(n)); } catch { return { moved: 0 }; }
  const dir = webDir(root, data);
  await fsp.mkdir(dir, { recursive: true });
  let moved = 0;
  for (const n of list) {
    const to = path.join(dir, n);
    if (fs.existsSync(to)) continue;
    try { await fsp.rename(path.join(old, n), to); moved++; } catch { /* paliek — izveidosies no jauna */ }
  }
  try { if (!(await fsp.readdir(old)).filter((n) => !n.startsWith('.')).length) await fsp.rm(old, { recursive: true, force: true }); } catch { /* nav kritiski */ }
  if (moved) await P.journal(root, 'web-copies-move', { from: path.relative(root, old), to: path.relative(root, dir), files: moved }).catch(() => {});
  return { moved };
}

/** Web kopijas nosaukums: <īsais>_<loma>_v<n>.mp4 (mazie burti, bez garumzīmēm). */
function webName(cue, role, f) {
  const base = (names.stripDiacritics ? names.stripDiacritics(cue.shortName) : cue.shortName).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  // apzināti bez nulles (v4, nevis v04): klients nosaukumu neredz, un jau publicētie video nav jāaugšupielādē no jauna
  return `${base}_${role}_v${f.version || 1}.mp4`;
}

/** Kuras web kopijas vajag publicēšanai (aktīvās build un stage versijas). */
function webCopyPlan(root, data, scan) {
  const out = [];
  const dir = webDir(root, data);
  for (const id of P.activeOrder(data)) {
    const s = scan.cues[id];
    if (!s) continue;
    for (const role of ROLES) {
      const f = s.active[role];
      if (!f) continue;
      const name = webName(data.cues[id], role, f);
      const abs = path.join(dir, name);
      let ready = false;
      try { ready = fs.statSync(abs).mtimeMs >= f.mtime; } catch { /* vēl nav */ }
      out.push({ cue: id, role, version: f.version, src: f.abs, srcRel: f.rel, name, abs, ready });
    }
  }
  return out;
}

/** Drošs faila nosaukuma gabals: mazie burti, bez garumzīmēm. */
const safe = (t) => (names.stripDiacritics ? names.stripDiacritics(t) : t).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'x';

/**
 * 0.9: skatuves bildes klientam (SKATUVE bildes + mapping; "noņemtās no rīka" scan jau izlaidis) → JPEG web kopijas
 * RENDER/WEB/skatuve/<apakšmape>_<nosaukums>.jpg (oriģināli var būt lieli PNG/TIFF/PSD). PDF rasējumi — oriģināls
 * (pārlūks tos atver); DWG, 3D modeļi u.c. pārlūkā neatveras — klientam nerāda.
 * Atgriež { images: [{ kind: 'images'|'mapping', src, rel, name, file, abs, remote, ready, size2 }], docs: [{ src, rel, name, remote }] }.
 */
function stageCopyPlan(root, data, scan) {
  const st = (scan && scan.stage) || {};
  const F = data.settings.folders;
  const dir = path.join(webDir(root, data), STAGE_DIR);
  const sub = (f) => {
    const parts = f.rel.slice(String(F.stageDir).length + 1).split('/');
    return parts.length > 1 ? parts[0] : '';
  };
  const taken = new Set();
  const uniq = (base, ext) => { let n = `${base}${ext}`; for (let k = 2; taken.has(n); k++) n = `${base}_${k}${ext}`; taken.add(n); return n; };
  const images = [];
  for (const kind of ['images', 'mapping']) {
    for (const f of [...(st[kind] || [])].sort((a, b) => a.rel.localeCompare(b.rel))) {
      const file = uniq(`${safe(sub(f) || 'skatuve')}_${safe(path.basename(f.name, path.extname(f.name)))}`, '.jpg');
      const abs = path.join(dir, file);
      let ready = false;
      try { ready = fs.statSync(abs).mtimeMs >= f.mtime; } catch { /* vēl nav */ }
      images.push({ kind, src: f.abs, rel: [sub(f), f.name].filter(Boolean).join('/'), name: f.name, file, abs, remote: `${STAGE_DIR}/${file}`, ready, mtime: f.mtime, size2: f.size2 || null });
    }
  }
  const docs = [];
  for (const f of [...(st.docs || [])].filter((x) => /\.pdf$/i.test(x.name)).sort((a, b) => a.rel.localeCompare(b.rel))) {
    const file = uniq(`${safe(sub(f) || 'skatuve')}_${safe(path.basename(f.name, path.extname(f.name)))}`, '.pdf');
    docs.push({ src: f.abs, rel: [sub(f), f.name].filter(Boolean).join('/'), name: f.name, remote: `${STAGE_DIR}/${file}`, size: f.size });
  }
  return { images, docs };
}

/**
 * 0.9.5 (ideja 10): references, kam ieslēgts "Rādīt klientam" (cues.<id>.refsClient) → web kopijas RENDER/WEB/skices/:
 * bildes — JPEG (makeImageCopy), video — H.264 mp4 (makeWebCopy). Tikai redzamās (scan.ideas — noņemtās no rīka izlaistas),
 * secībā kā rīkā. Atgriež [{ cue, kind, src, rel, name, file, abs, remote, ready, thumb, duration }].
 */
function refCopyPlan(root, data, scan) {
  const out = [];
  const dir = path.join(webDir(root, data), REFS_DIR);
  for (const id of P.activeOrder(data)) {
    const c = data.cues[id];
    const want = new Set((c && c.refsClient) || []);
    const s = scan && scan.cues && scan.cues[id];
    if (!want.size || !s) continue;
    for (const f of s.ideas || []) {
      if (!want.has(f.rel)) continue;
      const video = f.kind === 'video';
      const file = `${safe(c.shortName || id)}_${safe(path.basename(f.name, path.extname(f.name)))}${video ? '.mp4' : '.jpg'}`;
      const abs = path.join(dir, file);
      let ready = false;
      try { ready = fs.statSync(abs).mtimeMs >= f.mtime; } catch { /* vēl nav */ }
      out.push({ cue: id, kind: video ? 'video' : 'image', src: f.abs, rel: f.rel, name: f.name, file, abs, remote: `${REFS_DIR}/${file}`, ready,
        thumb: video && f.thumbs && f.thumbs[0] ? f.thumbs[0] : null, duration: (f.meta && f.meta.duration) || null });
    }
  }
  return out;
}

/** Projekta dati klientam (bez failu ceļiem un iekšējās informācijas). */
function clientData(data, scan) {
  const order = P.activeOrder(data);
  const p = data.project;
  return {
    schemaVersion: 1,
    project: {
      title: p.title, type: p.type, venue: p.venue || '', client: p.client || '',
      event: { date: p.event.date || null, time: p.event.time || null },
    },
    cues: order.map((id, i) => {
      const c = data.cues[id];
      const s = scan && scan.cues[id];
      const media = {};
      for (const role of ROLES) {
        const f = s && s.active[role];
        if (!f) continue;
        const m = f.meta || {};
        media[role] = { version: f.version, web: `${WEB_DIR}/${webName(c, role, f)}`, duration: m.duration || null, width: m.width || null, height: m.height || null };
      }
      return {
        id, nr: i + 1, title: c.title, artist: c.artist || '', type: c.type,
        status: media.build || media.stage ? 'review' : 'novideo', // klientam: "Gaida apstiprinājumu" / "Vēl nav video"
        media,
      };
    }),
    comments: [], // 2. posms: tikai publiskie (visibility: "public") un klienta komentāri
  };
}

/** Viena web kopija ar ffmpeg. Pieņemts: ffmpeg jau ir (to lieto kadriem); DXV/HAP avotiem — no build/stage (H.264), nevis server. */
function makeWebCopy(src, out, { maxWidth = 1920, crf = 23 } = {}) {
  return new Promise((resolve, reject) => {
    const tmp = `${out}.tmp.mp4`;
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const args = ['-v', 'error', '-y', '-i', src,
      '-vf', `scale='min(${maxWidth},iw)':-2`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf), '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', tmp];
    const bin = media.findBinaries().ffmpeg;
    if (!bin) { reject(new Error('ffmpeg nav atrasts')); return; }
    execFile(bin, args, { timeout: 30 * 60 * 1000 }, async (err, _o, stderr) => {
      if (err) { await fsp.unlink(tmp).catch(() => {}); reject(new Error(String(stderr || err.message).trim().split('\n').pop())); return; }
      await fsp.rename(tmp, out);
      resolve(out);
    });
  });
}

/**
 * 0.9: bildes web kopija — JPEG, ne lielāka par 2560 px (garākā mala), krāsas sRGB / 8 bit.
 * ffmpeg (PNG, JPEG, TIFF, BMP, WEBP, GIF — pirmais kadrs); ja tas nevar (piem. PSD, HEIC) un ir macOS — sips (pieņemts).
 */
function makeImageCopy(src, out, { max = 2560, q = 3 } = {}) {
  const tmp = `${out}.tmp.jpg`;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const run = (bin, args) => new Promise((resolve, reject) => execFile(bin, args, { timeout: 5 * 60 * 1000 }, (err, _o, stderr) => (err ? reject(new Error(String(stderr || err.message).trim().split('\n').pop())) : resolve())));
  const ff = async () => {
    const bin = media.findBinaries().ffmpeg;
    if (!bin) throw new Error('ffmpeg nav atrasts');
    await run(bin, ['-v', 'error', '-y', '-i', src, '-frames:v', '1',
      '-vf', `scale='min(${max},iw)':'min(${max},ih)':force_original_aspect_ratio=decrease,format=yuvj420p`, '-q:v', String(q), tmp]);
  };
  const sips = () => run('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '80', '-Z', String(max), src, '--out', tmp]);
  return (async () => {
    try { await ff(); } catch (e) {
      await fsp.unlink(tmp).catch(() => {});
      if (process.platform !== 'darwin' || !fs.existsSync('/usr/bin/sips')) throw e;
      await sips();
    }
    await fsp.rename(tmp, out);
    return out;
  })().catch(async (e) => { await fsp.unlink(tmp).catch(() => {}); throw e; });
}

module.exports = { clientData, webCopyPlan, makeWebCopy, webName, webDir, migrateWebCopies, stageCopyPlan, refCopyPlan, makeImageCopy, WEB_DIR, STAGE_DIR, REFS_DIR };
