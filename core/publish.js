'use strict';
// Publicēšana klientam (0.7): klienta skats + web kopijas uz autora serveri (MochaHost, FTP) un klienta komentāri atpakaļ.
//
// Serverī (FTP konta saknē = public_html/cuerator/):
//   <projekts>-<atslēga>/            — viens projekts; saite, ko nevar uzminēt
//     index.html                     — klienta skata ieejas lapa (bez kešošanas); pirms lietotnes — kļūdu josla (0.9.1)
//     app-<versija>-<nospiedums>/    — 0.9.1: js/, styles/, assets/, web-api.js — tas pats interfeiss, ko Cuerator
//                                      (renderer) + web/web-api.js. Katrai versijai sava mape → pārlūks nekad nesajauc
//                                      vecos un jaunos failus; vecā mape (un 0.7–0.9.0 js/, styles/, assets/) — noņemta
//     fonts/                         — @fontsource (nemainās starp versijām)
//     pub.json                       — projekta dati klientam (bez failu ceļiem, iekšējiem komentāriem, LTC, piezīmēm)
//     web/*.mp4, kadri/*.jpg         — web kopijas (1920 px, H.264) un kadri; lokāli — RENDER/WEB/ (0.9)
//     skatuve/*.jpg, skatuve/*.pdf   — 0.9: skatuves bildes (JPEG ≤2560 px, lokāli RENDER/WEB/skatuve/) un PDF rasējumi
//     api.php                        — klienta komentāri → _c/klients.jsonl (mape slēgta)
//     a.json                         — 0.9.2: -8 notikumi par klienta komentāriem (izdzēsts / atjaunots / ✓ / atbilde);
//                                      rīks to augšupielādē pats ~5 s pēc izmaiņas (syncAuthor), arī publicējot
//     .htaccess                      — video tips, bez kešošanas pub.json, noindex; ar paroli — Basic Auth
//   index.html                       — tukša lapa (0.8), lai serveris nekad nerāda projektu mapju sarakstu
//
// Principi: rīks serverī raksta tikai savā projekta mapē; komentāru mapi _c/ nekad nepārraksta un nedzēš;
// no servera noņem tikai savus vecos web/, kadri/ un skatuve/ failus. Parole serverim — macOS Keychain (safeStorage, main.js).
// 0.9: "Noņemt no servera" — vienīgais gadījums, kad dzēš visu projekta mapi (ar -8 apstiprinājumu; klienta komentārus
// pirms tam ievelk); "Projekti serverī" — visu publicēto projektu saraksts (pub.json caur FTP).

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { fileURLToPath } = require('url');
const P = require('./project');
const client = require('./client');
const S = require('./screens');

const APP_DIR = path.join(__dirname, '..');
const RENDERER = path.join(APP_DIR, 'renderer');
const WEB_SRC = path.join(APP_DIR, 'web');
const ROLES = ['build', 'stage'];
const APP_VERSION = require('../package.json').version;
/** 0.9.1: klienta skata versijas mapes nosaukums serverī (app-0.9.1-ab12cd); veco mapju atpazīšanai. */
const APP_DIR_RE = /^app-\d+\.\d+\.\d+(-[a-z0-9]+)?$/;
const LEGACY_APP = { dirs: ['js', 'styles', 'assets'], files: ['web-api.js'] }; // 0.7–0.9.0: klienta skats projekta mapes saknē

/** Nejauša atslēga saitei (10 zīmes, a-z0-9). */
function newKey() {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  return [...crypto.randomBytes(10)].map((b) => abc[b % abc.length]).join('');
}

/** Projekta mapes nosaukums serverī: <slug>-<atslēga>. */
function slug(data) {
  const t = (data.project.title || 'projekts');
  const s = (require('./names').stripDiacritics(t)).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return s || 'projekts';
}
function siteDir(data) {
  const pub = data.publish || {};
  if (!pub.key) throw new Error('Projektam vēl nav publicēšanas atslēgas');
  // 0.9: mape paliek tā pati, kas pirmajā publicēšanā (arī, ja projektu pārsauc) — citādi saite mainītos un vecā mape paliktu serverī
  if (pub.dir && isSiteDirName(pub.dir) && pub.dir.endsWith(`-${pub.key}`)) return pub.dir;
  const m = String(pub.url || '').match(/\/([a-z0-9-]+)\/?$/);
  if (m && m[1].endsWith(`-${pub.key}`)) return m[1];
  return `${slug(data)}-${pub.key}`;
}
/** Derīgs projekta mapes nosaukums serverī (<slug>-<atslēga>): tikai a-z, 0-9, "-" — drošībai pirms dzēšanas. */
function isSiteDirName(n) { return typeof n === 'string' && /^[a-z0-9][a-z0-9-]{2,80}$/.test(n); }
function siteUrl(baseUrl, data) {
  return `${String(baseUrl || '').replace(/\/+$/, '')}/${siteDir(data)}/`;
}

/** Kadra URL (file://…) → lokālais ceļš vai null. */
const urlToPath = (u) => { try { return u && u.startsWith('file:') ? fileURLToPath(u) : null; } catch { return null; } };

/**
 * Klienta dati web skatītājam: tādā pašā formā, kādu renderer saņem no Cuerator (state.data, state.scan),
 * bet bez failu ceļiem, iekšējiem laukiem un failiem, ko klients neredz. Atgriež { pub, media: [{ remote, local }] }.
 */
function buildPub(root, data, scan, events = [], { logo = null } = {}) {
  const d = P.normalize(data);
  const order = P.activeOrder(d);
  const media = [];
  const wdir = client.webDir(root, d);
  const refPlan = client.refCopyPlan(root, d, scan);
  const cues = {};
  const sc = {};
  for (const id of order) {
    const c = d.cues[id];
    cues[id] = P.newCue({ title: c.title, artist: c.artist || '', type: c.type, shortName: c.shortName });
    cues[id].id = c.id || id;
    cues[id].status = 'red';
    const s = scan && scan.cues[id];
    const active = {};
    const roles = { build: [], stage: [], server: [], audio: [] };
    for (const role of ROLES) {
      const f = s && s.active[role];
      if (!f) continue;
      const web = `web/${client.webName(c, role, f)}`;
      const local = path.join(wdir, path.basename(web));
      media.push({ remote: web, local, kind: 'video' });
      const thumbs = (f.thumbs || []).map((t, i) => {
        const lp = urlToPath(t);
        if (!lp) return null;
        const rel = `kadri/${path.basename(web, '.mp4')}_${i}.jpg`;
        media.push({ remote: rel, local: lp, kind: 'image' });
        return rel;
      });
      const m = f.meta || {};
      const pf = {
        rel: web, name: path.basename(web), url: web, kind: 'video', role, version: f.version || 1, versionExplicit: true,
        alpha: false, final: false, mtime: f.mtime, size: null, thumbs,
        meta: { duration: m.duration || null, width: m.width || null, height: m.height || null, fps: m.fps || null, codec: 'h264', hasAudio: !!m.hasAudio },
      };
      active[role] = pf;
      roles[role] = [pf];
    }
    // 0.9.5 (ideja 10): references ar "Rādīt klientam" — tikai web kopijas, kas izveidotas
    const ideas = [];
    for (const r of refPlan.filter((x) => x.cue === id)) {
      if (!fs.existsSync(r.abs)) continue;
      media.push({ remote: r.remote, local: r.abs, kind: r.kind });
      let thumbs = [];
      if (r.kind === 'video' && r.thumb) {
        const lp = urlToPath(r.thumb);
        if (lp && fs.existsSync(lp)) { const rel = `kadri/${path.basename(r.file, '.mp4')}_s.jpg`; media.push({ remote: rel, local: lp, kind: 'image' }); thumbs = [rel]; }
      }
      // 0.9.6 (ideja 13): origRel — oriģinālais references/… ceļš; klienta komentārs pie skices to ieraksta "file" laukā,
      // lai rīkā tas nonāk pie tās pašas references (kā build/stage web kopijām)
      ideas.push({ rel: r.remote, origRel: r.rel, name: r.name, url: r.remote, kind: r.kind, thumbs, meta: r.kind === 'video' ? { codec: 'h264', duration: r.duration } : {} });
    }
    cues[id].refsClient = ideas.map((x) => x.rel);
    sc[id] = { roles, active, tests: [], ideas, hiddenFiles: [], materials: {}, materialFiles: 0, lyrics: {}, missingPinned: [], newer: {} };
  }
  const sl = d.setlists.find((x) => x.id === d.activeSetlist) || d.setlists[0];
  // 0.9: pasākuma bloks klientam kā rīkā (tikai skatīšanai) — mēģinājumi (bez piezīmēm), tehniskie dati, ekrāni.
  // Operatora kontaktu (vārdu, tālruni) klientam nerāda un pub.json neieliek (-8 lēmums 2026-12-03).
  const t = d.tech;
  const pubData = P.normalize({
    schemaVersion: d.schemaVersion,
    project: {
      title: d.project.title, type: d.project.type, venue: d.project.venue || '', client: d.project.client || '',
      event: { date: d.project.event.date || null, time: d.project.event.time || null },
      rehearsals: (d.project.rehearsals || []).filter((r) => r && r.from).map((r) => ({ from: r.from, to: r.to || null, timeFrom: r.timeFrom || '', timeTo: r.timeTo || '' })),
    },
    tech: {
      fps: t.fps, output: { width: t.output.width, height: t.output.height }, serverOutput: { width: t.serverOutput.width, height: t.serverOutput.height },
      masterCodec: t.masterCodec || '', previewCodec: t.previewCodec || '', mediaServer: t.mediaServer || '', sync: t.sync || '',
      // 0.9.7: vairāki ekrāni — klientam tikai nosaukums un izmērs (kā tehniskā informācija); video — stage + 1. ekrāna build
      screens: (S.isMulti(d) ? S.list(d).map((s) => ({ name: s.name, ...s.output })) : (t.screens || [])).map((x) => ({ name: x.name || '', width: x.width || null, height: x.height || null })),
      contacts: [],
    },
    settings: { serverMapping: d.settings.serverMapping },
    setlists: [{ ...sl, order }],
    activeSetlist: sl.id,
    cues,
  });
  pubData.authors = { ...(d.authors || {}) }; // 0.9.5: komentāru autoru vārdi (id → vārds)
  delete pubData.publish;
  pubData.tech.contacts = [];
  // 0.9: skatuves karuselis — bildes kā web kopijas (tikai tās, kas izveidotas), PDF rasējumi — oriģināls
  const stage = { images: [], mapping: [], models: [], docs: [], other: [] };
  const sp = client.stageCopyPlan(root, d, scan);
  for (const im of sp.images) {
    if (!fs.existsSync(im.abs)) continue; // kopiju neizdevās izveidot (piem. formāts) — klientam nerāda
    media.push({ remote: im.remote, local: im.abs, kind: 'image' });
    stage[im.kind].push({ rel: im.rel, name: im.name, url: im.remote, kind: 'image', size2: im.size2 });
  }
  for (const doc of sp.docs) {
    media.push({ remote: doc.remote, local: doc.src, kind: 'doc' });
    stage.docs.push({ rel: doc.rel, name: doc.name, url: doc.remote, kind: 'doc', size: doc.size });
  }
  const pub = {
    format: 'cuerator-pub', version: 1, publishedAt: new Date().toISOString(),
    data: pubData,
    scan: { scannedAt: Date.now(), cues: sc, unattached: [], foldersWithoutCue: [], shared: { files: 0, byFolder: {} }, references: 0, stage, hidden: [], ae: [], aeScripts: [], missingFolders: [], counts: { files: 0 }, aeComps: null, bins: {} },
    authorEvents: authorEvents(events),
    password: !!(data.publish && data.publish.password),
  };
  // 0.9.5: savs logo (Iestatījumi → Autors) arī klienta lapā; nav → Cuerator logo
  if (logo && fs.existsSync(logo)) {
    pub.logo = `logo${path.extname(logo).toLowerCase()}`;
    media.push({ remote: pub.logo, local: logo, kind: 'image' });
  }
  return { pub, media };
}

/** Autora notikumi par klienta komentāriem (stāvokļi, atbildes) — lai klients redz "Izdarīts", atbildes un izdzēsto. */
function authorEvents(events) {
  const clientIds = new Set(events.filter((e) => e.author === 'klients' && e.type === 'comment').map((e) => e.id));
  return events.filter((e) => e.author !== 'klients'
    && ((e.type === 'state' && clientIds.has(e.comment)) || (e.type === 'reply' && clientIds.has(e.replyTo))));
}
/** 0.9.2: a.json saturs — bez laika zīmoga, lai nospiedums mainās tikai, ja mainās notikumi. */
function authorJson(events) {
  return JSON.stringify({ format: 'cuerator-a', version: 1, events: authorEvents(events) });
}

/** Visi renderer faili (index.html, js, styles, assets) relatīvi pret renderer mapi. */
async function rendererFiles() {
  const out = [];
  async function walk(dir, rel) {
    for (const ent of await fsp.readdir(dir, { withFileTypes: true })) {
      if (ent.name.startsWith('.')) continue;
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) await walk(path.join(dir, ent.name), r);
      else out.push(r);
    }
  }
  await walk(RENDERER, '');
  return out;
}

/** Fonti (@fontsource) web skatītājam: css + tajos minētie faili → fonts/. Ja node_modules nav — bez tiem (sistēmas fonts). */
async function fontFiles() {
  const out = [];
  const html = await fsp.readFile(path.join(RENDERER, 'index.html'), 'utf8');
  for (const m of html.matchAll(/href="\.\.\/node_modules\/@fontsource\/([a-z0-9-]+)\/([0-9a-z-]+)\.css"/g)) {
    const [, fam, w] = m;
    const dir = path.join(APP_DIR, 'node_modules', '@fontsource', fam);
    let css;
    try { css = await fsp.readFile(path.join(dir, `${w}.css`), 'utf8'); } catch { continue; }
    // tikai latin + latin-ext (LV burti) un tikai woff2 — ~8 faili 48 vietā (katrs FTP fails = savs savienojums)
    css = css.split(/(?=@font-face)/).filter((b) => !b.includes('@font-face') || /-(latin|latin-ext)-[0-9a-z-]+\.woff2/.test(b))
      .map((b) => b.replace(/(url\([^)]+\.woff2\)\s*format\(['"]woff2['"]\))\s*,\s*url\([^)]+\.woff\)\s*format\(['"]woff['"]\)/g, '$1')).join('');
    for (const u of css.matchAll(/url\(\.\/files\/([^)]+)\)/g)) out.push({ remote: `fonts/${fam}/files/${u[1]}`, local: path.join(dir, 'files', u[1]) });
    out.push({ remote: `fonts/${fam}/${w}.css`, content: css });
  }
  const seen = new Set();
  return out.filter((f) => !seen.has(f.remote) && seen.add(f.remote) && (f.content != null || fs.existsSync(f.local)));
}

/**
 * 0.9.1: josla, ja klienta skats nav ielādējies līdz galam (neapstrādāta kļūda, neielādēts skripts vai stils, vai pēc
 * ielādes lapā nekā nav). Iekļauta pašā index.html (nevis atsevišķā failā), lai strādātu arī tad, ja neielādējas nekas cits.
 * Tikai ielādes kļūdas: kad lapa uzzīmēta, kļūdas darbībās joslu vairs nerāda (0.9.9, K8).
 * Neievēro: kļūdas no citām adresēm (pārlūka paplašinājumi), video / bilžu ielādi, tīkla kļūdas (tās rāda pati lietotne),
 * "ResizeObserver loop" (nekaitīgs Chromium paziņojums).
 */
const LOAD_GUARD = `<script>
(function () {
  var shown = false;
  // K8 (0.9.9): kad lapa jau uzzīmēta, kļūda kādā pogā nav ielādes kļūda — joslu nerāda
  var ready = function () { var a = document.getElementById('app'); return !!(a && a.children.length); };
  function bar() {
    if (shown || !document.body) return;
    shown = true;
    var phone = /iPhone|iPad|Android/.test(navigator.userAgent);
    var mac = /Mac/.test(navigator.platform || navigator.userAgent);
    var d = document.createElement('div');
    d.id = 'cuerator-reload';
    d.setAttribute('role', 'alert');
    d.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;gap:12px;padding:10px 16px;background:#b3261e;color:#fff;font:14px/20px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.3)';
    var t = document.createElement('span');
    t.textContent = 'Lapa nav ielādējusies līdz galam — pārlādē' + (phone ? '' : ' (' + (mac ? '⌘R' : 'Ctrl+R') + ')');
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Pārlādēt';
    b.style.cssText = 'padding:4px 12px;border:1px solid rgba(255,255,255,.7);border-radius:6px;background:transparent;color:#fff;font:inherit;cursor:pointer';
    b.onclick = function () { location.reload(); };
    d.appendChild(t); d.appendChild(b);
    document.body.appendChild(d);
  }
  function show() { if (document.body) bar(); else document.addEventListener('DOMContentLoaded', bar); }
  window.__cueratorReloadBar = show;
  var same = function (u) { return !u || u.indexOf(location.origin) === 0; };
  window.addEventListener('error', function (e) {
    var el = e.target;
    if (el && el !== window && el.tagName) {
      if (el.tagName === 'SCRIPT' || (el.tagName === 'LINK' && /stylesheet/i.test(el.rel))) show();
      return;
    }
    if (/ResizeObserver loop/i.test(e.message || '')) return;
    if (!same(e.filename) || ready()) return;
    show();
  }, true);
  window.addEventListener('unhandledrejection', function (e) {
    var r = e.reason, m = String((r && r.message) || r || '');
    if (/dynamically imported module|Importing a module script failed|error loading dynamically/i.test(m)) return show();
    if (ready()) return;
    if (r instanceof ReferenceError || r instanceof SyntaxError) return show();
    if (r instanceof TypeError && !/fetch|network|load failed|abort/i.test(m)) return show();
  });
  window.addEventListener('load', function () {
    setTimeout(function () { var a = document.getElementById('app'); if (a && !a.children.length) show(); }, 10000);
  });
})();
</script>`;

/**
 * index.html web skatītājam: fonti no fonts/; lietotne no versijas mapes appDir (0.9.1); pirms lietotnes — web-api.js
 * (aizstāj Electron preload) un kļūdu josla.
 */
async function webIndex(appDir = null) {
  let html = await fsp.readFile(path.join(RENDERER, 'index.html'), 'utf8');
  // fonti: ja ir node_modules — fonts/…; ja nav — saiti izņem (sistēmas fonts)
  html = html.replace(/<link rel="stylesheet" href="\.\.\/node_modules\/@fontsource\/([a-z0-9-]+)\/([0-9a-z-]+)\.css">\s*/g, (m, fam, w) => (
    fs.existsSync(path.join(APP_DIR, 'node_modules', '@fontsource', fam, `${w}.css`)) ? `<link rel="stylesheet" href="fonts/${fam}/${w}.css">\n` : ''));
  html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\s*/i, '');
  const pre = appDir ? `${appDir}/` : '';
  if (appDir) html = html.replace(/(href|src)="((?:styles|js|assets)\/[^"]+)"/g, (m, a, u) => `${a}="${pre}${u}"`);
  html = html.replace(/(<script[^>]*type="module")/i, `<script src="${pre}web-api.js"></script>\n  $1`);
  html = html.replace('<head>', `<head>\n  <meta name="robots" content="noindex, nofollow">\n${LOAD_GUARD}`);
  return html;
}

/** 0.9.1: klienta skata faili (renderer bez index.html + web-api.js) un versijas mapes nosaukums pēc to satura. */
async function appFiles() {
  const list = (await rendererFiles()).filter((r) => r !== 'index.html' && r !== 'harness.html').sort()
    .map((r) => ({ rel: r, local: path.join(RENDERER, r) }));
  list.push({ rel: 'web-api.js', local: path.join(WEB_SRC, 'web-api.js') });
  const hash = crypto.createHash('md5');
  for (const f of list) hash.update(f.rel).update('\0').update(await fsp.readFile(f.local)).update('\0');
  return { dir: `app-${APP_VERSION}-${hash.digest('hex').slice(0, 6)}`, list };
}

/** .htaccess projekta mapei. authFile — absolūtais .htpasswd ceļš serverī (tikai ar paroli). */
function htaccess(authFile) {
  return [
    '# Cuerator — klienta skats (ģenerē rīks, nelabot ar roku)',
    'AddType video/mp4 .mp4',
    'AddType application/json .json',
    '<IfModule mod_deflate.c>',
    '  SetEnvIfNoCase Request_URI \\.mp4$ no-gzip dont-vary',
    '</IfModule>',
    '<IfModule mod_headers.c>',
    '  Header set X-Robots-Tag "noindex, nofollow"',
    '  <FilesMatch "\\.(json|html|js|css|php)$">',
    '    Header set Cache-Control "no-cache"',
    '  </FilesMatch>',
    '</IfModule>',
    ...(authFile ? [
      'AuthType Basic',
      'AuthName "Cuerator"',
      `AuthUserFile "${authFile}"`,
      'Require valid-user',
    ] : []),
    '',
  ].join('\n');
}
const DENY = 'Require all denied\n<IfModule !mod_authz_core.c>\n  Deny from all\n</IfModule>\n';

/** .htpasswd rinda ({SHA} — Apache to saprot visur; pieņemts). Lietotājs vienmēr "klients". */
function htpasswdLine(password) {
  return `klients:{SHA}${crypto.createHash('sha1').update(String(password)).digest('base64')}\n`;
}

/**
 * Viss, kas jāaugšupielādē: [{ remote, local } | { remote, content }].
 * Web kopijas (media.kind === 'video') jābūt izveidotām iepriekš (client.makeWebCopy).
 */
async function manifest(root, data, scan, events, { authFile = null, logo = null } = {}) {
  const { pub, media } = buildPub(root, data, scan, events, { logo });
  const app = await appFiles();
  // 0.9.1 secība (sync augšupielādē pēc kārtas): drošība → video / bildes → lietotnes versijas mape → index.html → pub.json.
  // Kamēr augšupielāde notiek, klients redz veco lapu ar vecajiem datiem; jaunā lapa un dati parādās tikai beigās.
  const files = [];
  files.push({ remote: '.htaccess', content: htaccess(authFile) });
  files.push({ remote: '_c/.htaccess', content: DENY, keep: true });
  const seen = new Set();
  for (const m of media) if (!seen.has(m.remote)) { seen.add(m.remote); files.push({ remote: m.remote, local: m.local, big: m.kind === 'video' || m.kind === 'doc' }); }
  for (const f of app.list) files.push({ remote: `${app.dir}/${f.rel}`, local: f.local });
  files.push(...await fontFiles());
  files.push({ remote: 'api.php', local: path.join(WEB_SRC, 'api.php') });
  files.push({ remote: 'index.html', content: await webIndex(app.dir) });
  files.push({ remote: 'a.json', content: authorJson(events) }); // 0.9.2
  files.push({ remote: 'pub.json', content: JSON.stringify(pub) });
  return { files, pub, appDir: app.dir };
}

/**
 * 0.9.1: pēc veiksmīgas sinhronizācijas noņem vecās klienta skata versijas mapes (app-…) un 0.7–0.9.0 failus saknē
 * (js/, styles/, assets/, web-api.js). Tikai šos zināmos nosaukumus — citu rīks neaiztiek.
 */
async function removeOldApp(target, dir, appDir) {
  const removed = [];
  for (const e of await target.entries(dir)) {
    if (e.isDir && e.name !== appDir && (APP_DIR_RE.test(e.name) || LEGACY_APP.dirs.includes(e.name))) {
      await target.removeTree(`${dir}/${e.name}`);
      removed.push(`${e.name}/`);
    } else if (!e.isDir && LEGACY_APP.files.includes(e.name)) {
      await target.remove(`${dir}/${e.name}`);
      removed.push(e.name);
    }
  }
  return removed;
}

/** Faila izmērs un saturs salīdzināšanai. */
async function localSize(f) {
  if (f.content != null && typeof f.content !== 'string') return f.content.length;
  if (f.content != null) return Buffer.byteLength(f.content);
  return (await fsp.stat(f.local)).size;
}

// ---------- mērķi: FTP (MochaHost) un lokāla mape (testiem / bez servera) ----------

/** Sertifikāta nosaukumu saraksts no Node kļūdas teksta ("DNS:a, DNS:*.b"). */
function certNames(msg) { return [...String(msg).matchAll(/DNS:([^,\s)]+)/g)].map((m) => m[1].toLowerCase()); }
function nameMatches(host, pattern) {
  host = host.toLowerCase().replace(/\.$/, '');
  if (!pattern.startsWith('*.')) return host === pattern;
  const rest = pattern.slice(2);
  return host.endsWith(`.${rest}`) && !host.slice(0, -rest.length - 1).includes('.');
}

/**
 * Shared hostingā FTPS sertifikāts ir izdots servera nosaukumam (piem. xyz.stableserver.net), nevis ftp.<domēns>.
 * Atrod servera īsto nosaukumu: ftp.<domēns> IP → reverse DNS → nosaukums, kas atbilst sertifikātam (pārbaudīts ar MochaHost
 * kļūdu 2026-12-03: sertifikāts *.stableserver.net / *.whgi.net / *.mysecurecloudhost.com).
 */
async function certHost(host, msg) {
  const dns = require('dns').promises;
  const names = certNames(msg);
  if (!names.length) return null;
  try {
    const { address } = await dns.lookup(host);
    for (const n of await dns.reverse(address)) if (names.some((p) => nameMatches(n, p))) return n.replace(/\.$/, '');
  } catch { /* nav reverse DNS */ }
  return null;
}

/** FTP mērķis (basic-ftp, FTPS). cfg: { host, port, user, password, secure }. Ja sertifikāts ir servera nosaukumam — pieslēdzas tam (target.host). */
async function ftpTarget(cfg) {
  const ftp = require('../vendor/basic-ftp');
  let c;
  let host = cfg.host;
  const connect = async (h) => {
    c = new ftp.Client(60000);
    c.ftp.verbose = false;
    await c.access({ host: h, port: cfg.port || 21, user: cfg.user, password: cfg.password, secure: cfg.secure !== false, secureOptions: { rejectUnauthorized: cfg.rejectUnauthorized !== false } });
  };
  try {
    await connect(host);
  } catch (e) {
    c.close();
    let m = String(e.message || e);
    if (/altnames|certificate|self[- ]signed|CERT_/i.test(m)) {
      const alt = await certHost(host, m);
      if (alt) {
        try { await connect(alt); host = alt; m = null; } catch (e2) { c.close(); m = String(e2.message || e2); }
      }
      if (m && /altnames|certificate|CERT_/i.test(m)) throw new Error(`Servera sertifikāts nav izdots adresei "${cfg.host}", un īsto servera nosaukumu automātiski atrast neizdevās. cPanel labajā pusē "General Information" → "Server Name" / hostname (piem. xyz.stableserver.net) — ieraksti to laukā "FTP serveris".`);
    }
    if (m) {
      if (/530|login|authentication/i.test(m)) throw new Error('FTP lietotājs vai parole nav pareiza (530).');
      if (/ENOTFOUND|EAI_AGAIN/i.test(m)) throw new Error(`FTP serveris "${host}" nav atrasts. Pārbaudi adresi un interneta savienojumu.`);
      if (/ETIMEDOUT|ECONNREFUSED|Timeout/i.test(m)) throw new Error(`Nevar pieslēgties FTP serverim "${host}" (${m}).`);
      throw new Error(m);
    }
  }
  const sizes = new Map();
  return {
    async list(dir) {
      const out = new Map();
      try {
        for (const it of await c.list(`/${dir}`)) if (it.isFile) out.set(it.name, it.size);
      } catch { /* mapes vēl nav */ }
      for (const [k, v] of out) sizes.set(`${dir}/${k}`, v);
      return out;
    },
    async ensureDir(dir) { await c.ensureDir(`/${dir}`); await c.cd('/'); },
    async put(remote, f, o = {}) {
      if (!o.dirReady) { await c.ensureDir(`/${path.posix.dirname(remote)}`); await c.cd('/'); }
      if (f.content != null) {
        const { Readable } = require('stream');
        await c.uploadFrom(Readable.from([Buffer.from(f.content)]), `/${remote}`);
      } else await c.uploadFrom(f.local, `/${remote}`);
    },
    async remove(remote) { try { await c.remove(`/${remote}`); } catch { /* jau nav */ } },
    async removeDir(dir) { try { await c.removeDir(`/${dir}`); } catch { /* jau nav */ } },
    // 0.9: mapes saturs (faili un mapes), viena faila lejupielāde (nav — null), visas mapes dzēšana (kļūdu nenoklusē)
    async entries(dir) {
      try { return (await c.list(`/${dir}`)).filter((it) => it.name !== '.' && it.name !== '..').map((it) => ({ name: it.name, size: it.size || 0, isDir: !!it.isDirectory })); } catch { return []; }
    },
    async download(remote) {
      const { Writable } = require('stream');
      const chunks = [];
      const w = new Writable({ write(ch, _e, cb) { chunks.push(ch); cb(); } });
      try { await c.downloadTo(w, `/${remote}`); } catch (e) {
        if (e && (e.code === 550 || /550|not found|no such/i.test(String(e.message)))) return null;
        throw e;
      }
      return Buffer.concat(chunks);
    },
    async removeTree(dir) { await c.removeDir(`/${dir}`); await c.cd('/'); },
    trackProgress(fn) { c.trackProgress(fn); },
    host,
    close() { c.close(); },
  };
}

/** Lokāla mape kā "serveris" (testiem un priekšskatījumam bez interneta). */
function folderTarget(base) {
  return {
    async list(dir) {
      const out = new Map();
      try { for (const e of await fsp.readdir(path.join(base, dir), { withFileTypes: true })) if (e.isFile()) out.set(e.name, (await fsp.stat(path.join(base, dir, e.name))).size); } catch { /* nav */ }
      return out;
    },
    async ensureDir(dir) { await fsp.mkdir(path.join(base, dir), { recursive: true }); },
    async put(remote, f) {
      const abs = path.join(base, remote);
      await fsp.mkdir(path.dirname(abs), { recursive: true });
      if (f.content != null) await fsp.writeFile(abs, f.content); else await fsp.copyFile(f.local, abs);
    },
    async remove(remote) { await fsp.rm(path.join(base, remote), { force: true }); },
    async removeDir(dir) { await fsp.rm(path.join(base, dir), { recursive: true, force: true }); },
    async entries(dir) {
      try {
        const out = [];
        for (const e of await fsp.readdir(path.join(base, dir), { withFileTypes: true })) out.push({ name: e.name, isDir: e.isDirectory(), size: e.isFile() ? (await fsp.stat(path.join(base, dir, e.name))).size : 0 });
        return out;
      } catch { return []; }
    },
    async download(remote) { try { return await fsp.readFile(path.join(base, remote)); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } },
    async removeTree(dir) { await fsp.rm(path.join(base, dir), { recursive: true }); },
    trackProgress() {},
    close() {},
  };
}

/** Faila satura nospiedums (lai neaugšupielādētu nemainītu). Lieliem failiem — izmērs + mtime. */
async function fingerprint(f) {
  if (f.content != null) return crypto.createHash('md5').update(f.content).digest('hex');
  const st = await fsp.stat(f.local);
  if (f.big) return `${st.size}:${Math.round(st.mtimeMs)}`;
  return crypto.createHash('md5').update(await fsp.readFile(f.local)).digest('hex');
}

/**
 * Sinhronizē projekta mapi serverī ar manifestu.
 * Augšupielādē tikai to, kas mainījies kopš pēdējās reizes (prev — { remote: nospiedums }) vai serverī trūkst / cits izmērs.
 * Vecos web/ un kadri/ failus noņem. _c/ (klienta komentārus) nekad neaiztiek, izņemot _c/.htaccess.
 * Atgriež arī jauno nospiedumu karti (saglabāt PROJEKTI/Cuerator/publicets.json).
 */
async function sync(target, dir, files, prev = {}, onProgress = () => {}) {
  const dirs = [...new Set(files.map((f) => path.posix.dirname(`${dir}/${f.remote}`)))].sort();
  const remote = new Map();
  for (const d of dirs) for (const [n, s] of await target.list(d)) remote.set(`${d}/${n}`, s);
  const todo = [];
  const prints = {};
  for (const f of files) {
    const key = `${dir}/${f.remote}`;
    const size = await localSize(f);
    const fp = await fingerprint(f);
    prints[f.remote] = fp;
    const there = remote.has(key) && (remote.get(key) === size || f.content != null || !f.big);
    if (there && prev[f.remote] === fp) continue;
    if (f.keep && remote.has(key)) continue;
    todo.push({ ...f, key, size });
  }
  const total = todo.reduce((a, f) => a + f.size, 0);
  let done = 0;
  const uploaded = [];
  // mapes vienreiz (nevis pie katra faila — katra FTP komanda ir ceļš līdz serverim un atpakaļ)
  for (const d of [...new Set(todo.map((f) => path.posix.dirname(f.key)))].sort()) await target.ensureDir(d);
  for (const [i, f] of todo.entries()) {
    onProgress({ phase: 'upload', name: f.remote, done, total, i, n: todo.length, size: f.size });
    await target.put(f.key, f, { dirReady: true });
    done += f.size;
    uploaded.push(f.remote);
  }
  const want = new Set(files.map((f) => `${dir}/${f.remote}`));
  const removed = [];
  for (const sub of ['web', 'kadri', client.STAGE_DIR]) {
    for (const [n] of await target.list(`${dir}/${sub}`)) {
      const key = `${dir}/${sub}/${n}`;
      if (!want.has(key)) { await target.remove(key); removed.push(`${sub}/${n}`); }
    }
  }
  onProgress({ phase: 'done', done: total, total });
  return { uploaded, removed, bytes: total, prints };
}

/** HTTPS GET/POST ar Basic Auth (ja parole). */
async function http(url, { method = 'GET', body = null, password = null } = {}) {
  const headers = { 'Cache-Control': 'no-cache' };
  if (password) headers.Authorization = `Basic ${Buffer.from(`klients:${password}`).toString('base64')}`;
  if (body) headers['Content-Type'] = 'application/json';
  const r = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  if (!r.ok) throw new Error(`Serveris atbildēja ${r.status}${text ? `: ${text.slice(0, 200)}` : ''}`);
  return text;
}

/** Notikuma atslēga apvienošanai (api.php tikai pievieno; katram notikumam savs laiks, komentāriem / atbildēm — id). */
const eventKey = (e) => [e.type, e.id || '', e.comment || '', e.replyTo || '', e.cue || '', e.state || '', e.at || ''].join('|');

/**
 * Klienta notikumi → komentari/klients.jsonl. 0.9: apvieno ar jau ievilktajiem (nevis pārraksta) — ja projekts noņemts
 * no servera un publicēts no jauna (jauna, tukša komentāru mape), līdzšinējie klienta komentāri rīkā paliek.
 * api.php notikumus tikai pievieno, tāpēc apvienošana neko "atdzīvināt" nevar (dzēsts = notikums "hidden").
 */
async function mergeClientEvents(root, events) {
  const dir = path.join(P.toolDir(root), 'komentari');
  await fsp.mkdir(dir, { recursive: true });
  const file = path.join(dir, 'klients.jsonl');
  let old = '';
  try { old = await fsp.readFile(file, 'utf8'); } catch { /* nav */ }
  const all = new Map();
  for (const line of old.split('\n')) {
    if (!line.trim()) continue;
    try { const e = JSON.parse(line); all.set(eventKey(e), e); } catch { /* bojāta rinda */ }
  }
  for (const e of events) if (e && typeof e === 'object') all.set(eventKey(e), { ...e, author: 'klients' });
  const list = [...all.values()].sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const body = list.map((e) => JSON.stringify(e)).join('\n') + (list.length ? '\n' : '');
  if (old !== body) {
    const tmp = `${file}.tmp`;
    await fsp.writeFile(tmp, body, 'utf8');
    await fsp.rename(tmp, file);
  }
  return { count: list.filter((e) => e.type === 'comment').length, changed: old !== body };
}

/** Klienta komentāri no servera (api.php) → komentari/klients.jsonl. */
async function pullComments(root, url, password = null) {
  let text;
  try { text = await http(`${url}api.php`, { password }); } catch (e) {
    if (/ 404/.test(e.message)) throw new Error('Projekts serverī nav atrasts (404) — varbūt noņemts no servera? Klientam → Publicēt izveidos to no jauna.');
    throw e;
  }
  let events;
  try { events = JSON.parse(text); } catch { throw new Error('Serveris neatgrieza komentārus (api.php nedarbojas?)'); }
  if (!Array.isArray(events)) throw new Error('Nederīga atbilde no servera');
  return mergeClientEvents(root, events);
}

/** Klienta komentāri tieši caur FTP (_c/klients.jsonl) — pirms projekta noņemšanas (strādā arī bez PHP un ar paroli). */
async function pullCommentsFtp(target, root, dir) {
  const buf = await target.download(`${dir}/_c/klients.jsonl`);
  if (!buf) return { count: 0, changed: false, none: true };
  const events = [];
  for (const line of buf.toString('utf8').split('\n')) {
    if (!line.trim()) continue;
    try { events.push(JSON.parse(line)); } catch { /* bojāta rinda */ }
  }
  return mergeClientEvents(root, events);
}

// ---------- 0.9: projekti serverī un noņemšana ----------
/**
 * Projekta mapes izmērs serverī (≈): sakne + web/ + kadri/ + skatuve/ (tur ir gandrīz viss; js/, styles/, fonts/ ~1–2 MB
 * netiek skaitīti — katra mape FTP = savs pieprasījums līdz serverim un atpakaļ).
 */
async function siteSize(target, dir) {
  let size = 0;
  let files = 0;
  for (const sub of ['', 'web', 'kadri', client.STAGE_DIR]) {
    for (const e of await target.entries(sub ? `${dir}/${sub}` : dir)) if (!e.isDir) { size += e.size || 0; files++; }
  }
  return { size, files };
}

/** Viena projekta dati no servera: pub.json (nosaukums, pasākuma datums, publicēšanas laiks) + izmērs. */
async function siteInfo(target, dir) {
  let pub = null;
  try { const b = await target.download(`${dir}/pub.json`); if (b) pub = JSON.parse(b.toString('utf8')); } catch { /* nav / bojāts */ }
  const ok = !!(pub && pub.format === 'cuerator-pub' && pub.data);
  const { size, files } = ok ? await siteSize(target, dir) : { size: null, files: null };
  const p = ok ? pub.data.project || {} : {};
  return {
    dir, cuerator: ok, title: p.title || null, type: p.type || null,
    eventDate: (p.event && p.event.date) || null, publishedAt: ok ? pub.publishedAt || null : null,
    cues: ok && pub.data.setlists && pub.data.setlists[0] ? (pub.data.setlists[0].order || []).length : null,
    password: ok ? !!pub.password : false, size, files,
  };
}

/** Visi projekti serverī (FTP konta saknē). Mapes ar "_" / "." (piem. servera pārbaude) izlaiž. */
async function listSites(target, { onProgress = () => {} } = {}) {
  const dirs = (await target.entries('')).filter((e) => e.isDir && !/^[._]/.test(e.name)).map((e) => e.name).sort();
  const out = [];
  for (const [i, d] of dirs.entries()) {
    onProgress({ i, n: dirs.length, name: d });
    out.push(await siteInfo(target, d));
  }
  return out;
}

/** Cik kalendāra dienas pagājušas kopš datuma (YYYY-MM-DD vai ISO laiks; vietējā laikā); nav — null. */
function daysSince(iso, now = Date.now()) {
  if (!iso) return null;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00`) : new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  d.setHours(0, 0, 0, 0);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return Math.round((today - d) / 86400000);
}

/**
 * Atgādinājums sarakstā "Projekti serverī" (-8 lēmums 2026-12-03): pasākums bija pirms 30+ dienām → sarkans + teksts.
 * Ja pasākuma datuma nav — pēc pēdējās publicēšanas. Automātiski neko nedzēš.
 */
function staleNote(site, now = Date.now(), limit = 30) {
  const fmt = (iso) => { const [y, m, d] = String(iso).slice(0, 10).split('-'); return `${d}.${m}.${y}`; };
  const ev = daysSince(site.eventDate, now);
  if (ev != null) return ev >= limit ? `Pasākums bija pirms ${ev} dienām (${fmt(site.eventDate)}). Ja klientam saite vairs nav vajadzīga — noņem.` : null;
  const pb = daysSince(site.publishedAt, now);
  if (pb != null && pb >= limit) return `Nav pasākuma datuma; pēdējo reizi publicēts pirms ${pb} dienām.`;
  return null;
}

/**
 * "Noņemt no servera": opts { dir, root, data, confirm(info) → bool }.
 * dir nav dots → atvērtā projekta mape. Ja mape ir atvērtā projekta (atslēga sakrīt) — vispirms ievelk klienta komentārus
 * (caur FTP; ja neizdodas — neko nedzēš). Tad dzēš visu projekta mapi serverī un pārbauda, ka tās vairs nav.
 */
async function removeSite(target, { dir = null, root = null, data = null, confirm = async () => true } = {}) {
  const key = data && data.publish && data.publish.key;
  if (!dir) {
    if (!key) throw new Error('Projekts vēl nav publicēts');
    dir = siteDir(data);
  }
  if (!isSiteDirName(dir)) throw new Error(`Nederīgs projekta mapes nosaukums: "${dir}"`);
  const current = !!(root && key && dir.endsWith(`-${key}`));
  // mapes serverī jau nav (piem. izdzēsta cPanel) — nav ko dzēst; atvērtajam projektam renderer notīra publicēšanas datus
  if (!(await target.entries('')).some((e) => e.name === dir && e.isDir)) return { removed: true, missing: true, dir, current, pulled: null, info: { dir, title: null, size: null } };
  const info = await siteInfo(target, dir);
  info.current = current;
  if (!(await confirm(info))) return { canceled: true, dir };
  let pulled = null;
  if (current) {
    try { pulled = await pullCommentsFtp(target, root, dir); } catch (e) {
      throw new Error(`Klienta komentārus ievilkt neizdevās (${e.message}) — serverī neko nedzēsu.`);
    }
  }
  await target.removeTree(dir);
  if ((await target.entries('')).some((e) => e.name === dir)) throw new Error(`Mapi ${dir} serverī neizdevās izdzēst pilnībā. Mēģini vēlreiz vai izdzēs to cPanel → File Manager.`);
  if (current) await P.journal(root, 'publish-remove', { dir, size: info.size, comments: pulled ? pulled.count : 0 }).catch(() => {});
  return { removed: true, dir, current, pulled, info };
}

const ROOT_INDEX = '<!doctype html>\n<meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><title></title>\n';

/** Kuras versijas klients redz (0.8): numurs → { build, stage } — brīdinājumam "lokāli ir jaunāka versija". */
function publishedVersions(pub) {
  const out = {};
  for (const [id, sc] of Object.entries(pub.scan.cues)) {
    const v = {};
    for (const role of ROLES) if (sc.active[role]) v[role] = sc.active[role].version || 1;
    out[id] = v;
  }
  return out;
}

/**
 * "Pārbaudīt serveri" (0.8): augšupielādē dažus testa failus mapē _cuerator-parbaude-<x>/ un pārbauda pārlūka adresē:
 *   1) FTP pieslēgums (jau notika — target)   2) vai fails redzams adresē (FTP mape == "Adrese pārlūkā")
 *   3) PHP (klienta komentāriem)               4) video pārlēkšana (HTTP Range → 206)
 *   5) slēgtas mapes (.htaccess "Require all denied" → 403; klienta komentāru un paroles mape)
 *   6) 0.9.1: kešošana (.htaccess "Cache-Control: no-cache" lapai un datiem) — informācijai, nav kritiski
 * Testa failus pēc tam izdzēš. Atgriež [{ id, label, ok: true | false | null, detail }] — teksts cilvēku valodā.
 */
async function serverCheck(target, baseUrl, { fetchFn = fetch, host = null } = {}) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  const dir = `_cuerator-parbaude-${crypto.randomBytes(3).toString('hex')}`;
  const token = crypto.randomBytes(8).toString('hex');
  const out = [{ id: 'ftp', label: 'FTP pieslēgums', ok: true, detail: `Savienojums ir${host ? ` (${host})` : ''}.` }];
  const get = async (rel, headers = {}) => {
    const r = await fetchFn(`${base}/${dir}/${rel}`, { headers: { 'Cache-Control': 'no-cache', ...headers }, redirect: 'follow' });
    const body = Buffer.from(await r.arrayBuffer());
    return { status: r.status, body, headers: r.headers };
  };
  const bin = crypto.randomBytes(64 * 1024);
  try {
    await target.ensureDir(dir);
    await target.ensureDir(`${dir}/slegta`);
    await target.put(`${dir}/t.txt`, { content: token }, { dirReady: true });
    await target.put(`${dir}/t.php`, { content: '<?php header("Content-Type: text/plain"); echo "cuerator-php:" . PHP_VERSION;' }, { dirReady: true });
    await target.put(`${dir}/t.bin`, { content: bin }, { dirReady: true });
    await target.put(`${dir}/slegta/.htaccess`, { content: DENY }, { dirReady: true });
    await target.put(`${dir}/slegta/x.txt`, { content: 'x' }, { dirReady: true });
    await target.put(`${dir}/.htaccess`, { content: htaccess(null) }, { dirReady: true });
    await target.put(`${dir}/t.json`, { content: '{}' }, { dirReady: true });
  } catch (e) {
    out[0] = { id: 'ftp', label: 'FTP pieslēgums', ok: false, detail: `Pieslēdzas, bet nevar ierakstīt failus (${String(e.message || e).slice(0, 120)}). Pārbaudi FTP konta tiesības.` };
    return out;
  }
  try {
    // 2) adrese
    let visible = false;
    try {
      const r = await get('t.txt');
      visible = r.status === 200 && r.body.toString() === token;
      out.push({ id: 'url', label: 'Adrese pārlūkā', ok: visible,
        detail: visible ? `Augšupielādētie faili atveras adresē ${base}/.`
          : r.status === 404 ? `Fails augšupielādēts, bet adresē ${base}/ to neatrod (404). Visticamāk FTP konta mape nav public_html/cuerator (cPanel → FTP Accounts → Path) vai "Adrese pārlūkā" nav pareiza.`
            : `Adrese ${base}/ atbildēja ${r.status}.` });
    } catch (e) {
      out.push({ id: 'url', label: 'Adrese pārlūkā', ok: false, detail: `Adresi ${base}/ nevar atvērt (${String(e.cause ? e.cause.message || e.cause.code : e.message).slice(0, 120)}). Pārbaudi "Adrese pārlūkā" un vai domēnam ir HTTPS.` });
    }
    if (!visible) {
      out.push({ id: 'php', label: 'PHP (klienta komentāri)', ok: null, detail: 'Nevar pārbaudīt, kamēr adrese nesakrīt.' });
      out.push({ id: 'range', label: 'Video pārlēkšana', ok: null, detail: 'Nevar pārbaudīt, kamēr adrese nesakrīt.' });
      out.push({ id: 'deny', label: 'Slēgtās mapes', ok: null, detail: 'Nevar pārbaudīt, kamēr adrese nesakrīt.' });
      out.push({ id: 'cache', label: 'Kešošana', ok: null, detail: 'Nevar pārbaudīt, kamēr adrese nesakrīt.' });
      return out;
    }
    // 3) PHP
    try {
      const r = await get('t.php');
      const t = r.body.toString();
      const ok = r.status === 200 && t.startsWith('cuerator-php:');
      out.push({ id: 'php', label: 'PHP (klienta komentāri)', ok,
        detail: ok ? `PHP darbojas (versija ${t.slice(13, 30)}). Klients varēs komentēt.`
          : t.includes('<?php') ? 'Serveris PHP nepalaiž (rāda faila tekstu). Klienta skats strādās, bet klients nevarēs komentēt.'
            : `PHP neatbild (${r.status}). Klienta skats strādās, bet klients nevarēs komentēt.` });
    } catch (e) { out.push({ id: 'php', label: 'PHP (klienta komentāri)', ok: false, detail: `PHP neatbild (${e.message}).` }); }
    // 4) Range
    try {
      const r = await get('t.bin', { Range: 'bytes=1000-1999' });
      const ok = r.status === 206 && r.body.length === 1000 && r.body.equals(bin.subarray(1000, 2000));
      out.push({ id: 'range', label: 'Video pārlēkšana', ok,
        detail: ok ? 'Serveris atdod video pa daļām — klients var pārlēkt uz jebkuru vietu, negaidot visu failu.'
          : `Serveris atdod visu failu (${r.status}, nevis 206). Video atskaņosies, bet pārlēkšana var būt lēna vai nestrādāt Safari.` });
    } catch (e) { out.push({ id: 'range', label: 'Video pārlēkšana', ok: false, detail: `Neizdevās pārbaudīt (${e.message}).` }); }
    // 5) .htaccess
    try {
      const r = await get('slegta/x.txt');
      const ok = r.status === 403 || r.status === 401;
      out.push({ id: 'deny', label: 'Slēgtās mapes', ok,
        detail: ok ? 'Komentāru un paroles mape no pārlūka nav atverama (.htaccess darbojas).'
          : `Slēgtā mape atveras pārlūkā (${r.status}). Serveris neievēro .htaccess — klienta komentāru fails un parole nebūtu aizsargāti. Nepublicē, kamēr tas nav atrisināts (jautā hostinga atbalstam par Apache .htaccess / AllowOverride).` });
    } catch (e) { out.push({ id: 'deny', label: 'Slēgtās mapes', ok: false, detail: `Neizdevās pārbaudīt (${e.message}).` }); }
    // 6) 0.9.1: kešošana — nav kritiski (klienta skats ir versijas mapē; ja pārlūks rāda vecu lapu — josla "pārlādē")
    try {
      const r = await get('t.json');
      const cc = String(r.headers && r.headers.get ? r.headers.get('cache-control') || '' : '');
      const ok = r.status === 200 && /no-cache|no-store|max-age=0/i.test(cc);
      out.push({ id: 'cache', label: 'Kešošana', ok: ok ? true : null,
        detail: ok ? 'Pārlūks katru reizi pārbauda, vai lapa un dati nav mainījušies — klients vienmēr redz jaunāko publicēto.'
          : 'Serveris neliek "Cache-Control" (nav mod_headers?). Nav kritiski: pēc jaunas publicēšanas klientam dažkārt var nākties pārlādēt lapu (⌘R) — lapa to pati pasaka.' });
    } catch (e) { out.push({ id: 'cache', label: 'Kešošana', ok: null, detail: `Neizdevās pārbaudīt (${e.message}). Nav kritiski.` }); }
    return out;
  } finally {
    for (const f of ['t.txt', 't.php', 't.bin', 't.json', '.htaccess', 'slegta/.htaccess', 'slegta/x.txt']) await target.remove(`${dir}/${f}`);
    await target.removeDir(`${dir}/slegta`);
    await target.removeDir(dir);
  }
}

/** Iepriekšējās publicēšanas nospiedumi: PROJEKTI/Cuerator/publicets.json. */
const stateFile = (root) => path.join(P.toolDir(root), 'publicets.json');
async function readState(root) { try { return JSON.parse(await fsp.readFile(stateFile(root), 'utf8')); } catch { return {}; } }
async function writeState(root, st) { await fsp.writeFile(stateFile(root), JSON.stringify(st, null, 2)); }

/**
 * 0.9.2: -8 izmaiņas klienta komentāros (izdzēsts / atjaunots / ✓ / atbilde) klientam automātiski: augšupielādē tikai a.json,
 * ja tas mainījies kopš pēdējās augšupielādes (publicets.json prints['a.json'] — to pašu nospiedumu izmanto publicēšana).
 * Ja nekas nav mainījies — serverim nepieslēdzas. Bez interneta — kļūda; nākamā reize (jauna izmaiņa, atgriežoties rīkā,
 * ik 5 min) mēģina vēlreiz, jo nospiedums vēl atšķiras. openTarget — async () → mērķis (FTP). Vienam projektam — pa vienam.
 */
const authorLocks = new Map();
function syncAuthor(root, data, openTarget) {
  const prev = authorLocks.get(root) || Promise.resolve();
  const run1 = prev.catch(() => {}).then(() => syncAuthor1(root, data, openTarget));
  authorLocks.set(root, run1.catch(() => {}));
  return run1;
}
async function syncAuthor1(root, data, openTarget) {
  const p = (data && data.publish) || {};
  if (!p.key || !p.lastAt) return { skipped: 'nav publicēts' };
  const dir = siteDir(data);
  const st = await readState(root);
  if (st.site !== dir) return { skipped: 'cita mape' };
  const content = authorJson(await require('./comments').events(root));
  const fp = crypto.createHash('md5').update(content).digest('hex');
  if (st.prints && st.prints['a.json'] === fp) return { unchanged: true };
  const t = await openTarget();
  try { await t.put(`${dir}/a.json`, { content }); } finally { t.close(); }
  const st2 = await readState(root); // varbūt mainījies, kamēr augšupielādēja (publicēšana)
  if (st2.site !== dir) return { uploaded: true, at: new Date().toISOString() };
  st2.prints = { ...(st2.prints || {}), 'a.json': fp };
  st2.authorAt = new Date().toISOString();
  await writeState(root, st2);
  return { uploaded: true, at: st2.authorAt };
}

/**
 * Viena publicēšana. opts: { target, baseUrl, makeWebCopy, scan, onProgress, fetchDir? }
 * data.publish: { key, password?, serverDir? } — key jābūt (main.js to izveido pirms).
 * Atgriež { url, uploaded, removed, bytes, webMade, serverDir }.
 */
async function run(root, data, opts) {
  const { target, baseUrl, scan, onProgress = () => {} } = opts;
  const dir = siteDir(data);
  const url = siteUrl(baseUrl, data);
  const pw = (data.publish && data.publish.password) || null;
  // 0) 0.9: vecās web kopijas PROJEKTI/Cuerator/web/ → RENDER/WEB/ (vienreiz)
  await client.migrateWebCopies(root, data);
  // 1) web kopijas (tikai trūkstošās): video + 0.9 skatuves bildes
  const plan = client.webCopyPlan(root, data, scan).filter((x) => !x.ready);
  const imgPlan = client.stageCopyPlan(root, data, scan).images.filter((x) => !x.ready);
  const n = plan.length + imgPlan.length;
  let i = 0;
  for (const w of plan) {
    onProgress({ phase: 'web', name: `${data.cues[w.cue].title} · ${w.role} ${require('./names').verTag(w.version)}`, i: i++, n });
    await opts.makeWebCopy(w.src, w.abs);
  }
  const warnings = [];
  const makeImg = opts.makeImageCopy || client.makeImageCopy;
  // 0.9.5: references klientam (tikai trūkstošās/novecojušās kopijas)
  for (const w of client.refCopyPlan(root, data, scan).filter((x) => !x.ready)) {
    onProgress({ phase: 'web', name: `${data.cues[w.cue].title} · skice ${w.name}`, i: i++, n: n + 1 });
    try {
      await fsp.mkdir(path.dirname(w.abs), { recursive: true });
      if (w.kind === 'video') await opts.makeWebCopy(w.src, w.abs); else await makeImg(w.src, w.abs);
    } catch (e) { warnings.push(`Skici ${w.name} neizdevās sagatavot (${String(e.message).slice(0, 80)}) — klientam to nerāda.`); }
  }
  for (const w of imgPlan) {
    onProgress({ phase: 'web', name: `Skatuve · ${w.name}`, i: i++, n });
    try { await makeImg(w.src, w.abs); } catch (e) { warnings.push(`Skatuves bildi ${w.name} neizdevās sagatavot (${String(e.message).slice(0, 80)}) — klientam to nerāda.`); }
  }
  // 2) parole: servera mapes absolūtais ceļš .htpasswd failam (vienreiz; PHP __DIR__)
  let serverDir = (data.publish && data.publish.serverDir) || null;
  if (pw && !serverDir) {
    await target.ensureDir(`${dir}/_c`);
    const probe = `_w_${crypto.randomBytes(4).toString('hex')}.php`;
    await target.put(`${dir}/${probe}`, { content: '<?php header("Content-Type: text/plain"); echo __DIR__;' });
    try {
      const prevPw = (data.publish && data.publish.lastPassword) || null;
      let out;
      try { out = await (opts.http || http)(`${url}${probe}`); } catch { out = await (opts.http || http)(`${url}${probe}`, { password: prevPw || pw }); }
      serverDir = String(out).trim();
      if (!serverDir.startsWith('/')) throw new Error(`Nevar noteikt servera mapi (${serverDir.slice(0, 80)})`);
    } finally { await target.remove(`${dir}/${probe}`); }
  }
  const authFile = pw && serverDir ? `${serverDir}/_c/.htpasswd` : null;
  // 3) manifests + sinhronizācija
  const events = await require('./comments').events(root);
  const { files, pub, appDir } = await manifest(root, data, scan, events, { authFile, logo: opts.logo || null });
  if (pw) files.unshift({ remote: '_c/.htpasswd', content: htpasswdLine(pw) }); // 0.9.1: pirms .htaccess ar paroli
  const st = await readState(root);
  const prev = st.site === dir ? st.prints || {} : {};
  // 0.8: tukšs index.html konta saknē (public_html/cuerator/) — lai serveris nerāda projektu mapju sarakstu
  try { if (!(await target.list('')).has('index.html')) await target.put('index.html', { content: ROOT_INDEX }, { dirReady: true }); } catch { /* nav kritiski */ }
  const r = await sync(target, dir, files, prev, (p) => onProgress(p));
  if (!pw) await target.remove(`${dir}/_c/.htpasswd`);
  // 0.9.1: vecā klienta skata versija — tikai pēc tam, kad jaunā index.html jau serverī
  try { r.removed.push(...await removeOldApp(target, dir, appDir)); } catch (e) { warnings.push(`Veco klienta skata failu noņemšana neizdevās (${String(e.message).slice(0, 80)}) — nav kritiski, nākamā publicēšana mēģinās vēlreiz.`); }
  await writeState(root, { site: dir, url, at: new Date().toISOString(), prints: r.prints, cues: pub.data.setlists[0].order.length, authorAt: new Date().toISOString() });
  return { url, dir, appDir, uploaded: r.uploaded, removed: r.removed, bytes: r.bytes, webMade: n - warnings.filter((w) => w.startsWith('Skatuves bildi')).length, warnings, serverDir, versions: publishedVersions(pub) };
}

/**
 * K7 (0.9.9): publicēšanas rezultātu ieraksta TĀ projekta failā, no kura publicēts (rīkā pa to laiku var būt atvērts cits).
 * Parole paliek tāda, kāda tagad ir projekta failā — to varēja nomainīt, kamēr augšupielādēja.
 */
async function saveResult(root, result) {
  const { data } = await P.load(root);
  if (!data) return null;
  data.publish = { ...(data.publish || {}), ...result, password: (data.publish && data.publish.password) || null };
  await P.save(root, data);
  return data.publish;
}

module.exports = { saveResult, authorEvents, authorJson, syncAuthor, appFiles, removeOldApp, APP_DIR_RE, LOAD_GUARD, serverCheck, publishedVersions, ROOT_INDEX, certNames, nameMatches, run, readState, newKey, slug, siteDir, siteUrl, isSiteDirName, buildPub, manifest, sync, ftpTarget, folderTarget, pullComments, pullCommentsFtp, mergeClientEvents, siteInfo, siteSize, listSites, removeSite, staleNote, daysSince, http, htaccess, htpasswdLine, DENY, webIndex };
