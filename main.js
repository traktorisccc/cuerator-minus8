'use strict';
// Cuerator — Electron galvenais process: logs, piekļuve diskam, ffmpeg, failu vērošana.

const { app, BrowserWindow, ipcMain, dialog, shell, Menu, clipboard, safeStorage, net } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const P = require('./core/project');
const ops = require('./core/ops');
const media = require('./core/media');
const intake = require('./core/intake');
const { createCatalog } = require('./core/catalog');
const { parseSetlist } = require('./core/setlist');
const delivery = require('./core/delivery');
const ae = require('./core/ae');
const client = require('./core/client');
const comments = require('./core/comments');
const ltc = require('./core/ltc');
const publish = require('./core/publish');
const settings = require('./core/settings');
const update = require('./core/update');

// 0.9.6 (ideja 11): ielādētājs (loader.js) — kura koda versija palaista (iebūvētā vai atjauninājums app-<versija>/)
const LOADER = global.__cuerator_loader || { codeVersion: app.getVersion(), builtinVersion: app.getVersion(), trial: false, confirm: () => {} };

let win = null;
let watcher = null;
let watchedRoot = null;

const catalog = createCatalog({ onUpdate: (root) => send('media:updated', { root }) });

// ---------- palīgi ----------
const recentFile = () => path.join(app.getPath('userData'), 'recent.json');

async function readRecent() {
  try {
    const list = JSON.parse(await fsp.readFile(recentFile(), 'utf8'));
    return list.filter((r) => r && r.root);
  } catch {
    return [];
  }
}

async function pushRecent(root, title) {
  const list = (await readRecent()).filter((r) => r.root !== root);
  list.unshift({ root, title, openedAt: new Date().toISOString() });
  await fsp.mkdir(path.dirname(recentFile()), { recursive: true });
  await fsp.writeFile(recentFile(), JSON.stringify(list.slice(0, 12), null, 2));
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

/**
 * Vēro projekta mapi; izmaiņas (jauns renderis u.c.) → saskarne pārskenē. Rīka paša mapi ignorē,
 * 0.9: arī RENDER/WEB (klienta web kopijas) — citādi katra jauna kopija publicējot izraisītu pārskenēšanu.
 */
function watch(root, data = null) {
  if (watchedRoot === root) return;
  if (watcher) watcher.close();
  watcher = null;
  watchedRoot = root;
  const toolRel = path.relative(root, P.toolDir(root)).toLowerCase();
  const F = (data && data.settings && data.settings.folders) || P.DEFAULT_FOLDERS;
  const webRel = path.relative(root, P.resolveCI(root, F.web || P.DEFAULT_FOLDERS.web)).toLowerCase();
  const under = (rel, dir) => rel === dir || rel.startsWith(`${dir}/`);
  let timer = null;
  try {
    watcher = fs.watch(root, { recursive: true }, (_ev, file) => {
      if (!file) return;
      const rel = String(file).toLowerCase();
      if (under(rel, toolRel) || under(rel, webRel) || rel.includes('/.') || rel.startsWith('.') || rel.endsWith('.ds_store')) return;
      clearTimeout(timer);
      timer = setTimeout(() => send('disk:changed', { root }), 1500);
    });
    watcher.on('error', () => { /* disks atvienots — strādājam bez vērošanas */ });
  } catch {
    watcher = null; // vērošana nav pieejama — paliek poga "Pārskenēt"
  }
}

/** Mape ir tukša (neskaitot slēptos failus kā .DS_Store). */
function isEmptyDir(dir) {
  try { return fs.readdirSync(dir).filter((f) => !f.startsWith('.')).length === 0; } catch { return false; }
}

// ---------- IPC ----------
function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try {
      return { ok: true, value: await fn(...args) };
    } catch (err) {
      console.error(channel, err);
      return { ok: false, error: err.message || String(err) };
    }
  });
}

handle('app:info', async () => ({ version: LOADER.codeVersion, appVersion: LOADER.builtinVersion, bins: media.findBinaries() }));
// 0.9.6: saskarne ielādējusies → jaunā koda versija "gatava" (ielādētāja pārbaudes režīms beidzas)
handle('app:ready', async () => { LOADER.confirm(); return true; });
handle('recent:list', readRecent);

handle('project:choose', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Atvērt projekta mapi', properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});

handle('project:open', async (root) => {
  if (!fs.existsSync(root)) throw new Error('Mape nav atrasta. Varbūt disks nav pievienots?');
  const res = await P.load(root);
  if (!res.data && !res.broken && isEmptyDir(root)) {
    // Tukša mape → tā pati plūsma kā "Jauns projekts"; projekts tiks veidots tieši šajā mapē.
    return { root, emptyFolder: true };
  }
  if (!res.data) {
    const preview = await ops.bootstrap(root);
    return { root, needsBootstrap: true, data: preview, warnings: res.warnings };
  }
  await pushRecent(root, res.data.project.title);
  watch(root, res.data);
  return { root, data: res.data, warnings: res.warnings };
});

handle('project:bootstrap', async (root, data) => {
  const d = P.normalize(data);
  await P.save(root, d);
  await P.journal(root, 'project-bootstrap', { cues: P.activeOrder(d).length });
  await pushRecent(root, d.project.title);
  watch(root, d);
  return d;
});

// Jauns projekts: dati vispirms melnrakstā (lietotnes datos), mapes — tikai ar pogu "Izveidot mapju struktūru".
const draftFile = () => path.join(app.getPath('userData'), 'melnraksts.json');
handle('draft:load', async () => {
  try { return P.normalize(JSON.parse(await fsp.readFile(draftFile(), 'utf8'))); } catch { return null; }
});
handle('draft:new', async () => P.defaults({ title: '' }));
handle('draft:save', async (data) => {
  await fsp.mkdir(path.dirname(draftFile()), { recursive: true });
  const tmp = `${draftFile()}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(data, null, 2));
  await fsp.rename(tmp, draftFile());
});
handle('draft:clear', async () => { await fsp.unlink(draftFile()).catch(() => {}); });

handle('project:create', async (draft, target) => {
  const d = P.normalize(draft);
  if (target) {
    // Autors jau izvēlējās (tukšu) mapi — projekts veidojas tieši tajā, bez apakšmapes.
    if (!fs.existsSync(target)) throw new Error('Izvēlētā mape vairs nav atrasta. Varbūt disks nav pievienots?');
    if (!isEmptyDir(target) && !fs.existsSync(path.join(target, 'PROJEKTI'))) {
      const r = await dialog.showMessageBox(win, {
        type: 'question', buttons: ['Izveidot šeit', 'Atcelt'], defaultId: 0, cancelId: 1,
        message: `Mapē ${path.basename(target)} tikmēr parādījušies faili.`,
        detail: 'Rīks pievienos tikai trūkstošās mapes un projekta failu; esošie faili netiks aiztikti.',
      });
      if (r.response !== 0) return null;
    }
    const res = await ops.createProject(target, d, { inPlace: true });
    await fsp.unlink(draftFile()).catch(() => {});
    await pushRecent(res.root, d.project.title);
    watch(res.root, d);
    return { root: res.root, data: res.data, created: res.created, intakeResult: res.intakeResult };
  }
  const r = await dialog.showOpenDialog(win, {
    title: 'Kur izveidot projekta mapi?',
    message: `Izvēlies mapi, kurā tiks izveidota projekta mape ${ops.projectFolderName(d)}`,
    buttonLabel: 'Izveidot šeit',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (r.canceled) return null;
  const res = await ops.createProject(r.filePaths[0], d);
  await fsp.unlink(draftFile()).catch(() => {});
  await pushRecent(res.root, d.project.title);
  watch(res.root, d);
  return { root: res.root, data: res.data, created: res.created, intakeResult: res.intakeResult };
});
handle('image:size', async (abs) => media.imageSize(abs));

handle('project:peek', async (root) => (await P.load(root)).data);
handle('intake:choose', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Izvēlies materiālus', properties: ['openFile', 'openDirectory', 'multiSelections'] });
  return r.canceled ? [] : r.filePaths;
});
handle('project:save', async (root, data) => P.save(root, P.normalize(data)));
handle('project:ensureStructure', async (root, data) => {
  const created = await P.ensureStructure(root, data);
  if (created.length) await P.journal(root, 'folders-create', { created });
  return created;
});
handle('project:ensureAeScripts', async (root, data) => {
  const created = await P.ensureAeScripts(root, P.normalize(data));
  if (created.length) await P.journal(root, 'ae-scripts-copy', { created });
  return created;
});
// ---------- komentāri ar taimkodu ----------
handle('comments:load', async (root) => comments.load(root));
handle('comments:loadAll', async (root) => comments.loadAll(root));
handle('comments:add', async (root, author, event) => {
  const e = await comments.append(root, author, event);
  // 0.9.2: -8 maina komentāru (izdzēš / atjauno / ✓ / atbild) → klientam automātiski (a.json), ja tas skar klienta komentāru
  if (e.type === 'state' || e.type === 'reply' || e.type === 'edit') scheduleAuthorSync(root);
  return e;
});

// ---------- nodošana operatoram ----------
handle('delivery:list', async (root, data) => {
  const d = P.normalize(data);
  const list = await delivery.listDeliveries(root, d);
  const galas = await delivery.listGala(root, d);
  return { deliveries: list, galas, now: delivery.serverNow(list), sources: delivery.deliveredSources(list) };
});
handle('delivery:plan', async (root, data) => {
  const d = P.normalize(data);
  const s = await catalog.scan(root, d);
  return delivery.plan(root, d, s.cues, await delivery.listDeliveries(root, d));
});
handle('delivery:create', async (root, data, cueIds, opts) => {
  const d = P.normalize(data);
  const s = await catalog.scan(root, d);
  const r = await delivery.create(root, d, s.cues, cueIds, opts || {}, (i, n, name) => send('delivery:progress', { i, n, name }));
  // LTC saraksts nodošanas paketē (0.6.1) — tikai, ja projektā ir LTC vērtības
  if (r && r.abs && ltc.hasAny(d)) {
    const dur = clipDurations(s.cues);
    for (const x of r.items || []) if (x.cue && x.duration) dur[x.cue] = x.duration;
    try { await writeLtcPdf(d, dur, path.join(r.abs, 'ltc.pdf')); r.ltcPdf = true; } catch (e) { r.ltcPdfError = e.message; }
  }
  return r;
});

// ---------- iestatījumi (0.9.5) ----------
// Vieni visiem projektiem: autors (komentāru id + vārds) un savs logo — lietotnes datu mapē (core/settings.js).
const setDir = () => app.getPath('userData');
async function settingsPublic() {
  const s = await settings.load(setDir());
  const lp = settings.logoPath(setDir(), s);
  let logoUrl = null;
  if (lp) { const st = await fsp.stat(lp); logoUrl = `${require('url').pathToFileURL(lp).href}?v=${Math.round(st.mtimeMs)}`; }
  return { author: s.author, saved: s.saved, logoUrl };
}
handle('settings:get', async () => settingsPublic());
handle('settings:saveAuthor', async (a) => { await settings.saveAuthor(setDir(), a || {}); return settingsPublic(); });
handle('settings:pickLogo', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Izvēlies logo', properties: ['openFile'], filters: [{ name: 'Attēli', extensions: settings.LOGO_EXT.map((e) => e.slice(1)) }] });
  if (r.canceled || !r.filePaths.length) return null;
  await settings.setLogo(setDir(), r.filePaths[0]);
  return settingsPublic();
});
handle('settings:setLogo', async (file) => { await settings.setLogo(setDir(), file); return settingsPublic(); });
handle('settings:resetLogo', async () => { await settings.resetLogo(setDir()); return settingsPublic(); });

// ---------- publicēšana klientam (0.7) ----------
// Servera iestatījumi — lietotnes mapē (publicesana.json); FTP parole šifrēta ar macOS Keychain (safeStorage).
const pubCfgFile = () => path.join(app.getPath('userData'), 'publicesana.json');
async function readPubCfg() { try { return JSON.parse(await fsp.readFile(pubCfgFile(), 'utf8')); } catch { return {}; } }
function pubCfgPublic(c) { return { host: c.host || '', port: c.port || 21, user: c.user || '', baseUrl: c.baseUrl || '', secure: c.secure !== false, hasPassword: !!c.passEnc }; }
async function ftpPassword(c) {
  if (!c.passEnc) throw new Error('FTP parole nav saglabāta. Iestatījumi → Klienta skats web.');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('macOS Keychain nav pieejams');
  return safeStorage.decryptString(Buffer.from(c.passEnc, 'base64'));
}
handle('publish:config', async () => pubCfgPublic(await readPubCfg()));
handle('publish:saveConfig', async (cfg, password) => {
  const old = await readPubCfg();
  const next = { host: String(cfg.host || '').trim(), port: Number(cfg.port) || 21, user: String(cfg.user || '').trim(), baseUrl: String(cfg.baseUrl || '').trim().replace(/\/+$/, ''), secure: cfg.secure !== false, passEnc: old.passEnc || null };
  if (!next.host) throw new Error('Ieraksti FTP serveri (piem. ftp.domens.lv)');
  if (!next.user) throw new Error('Ieraksti FTP lietotāju (piem. cuerator@domens.lv)');
  if (!/^https?:\/\//.test(next.baseUrl)) throw new Error('Adresei pārlūkā jāsākas ar https://');
  if (!password && !old.passEnc) throw new Error('Ieraksti FTP paroli');
  if (password) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('macOS Keychain nav pieejams — paroli nevar droši saglabāt');
    next.passEnc = safeStorage.encryptString(password).toString('base64');
  }
  await fsp.writeFile(pubCfgFile(), JSON.stringify(next, null, 2), { mode: 0o600 });
  return pubCfgPublic(next);
});
async function openFtp() {
  const c = await readPubCfg();
  const t = await publish.ftpTarget({ host: c.host, port: c.port, user: c.user, secure: c.secure !== false, password: await ftpPassword(c) });
  // sertifikāts bija servera nosaukumam — turpmāk pieslēdzas tieši tam
  if (t.host && t.host !== c.host) await fsp.writeFile(pubCfgFile(), JSON.stringify({ ...c, host: t.host }, null, 2), { mode: 0o600 });
  return t;
}
handle('publish:test', async () => {
  const t = await openFtp();
  try { const l = await t.list(''); return `${t.host} — ${l.size} faili mapē`; } finally { t.close(); }
});
// "Pārbaudīt serveri" (0.8): FTP + adrese + PHP + video pārlēkšana + slēgtās mapes; testa faili pēc tam izdzēsti
handle('publish:check', async () => {
  const c = await readPubCfg();
  if (!c.host || !c.passEnc) throw new Error('Vispirms ieraksti un saglabā servera datus.');
  let t;
  try { t = await openFtp(); } catch (e) {
    return [{ id: 'ftp', label: 'FTP pieslēgums', ok: false, detail: e.message }];
  }
  try { return await publish.serverCheck(t, c.baseUrl, { host: t.host }); } finally { t.close(); }
});
let publishing = null; // K7 (0.9.9): projekta nosaukums, kamēr notiek augšupielāde
handle('publish:run', async (root, data) => {
  if (publishing) throw new Error(`Jau publicē "${publishing}". Pagaidi, kamēr tas pabeigts.`);
  publishing = (data && data.project && data.project.title) || path.basename(root);
  try { return await publishRun(root, data); } finally { publishing = null; }
});
async function publishRun(root, data) {
  const c = await readPubCfg();
  const d = P.normalize(data);
  d.publish = { ...(d.publish || {}) };
  if (!d.publish.key) d.publish.key = publish.newKey();
  const s = await catalog.scan(root, d);
  const t = await openFtp();
  try {
    const st = await settings.load(setDir());
    const r = await publish.run(root, d, {
      target: t, baseUrl: c.baseUrl, scan: s, logo: settings.logoPath(setDir(), st), // 0.9.5: savs logo arī klienta lapā
      makeWebCopy: (src, out) => client.makeWebCopy(src, out),
      onProgress: (p) => send('publish:progress', { ...p, root }),
    });
    d.publish = { ...d.publish, url: r.url, dir: r.dir, lastAt: new Date().toISOString(), serverDir: r.serverDir || d.publish.serverDir || null, lastPassword: d.publish.password || null, versions: r.versions || {}, links: true }; // links — klienta lapa saprot …/#Saule (0.9.9)
    await publish.saveResult(root, d.publish);
    // pārbaude: vai augšupielādētais tiešām redzams adresē (FTP konta mape == "Adrese pārlūkā")
    try { const j = JSON.parse(await publish.http(`${r.url}pub.json`, { password: d.publish.password || null })); if (j.format !== 'cuerator-pub') throw new Error('x'); r.check = 'ok'; } catch (e) {
      r.check = `Faili augšupielādēti, bet adresē ${r.url} tie nav redzami. Visticamāk FTP konta mape nav public_html/cuerator (cPanel → FTP Accounts → Path).`;
    }
    return { ...r, publish: d.publish };
  } finally { t.close(); }
}
// 0.9: "Projekti serverī" — visi publicētie projekti (pub.json caur FTP: nosaukums, pasākuma datums, izmērs)
handle('publish:sites', async () => {
  const t = await openFtp();
  try { return await publish.listSites(t, { onProgress: (p) => send('publish:sitesProgress', p) }); } finally { t.close(); }
});
// 0.9: "Noņemt no servera" — dir nav dots → atvērtais projekts. Atvērtajam projektam vispirms ievelk klienta komentārus.
handle('publish:remove', async (root, data, dir) => {
  const d = data ? P.normalize(data) : null;
  if (d && data.publish) d.publish = { ...data.publish };
  const t = await openFtp();
  try {
    return await publish.removeSite(t, {
      dir: dir || null, root: root || null, data: d,
      confirm: async (info) => {
        const size = info.size != null ? `≈ ${fmtMB(info.size)}` : 'izmērs nav zināms';
        const r = await dialog.showMessageBox(win, {
          type: 'warning', buttons: ['Noņemt no servera', 'Atcelt'], defaultId: 1, cancelId: 1,
          message: `Noņemt "${info.title || info.dir}" no servera?`,
          detail: `Serverī tiks izdzēsta visa projekta mape ${info.dir} (${size}): video, kadri, bildes, klienta komentāri, parole. Saite klientam pārstās strādāt.\n\n`
            + (info.current ? 'Klienta komentāri vispirms tiks ievilkti rīkā un paliks pie numuriem. Vēlāk var publicēt no jauna — būs jauna saite.'
              : 'Šis projekts rīkā nav atvērts — klienta komentārus ievilkt nevar, tie tiks izdzēsti kopā ar mapi. Ja tie vajadzīgi — vispirms atver projektu un noņem to no cilnes Klientam.'),
        });
        return r.response === 0;
      },
    });
  } finally { t.close(); }
});
// 0.9.2: -8 izmaiņas klienta komentāros → a.json serverī ~5 s pēc pēdējās izmaiņas (vairākas izmaiņas — viena augšupielāde).
// Nekas nav mainījies klientam (piem. -8 iekšējais komentārs) — serverim nepieslēdzas. Bez interneta — renderer to pasaka
// cilnē Klientam; nākamā reize (jauna izmaiņa, atgriežoties rīkā, ik 5 min) mēģina vēlreiz.
const authorTimers = new Map();
function scheduleAuthorSync(root, delay = 5000) {
  clearTimeout(authorTimers.get(root));
  authorTimers.set(root, setTimeout(() => { authorTimers.delete(root); authorSync(root).catch(() => {}); }, delay));
}
async function authorSync(root) {
  const { data } = await P.load(root);
  if (!data || !data.publish || !data.publish.lastAt) return { skipped: 'nav publicēts' };
  try {
    const r = await publish.syncAuthor(root, data, openFtp);
    if (r.uploaded) send('publish:authorSync', { root, ok: true, at: r.at });
    return r;
  } catch (e) {
    send('publish:authorSync', { root, ok: false, error: e.message || String(e) });
    throw e;
  }
}
handle('publish:authorSync', async (root) => authorSync(root));
const fmtMB = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(0.1, b / 1e6).toFixed(b >= 1e8 ? 0 : 1)} MB`);
handle('publish:pull', async (root, data) => {
  const p = (data && data.publish) || {};
  if (!p.url) throw new Error('Projekts vēl nav publicēts');
  return publish.pullComments(root, p.url, p.lastPassword || null);
});

// ---------- atjauninājumi (0.9.6, ideja 11) ----------
// Pārbaude: pie palaišanas (klusi; bez interneta — nekas) un ar pogu. Instalē tikai poga "Atjaunot".
const upd = { last: null, error: null, busy: null, installed: null, progress: null };
const updOpts = () => ({
  fetch: (u, o) => net.fetch(u, o), ua: LOADER.codeVersion, codeVersion: LOADER.codeVersion, appVersion: LOADER.builtinVersion,
  userData: app.getPath('userData'), publicKey: update.builtinKey(),
});
function updStatus() {
  const s = require('./loader').readState(app.getPath('userData'));
  return {
    codeVersion: LOADER.codeVersion, appVersion: LOADER.builtinVersion, fromUpdate: LOADER.codeVersion !== LOADER.builtinVersion,
    packaged: app.isPackaged, hasKey: !!update.builtinKey(), last: upd.last, error: upd.error, busy: upd.busy, progress: upd.progress,
    installed: upd.installed, notice: s.notice || null, releasesUrl: update.RELEASES_URL,
  };
}
const updSend = () => send('update:status', updStatus());
async function updCheck({ quiet = false } = {}) {
  if (upd.busy) return updStatus();
  upd.busy = 'check'; if (!quiet) updSend();
  try { upd.last = await update.check(updOpts()); upd.error = null; } catch (e) { if (!quiet) upd.error = e.message || String(e); }
  upd.busy = null;
  updSend();
  return updStatus();
}
handle('update:status', async () => updStatus());
handle('update:check', async () => updCheck());
handle('update:install', async () => {
  const st = upd.last;
  if (!st || (st.status !== 'code' && st.status !== 'app')) throw new Error('Nav ko atjaunot — vispirms "Pārbaudīt"');
  if (upd.busy) throw new Error('Jau notiek');
  const m = st.manifest;
  if (st.status === 'app') {
    const r = await dialog.showMessageBox(win, {
      type: 'question', buttons: ['Atjaunot un restartēt', 'Atcelt'], defaultId: 0, cancelId: 1,
      message: `Atjaunot visu lietotni uz ${m.version}?`,
      detail: `Lejupielāde ≈ ${m.app.size ? fmtMB(m.app.size) : '?'}. Pēc pārbaudes Cuerator aizvērsies, nomainīs lietotni un atvērsies no jauna.\n\n`
        + 'macOS var pajautāt atļauju lietotnei mainīt citas lietotnes ("App Management") — atļauj. Projekta faili netiek aiztikti.',
    });
    if (r.response !== 0) return { canceled: true };
  }
  upd.busy = 'install'; upd.error = null; upd.progress = { got: 0, total: (m[st.status] && m[st.status].size) || 0 }; updSend();
  let lastSend = 0;
  const onProgress = (got, total) => { upd.progress = { got, total }; if (Date.now() - lastSend > 300) { lastSend = Date.now(); updSend(); } };
  try {
    if (st.status === 'code') {
      const r = await update.installCode(m, { ...updOpts(), onProgress });
      upd.installed = { version: r.version, kind: 'code' };
      return { installed: r.version };
    }
    const { execFile, spawn } = require('child_process');
    const run = require('util').promisify(execFile);
    const r = await update.installApp(m, {
      ...updOpts(), onProgress, exe: app.getPath('exe'), pid: process.pid, run,
      spawn: (cmd, a) => spawn(cmd, a, { detached: true, stdio: 'ignore' }).unref(),
    });
    upd.installed = { version: r.version, kind: 'app' };
    setTimeout(() => app.quit(), 300);
    return { installed: r.version, app: true };
  } catch (e) {
    upd.error = e.message || String(e);
    throw e;
  } finally { upd.busy = null; upd.progress = null; updSend(); }
});
handle('update:restart', async () => { if (publishing) throw new Error(`Vēl publicē "${publishing}". Restartē, kad tas pabeigts.`); app.relaunch(); setTimeout(() => app.quit(), 100); return true; });
handle('update:dismissNotice', async () => {
  const L = require('./loader');
  const s = L.readState(app.getPath('userData'));
  s.notice = null;
  L.writeState(app.getPath('userData'), s);
  return updStatus();
});

// ---------- LTC saraksts → PDF (0.6.1) ----------
/** Klipa garums numuram: aktīvais server fails, citādi build / stage. */
function clipDurations(scanCues) {
  const out = {};
  for (const [id, sc] of Object.entries(scanCues || {})) {
    const a = sc.active || {};
    const f = [a.server, a.build, a.stage].find((x) => x && x.meta && x.meta.duration);
    if (f) out[id] = f.meta.duration;
  }
  return out;
}
/** HTML → A4 PDF ar neredzamu logu (Electron printToPDF). */
async function writeLtcPdf(d, durations, file) {
  const w = new BrowserWindow({ show: false, webPreferences: { offscreen: true, javascript: false } });
  try {
    await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(ltc.html(d, P.activeOrder(d), durations)));
    const pdf = await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { marginType: 'none' } });
    await fsp.writeFile(file, pdf, { flag: 'wx' });
  } finally { w.destroy(); }
  return file;
}
handle('ltc:pdf', async (root, data) => {
  const d = P.normalize(data);
  if (!ltc.hasAny(d)) throw new Error('Nevienam numuram nav LTC. Ielīmē LTC sarakstu Projekta datos.');
  const s = await catalog.scan(root, d);
  const dir = path.join(P.toolDir(root), 'eksports');
  await fsp.mkdir(dir, { recursive: true });
  const base = `${(d.project.title || 'Projekts').replace(/[\\/:*?"<>|]+/g, '_')}_LTC_${new Date().toISOString().slice(0, 10)}`;
  let file = path.join(dir, `${base}.pdf`);
  for (let k = 2; fs.existsSync(file); k++) file = path.join(dir, `${base}_${k}.pdf`);
  await writeLtcPdf(d, clipDurations(s.cues), file);
  shell.showItemInFolder(file);
  return file;
});
handle('ltc:parse', async (text, data) => {
  const d = P.normalize(data);
  const fps = d.tech.fps || d.project.fps || 25;
  const order = P.activeOrder(d);
  return ltc.match(ltc.parseText(text, fps), order.map((id) => ({ id, title: d.cues[id].title, shortName: d.cues[id].shortName })));
});
// Atsaukt pēdējo nodošanu: faili atpakaļ uz SERVERIEM ar sākotnējiem nosaukumiem; nodošanas mape — uz miskasti.
handle('delivery:undo', async (root, data) => {
  const d = P.normalize(data);
  const prep = await delivery.undoPrepare(root, d);
  if (prep.problems.length) throw new Error(`Nevar atsaukt: ${prep.problems.join('; ')}`);
  const r = await dialog.showMessageBox(win, {
    type: 'warning', buttons: ['Atsaukt nodošanu', 'Atcelt'], defaultId: 1, cancelId: 1,
    message: `Atsaukt nodošanu ${prep.last.folder}?`,
    detail: `${prep.steps.length ? `Faili atgriezīsies RENDER/SERVERIEM ar sākotnējiem nosaukumiem:\n${prep.steps.slice(0, 12).map((x) => `• ${x.file} → ${path.basename(x.to)}`).join('\n')}${prep.steps.length > 12 ? `\n… un vēl ${prep.steps.length - 12}` : ''}\n\n` : ''}`
      + 'Nodošanas mape (ar izmainas.txt, cue sheet un klonētajām kopijām) aizies uz macOS miskasti — no turienes to var atgūt.'
      + '\n\nJa mape jau aizsūtīta operatoram, viņam par to jāpasaka.',
  });
  if (r.response !== 0) return { canceled: true };
  const res = await delivery.undoApply(root, d, prep);
  try { await shell.trashItem(prep.dirAbs); res.trashed = true; } catch (err) { res.trashed = false; res.trashError = err.message; }
  await P.journal(root, 'trash', { files: [path.relative(root, prep.dirAbs)] });
  return res;
});
handle('delivery:gala', async (root, data) => {
  const d = P.normalize(data);
  const s = await catalog.scan(root, d);
  return delivery.createGala(root, d, s.cues, (i, n, name) => send('delivery:progress', { i, n, name }));
});
handle('delivery:galaCleanup', async (root, data) => delivery.galaCleanupCandidates(root, P.normalize(data)));
// AE skripti ar pogu (0.6): pārbaude (kurš .aep atvērts) un palaišana caur AppleScript
handle('ae:check', async (root, data, step) => ae.check(root, step));
handle('ae:run', async (root, data, step, opts) => ae.run(root, P.normalize(data), step, opts || {}));
handle('ae:installPanel', async () => {
  const r = await ae.installPanel();
  if (r.manual) {
    // neizdevās — parāda paneļa failu Finder; mērķa mapi atver, ja AE atrasts
    shell.showItemInFolder(r.src);
    if (r.dirs && r.dirs[0]) shell.openPath(path.join(r.dirs[0], 'Scripts', 'ScriptUI Panels'));
  }
  return r;
});
// Klientu daļas pamati (0.6): klienta datu kopija (bez failu ceļiem) — priekšskatījumam un vēlākai publicēšanai
handle('client:preview', async (root, data) => {
  const d = P.normalize(data);
  const s = await catalog.scan(root, d);
  return client.clientData(d, s);
});
handle('delivery:exportNow', async (root, data) => delivery.exportServerNow(root, P.normalize(data)));

handle('project:scan', async (root, data) => catalog.scan(root, P.normalize(data)));
handle('journal:read', async (root) => P.readJournal(root));

handle('setlist:parse', async (text, data) => {
  const cues = Object.entries((data && data.cues) || {}).map(([id, c]) => ({ id, title: c.title, shortName: c.shortName }));
  return parseSetlist(text, cues, { projectArtist: (data && data.project && data.project.client) || '' });
});
handle('setlist:apply', async (root, data, rows, mode) => ops.applySetlist(root || null, P.normalize(data), rows, { mode }));

handle('intake:propose', async (root, data, paths) => {
  const d = P.normalize(data);
  const files = await intake.expand(paths);
  return { items: intake.propose(files, d), destinations: intake.destinations(d) };
});
handle('intake:copy', async (root, data, items) => intake.copyItems(root, P.normalize(data), items, (i, n) => send('intake:progress', { i, n })));
handle('cue:drop', async (root, data, cueId, paths, opts) => intake.dropOnCue(root, P.normalize(data), cueId, paths, opts || {}));
// 0.9.4 (9): video reference atskaņošanai — vai pats fails, vai proxy (PROJEKTI/Cuerator/cache/refs)
handle('ref:proxy', async (root, rel, opts) => {
  const r = await require('./core/refs').playable(root, rel, opts || {});
  return { url: r.abs ? require('url').pathToFileURL(r.abs).href : null, proxy: r.proxy, error: r.error || null };
});
handle('cue:pasteIdea', async (root, data, cueId) => {
  const img = clipboard.readImage();
  if (!img || img.isEmpty()) throw new Error('Starpliktuvē nav bildes. Ekrānuzņēmums starpliktuvē: ⌘⇧⌃4.');
  return intake.saveIdeaImage(root, P.normalize(data), cueId, img.toPNG());
});

/**
 * Dzēšana — vienīgais izņēmums no "rīks nedzēš": tikai pēc apstiprinājuma, uz macOS miskasti, ar žurnālu.
 * Atļauti tikai faili projekta mapē.
 */
handle('files:trash', async (root, rels, { title = 'Pārvietot uz miskasti?', detail = '' } = {}) => {
  const list = (rels || []).map((rel) => ({ rel, abs: P.resolveCI(root, rel) }))
    .filter((x) => path.resolve(x.abs).startsWith(path.resolve(root) + path.sep) && fs.existsSync(x.abs));
  if (!list.length) return { trashed: [] };
  const names = list.slice(0, 12).map((x) => '• ' + path.basename(x.abs)).join('\n') + (list.length > 12 ? `\n… un vēl ${list.length - 12}` : '');
  const r = await dialog.showMessageBox(win, {
    type: 'warning', buttons: ['Pārvietot uz miskasti', 'Atcelt'], defaultId: 1, cancelId: 1,
    message: title, detail: `${detail ? detail + '\n\n' : ''}${names}\n\nFailus var atgūt no macOS miskastes.`,
  });
  if (r.response !== 0) return { trashed: [], canceled: true };
  const trashed = [];
  const errors = [];
  for (const x of list) {
    try { await shell.trashItem(x.abs); trashed.push(x.rel); } catch (err) { errors.push({ rel: x.rel, message: err.message }); }
  }
  if (trashed.length) await P.journal(root, 'trash', { files: trashed });
  return { trashed, errors };
});

handle('ics:export', async (root, data) => {
  const d = P.normalize(data);
  const dir = path.join(P.toolDir(root), 'eksports');
  await fsp.mkdir(dir, { recursive: true });
  const r = await dialog.showSaveDialog(win, {
    title: 'Eksportēt kalendāram',
    defaultPath: path.join(dir, `${d.project.title.replace(/[\\/:]/g, '-')}.ics`),
    filters: [{ name: 'iCalendar', extensions: ['ics'] }],
  });
  if (r.canceled || !r.filePath) return null;
  await fsp.writeFile(r.filePath, ops.buildIcs(d), 'utf8');
  await P.journal(root, 'ics-export', { file: r.filePath });
  shell.showItemInFolder(r.filePath);
  return r.filePath;
});

function lyricsPath(root, cue) {
  return path.join(P.resolveCI(root, `${cue.folder}/teksts`), `${cue.shortName}.txt`);
}
handle('lyrics:read', async (root, cue) => {
  try { return await fsp.readFile(lyricsPath(root, cue), 'utf8'); } catch { return ''; }
});
handle('lyrics:write', async (root, cue, text) => {
  const file = lyricsPath(root, cue);
  const existed = fs.existsSync(file);
  if (!existed && !String(text).trim()) return null;
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, text, 'utf8');
  if (!existed) await P.journal(root, 'lyrics-create', { file: path.relative(root, file) });
  return file;
});

handle('shell:show', async (abs) => { shell.showItemInFolder(abs); });
handle('shell:open', async (abs) => {
  const err = await shell.openPath(abs);
  if (err) throw new Error(err);
});
handle('shell:openRel', async (root, rel) => {
  const abs = P.resolveCI(root, rel);
  if (!fs.existsSync(abs)) await fsp.mkdir(abs, { recursive: true });
  const err = await shell.openPath(abs);
  if (err) throw new Error(err);
});
handle('shell:external', async (url) => {
  if (!/^https?:\/\//i.test(url)) throw new Error('Atļautas tikai http(s) saites.');
  await shell.openExternal(url);
});

// ---------- logs ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1480,
    height: 960,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#141414',
    title: 'Cuerator',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // Aizverot — vispirms saskarne pabeidz saglabāšanu (maks. 3 s), tikai tad logs aizveras
  let closeOk = false;
  win.on('close', (e) => {
    if (closeOk || (win.webContents.isCrashed && win.webContents.isCrashed())) return;
    e.preventDefault();
    if (publishing) { // K7 (0.9.9)
      const r = dialog.showMessageBoxSync(win, {
        type: 'warning', buttons: ['Turpināt publicēt', 'Aizvērt tāpat'], defaultId: 0, cancelId: 0,
        message: `"${publishing}" vēl tiek publicēts klientam.`,
        detail: 'Ja aizvērsi tagad, augšupielāde tiks pārtraukta un klients turpinās redzēt iepriekšējo versiju. Vēlāk publicē vēlreiz.',
      });
      if (r === 0) return;
      publishing = null;
    }
    const finish = () => { if (closeOk) return; closeOk = true; if (!win.isDestroyed()) win.close(); };
    ipcMain.once('app:flushed', finish);
    send('app:willClose');
    setTimeout(finish, 3000);
  });
  // Saites no saskarnes vienmēr atveras pārlūkā, nevis lietotnē
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://') || !url.includes('/renderer/')) e.preventDefault();
  });
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { label: 'Fails', submenu: [
      { label: 'Sākums', accelerator: 'CmdOrCtrl+Shift+H', click: () => send('menu:home') },
      { label: 'Pārskenēt projektu', accelerator: 'CmdOrCtrl+R', click: () => send('menu:rescan') },
      { type: 'separator' },
      isMac ? { role: 'close', label: 'Aizvērt logu' } : { role: 'quit' },
    ] },
    { label: 'Rediģēt', submenu: [
      { label: 'Atsaukt', accelerator: 'CmdOrCtrl+Z', click: () => send('menu:undo') },
      { label: 'Atkārtot', accelerator: 'CmdOrCtrl+Shift+Z', click: () => send('menu:redo') },
      { label: 'Atkārtot ', accelerator: 'CmdOrCtrl+Y', click: () => send('menu:redo'), visible: false, acceleratorWorksWhenHidden: true },
      { type: 'separator' },
      { role: 'cut', label: 'Izgriezt' }, { role: 'copy', label: 'Kopēt' }, { role: 'paste', label: 'Ielīmēt' },
      { role: 'selectAll', label: 'Atlasīt visu' },
    ] },
    { label: 'Skats', submenu: [
      { role: 'togglefullscreen' },
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
      { type: 'separator' },
      { role: 'reload', accelerator: 'CmdOrCtrl+Shift+Alt+R' },
      { role: 'toggleDevTools' },
    ] },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  // 0.8: Dock ikona izstrādes režīmā (citādi rāda Electron ikonu); 0.9.3: Cuerator logo. Iepakotā lietotnē — no .icns.
  if (process.platform === 'darwin' && app.dock && !app.isPackaged) { try { app.dock.setIcon(path.join(__dirname, 'launcher', 'Cuerator.png')); } catch { /* nav kritiski */ } }
  buildMenu();
  createWindow();
  // 0.9.6: atjauninājumu pārbaude pēc palaišanas — klusi (bez interneta vai GitHub nepieejams → nekas)
  setTimeout(() => { updCheck({ quiet: true }).catch(() => {}); }, 4000);
});
app.on('window-all-closed', () => app.quit());
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
