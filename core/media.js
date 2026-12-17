'use strict';
// ffprobe / ffmpeg: metadati un kadri. Ja ffmpeg nav — viss turpina strādāt bez kadriem un ilgumiem.

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

let bins = null;

function unpacked(p) {
  return p ? p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep) : p;
}

function firstExisting(list) {
  for (const p of list) if (p && fs.existsSync(p)) return p;
  return null;
}

/** Atrod ffprobe/ffmpeg: vispirms iepakotos (npm), tad Homebrew / sistēmas. */
function findBinaries() {
  if (bins) return bins;
  let probeStatic = null;
  let ffmpegStatic = null;
  // 0.9.4 (K5): @ffprobe-installer/ffprobe — uz Mac arm64 ir īsts arm64 ffprobe (ffprobe-static darwin/arm64 bija x86_64)
  try { probeStatic = unpacked(require('@ffprobe-installer/ffprobe').path); } catch { /* nav uzinstalēts */ }
  try { ffmpegStatic = unpacked(require('ffmpeg-static')); } catch { /* nav uzinstalēts */ }
  const sys = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'];
  bins = {
    ffprobe: firstExisting([process.env.CUERATOR_FFPROBE, probeStatic, ...sys.map((d) => d + '/ffprobe')]),
    ffmpeg: firstExisting([process.env.CUERATOR_FFMPEG, ffmpegStatic, ...sys.map((d) => d + '/ffmpeg')]),
  };
  return bins;
}

function run(bin, args, timeout = 60000) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(err, { stderr: String(stderr || '').slice(-500) }));
      else resolve(String(stdout));
    });
  });
}

function parseRate(r) {
  if (!r || r === '0/0') return null;
  const [a, b] = r.split('/').map(Number);
  return b ? Math.round((a / b) * 1000) / 1000 : a;
}

async function probe(abs, bin) {
  const ffprobe = bin || findBinaries().ffprobe;
  if (!ffprobe) return null;
  const out = await run(ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', abs], 30000);
  const j = JSON.parse(out);
  const v = (j.streams || []).find((s) => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
  const a = (j.streams || []).find((s) => s.codec_type === 'audio');
  const duration = parseFloat((j.format && j.format.duration) || (v && v.duration) || (a && a.duration)) || null;
  return {
    duration,
    width: v ? v.width : null,
    height: v ? v.height : null,
    fps: v ? parseRate(v.avg_frame_rate) || parseRate(v.r_frame_rate) : null,
    codec: v ? v.codec_name : a ? a.codec_name : null,
    codecTag: v ? v.codec_tag_string : null,
    profile: v ? v.profile || null : null,
    pixFmt: v ? v.pix_fmt : null,
    hasAudio: !!a,
    sampleRate: a ? +a.sample_rate : null,
    channels: a ? a.channels : null,
  };
}

/** Kešatmiņa PROJEKTI/Cuerator/cache/probe.json — izmetama, atjaunojas pati. */
class ProbeCache {
  constructor(cacheDir) {
    this.file = path.join(cacheDir, 'probe.json');
    this.map = {};
    this.dirty = false;
    try { this.map = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.map = {}; }
  }
  key(f) { return `${f.rel}|${f.size}|${Math.round(f.mtime)}`; }
  get(f) { return this.map[this.key(f)]; }
  set(f, meta) { this.map[this.key(f)] = meta; this.dirty = true; }
  async flush() {
    if (!this.dirty) return;
    await fsp.mkdir(path.dirname(this.file), { recursive: true });
    await fsp.writeFile(this.file, JSON.stringify(this.map), 'utf8');
    this.dirty = false;
  }
}

/** Kadrs no video: pct 0..1 → jpg kešatmiņā. Atgriež absolūto ceļu. */
function thumbPath(f, pct, cacheDir) {
  const id = crypto.createHash('sha1').update(`${f.rel}|${f.size}|${Math.round(f.mtime)}`).digest('hex').slice(0, 16);
  return path.join(cacheDir, 'thumbs', `${id}_${Math.round(pct * 100)}.jpg`);
}

async function thumbnail(abs, f, duration, pct, cacheDir) {
  const { ffmpeg } = findBinaries();
  if (!ffmpeg || !duration) return null;
  const out = thumbPath(f, pct, cacheDir);
  if (fs.existsSync(out)) return out;
  await fsp.mkdir(path.dirname(out), { recursive: true });
  const t = Math.max(0, Math.min(duration - 0.05, duration * pct));
  const tmp = out + '.tmp.jpg';
  await run(ffmpeg, ['-v', 'error', '-y', '-ss', t.toFixed(3), '-i', abs, '-frames:v', '1',
    '-vf', 'scale=min(1280\\,iw):-2', '-q:v', '4', tmp], 120000);
  await fsp.rename(tmp, out);
  return out;
}

/** Attēla izmēri no galvenes (PNG, JPEG) — bez ārējām programmām. */
function imageSize(abs) {
  let fd;
  try {
    fd = fs.openSync(abs, 'r');
    const buf = Buffer.alloc(64 * 1024);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    if (n > 24 && buf.readUInt32BE(0) === 0x89504e47) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    // PSD: "8BPS", augstums 14., platums 18. baitā (big-endian)
    if (n > 26 && buf.toString('ascii', 0, 4) === '8BPS') {
      return { width: buf.readUInt32BE(18), height: buf.readUInt32BE(14) };
    }
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i + 9 < n) {
        if (buf[i] !== 0xff) { i++; continue; }
        const marker = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
        }
        i += 2 + len;
      }
    }
  } catch { /* nav nolasāms */ } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  return null;
}

/** Vienkārša rinda, lai ffmpeg neapgrūtina datoru. */
class Queue {
  constructor(concurrency = 2) { this.c = concurrency; this.active = 0; this.items = []; this.keys = new Set(); }
  push(key, fn) {
    if (this.keys.has(key)) return;
    this.keys.add(key);
    this.items.push({ key, fn });
    this.next();
  }
  idle() {
    if (!this.active && !this.items.length) return Promise.resolve();
    return new Promise((res) => { (this.waiters = this.waiters || []).push(res); });
  }
  next() {
    if (!this.active && !this.items.length && this.waiters) { this.waiters.splice(0).forEach((r) => r()); }
    while (this.active < this.c && this.items.length) {
      const { key, fn } = this.items.shift();
      this.active++;
      Promise.resolve().then(fn).catch(() => {}).finally(() => { this.active--; this.keys.delete(key); this.next(); });
    }
  }
}

/** Kodeki, ko pārlūks / Electron <video> atskaņo pats. Pārējiem (ProRes, DXV, HAP…) vajag proxy. Pieņemts (nav pārbaudīts uz Mac). */
const NATIVE_CODECS = ['h264', 'vp8', 'vp9', 'av1'];
const needsProxy = (meta) => !meta || !meta.codec || !NATIVE_CODECS.includes(meta.codec) || (meta.width || 0) > 4096;

/**
 * 0.9.4 (9): video references atskaņošanas proxy → PROJEKTI/Cuerator/cache/refs/<hash>.mp4 (H.264 ≤1280 px, viegls).
 * Avots paliek neskarts. Atgriež absolūto ceļu vai null, ja nav ffmpeg.
 */
async function makeProxy(abs, f, cacheDir, hasAudio) {
  const { ffmpeg } = findBinaries();
  if (!ffmpeg) return null;
  const id = crypto.createHash('sha1').update(`${f.rel}|${f.size}|${Math.round(f.mtime)}`).digest('hex').slice(0, 16);
  const out = path.join(cacheDir, 'refs', `${id}.mp4`);
  if (fs.existsSync(out)) return out;
  await fsp.mkdir(path.dirname(out), { recursive: true });
  const tmp = out + '.tmp.mp4';
  const args = ['-v', 'error', '-y', '-i', abs, '-vf', "scale='min(1280,iw)':-2", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
    ...(hasAudio ? ['-c:a', 'aac', '-b:a', '128k'] : ['-an']), '-movflags', '+faststart', tmp];
  try { await run(ffmpeg, args, 30 * 60 * 1000); await fsp.rename(tmp, out); } catch (e) { await fsp.unlink(tmp).catch(() => {}); throw e; }
  return out;
}

module.exports = { NATIVE_CODECS, needsProxy, makeProxy, findBinaries, probe, ProbeCache, thumbnail, thumbPath, imageSize, Queue };
