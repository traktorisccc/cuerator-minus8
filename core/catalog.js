'use strict';
// Skenēšana + metadati (ffprobe) + kadri (ffmpeg) fonā. Lieto Electron galvenais process un testi.

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const P = require('./project');
const media = require('./media');
const { scan } = require('./scan');

const ROLE_THUMBS = ['build', 'stage', 'server'];
const PCTS = [0.1, 0.5, 0.9];

function createCatalog({ onUpdate = () => {} } = {}) {
  const probeQueue = new media.Queue(3);
  const thumbQueue = new media.Queue(2);
  const caches = new Map();
  const timers = new Map();

  const cacheFor = (root) => {
    if (!caches.has(root)) caches.set(root, new media.ProbeCache(path.join(P.toolDir(root), 'cache')));
    return caches.get(root);
  };
  const fileUrl = (abs) => pathToFileURL(abs).href;

  /** Sagrupē paziņojumus: ne biežāk kā reizi 0,8 s. */
  const updated = (root) => {
    clearTimeout(timers.get(root));
    timers.set(root, setTimeout(async () => {
      await cacheFor(root).flush().catch(() => {});
      onUpdate(root);
    }, 800));
  };

  function decorate(root, f, wantThumbs, pcts = PCTS) {
    const cache = cacheFor(root);
    f.url = fileUrl(f.abs);
    if (f.kind !== 'video' && f.kind !== 'audio') return;
    const meta = cache.get(f);
    f.meta = meta || null;
    if (!meta && media.findBinaries().ffprobe) {
      probeQueue.push('p:' + f.abs, async () => {
        try {
          cache.set(f, await media.probe(f.abs));
        } catch (err) {
          cache.set(f, { error: String(err.stderr || err.message || '').trim().slice(0, 200) });
        }
        updated(root);
      });
    }
    if (!wantThumbs || f.kind !== 'video') return;
    f.thumbs = pcts.map(() => null);
    if (!meta || !meta.duration || meta.error) return;
    const cacheDir = path.join(P.toolDir(root), 'cache');
    pcts.forEach((pct, i) => {
      const out = media.thumbPath(f, pct, cacheDir);
      if (fs.existsSync(out)) f.thumbs[i] = fileUrl(out);
      else thumbQueue.push('t:' + out, async () => { await media.thumbnail(f.abs, f, meta.duration, pct, cacheDir); updated(root); });
    });
  }

  async function run(root, data) {
    const s = await scan(root, data);
    for (const c of Object.values(s.cues)) {
      for (const [role, list] of Object.entries(c.roles)) {
        for (const f of list) decorate(root, f, ROLE_THUMBS.includes(role.split('@')[0]) && f === c.active[role]);
      }
      // 0.9.4: video references — metadati + viens kadrs (10%); bildēm tikai url
      c.ideas.forEach((f) => { if (f.kind === 'video') decorate(root, f, true, [0.1]); else f.url = fileUrl(f.abs); });
      c.hiddenFiles.forEach((f) => { f.url = fileUrl(f.abs); });
    }
    s.hidden.forEach((f) => { f.url = fileUrl(f.abs); });
    s.unattached.forEach((f) => decorate(root, f, false));
    for (const k of Object.keys(s.stage)) s.stage[k].forEach((f) => { f.url = fileUrl(f.abs); });
    s.stage.mapping.forEach((f) => { f.size2 = media.imageSize(f.abs); });
    s.bins = media.findBinaries();
    return s;
  }

  async function idle() {
    await Promise.all([probeQueue.idle(), thumbQueue.idle()]);
    for (const c of caches.values()) await c.flush();
  }

  return { scan: run, idle };
}

module.exports = { createCatalog };
