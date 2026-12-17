'use strict';
// 0.9.6 (ideja 11): mazs ZIP lasītājs/rakstītājs koda paketei (bez atkarībām, tikai Node zlib).
// Atbalsta: parastus failus (deflate vai store), mapes. NEatbalsta (un atsakās): simboliskās saites, šifrēšanu,
// ZIP64, ceļus ārpus mērķa mapes ("..", absolūtus). Visas lietotnes zip (Cuerator.app ar saitēm) — macOS `ditto`.

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');

// ---------- CRC32 ----------
const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Fiksēts laiks (1980-01-01) — vienāds saturs → vienāds zip (atkārtojama būve)
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

/**
 * Uzraksta zip. entries — [{ name: 'core/a.js', data: Buffer, mode?: 0o644 }], nosaukumi ar '/'.
 * Atgriež Buffer.
 */
function write(entries) {
  const locals = [];
  const central = [];
  let offset = 0;
  const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
  for (const e of sorted) {
    const name = Buffer.from(e.name.replace(/\\/g, '/'), 'utf8');
    const raw = e.data;
    const comp = zlib.deflateRawSync(raw, { level: 9 });
    const useDeflate = comp.length < raw.length;
    const body = useDeflate ? comp : raw;
    const crc = crc32(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6); // UTF-8 nosaukumi
    lh.writeUInt16LE(useDeflate ? 8 : 0, 8);
    lh.writeUInt16LE(DOS_TIME, 10);
    lh.writeUInt16LE(DOS_DATE, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(name.length, 26);
    lh.writeUInt16LE(0, 28);
    locals.push(lh, name, body);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE((3 << 8) | 20, 4); // Unix
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(useDeflate ? 8 : 0, 10);
    ch.writeUInt16LE(DOS_TIME, 12);
    ch.writeUInt16LE(DOS_DATE, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE((((e.mode || 0o644) | 0o100000) << 16) >>> 0, 38); // parasts fails
    ch.writeUInt32LE(offset, 42);
    central.push(ch, name);
    offset += 30 + name.length + body.length;
  }
  const cdSize = central.reduce((s, b) => s + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(sorted.length, 8);
  end.writeUInt16LE(sorted.length, 10);
  end.writeUInt32LE(cdSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...central, end]);
}

/** Drošs relatīvs ceļš (bez .., bez absolūta, bez tukšām daļām). Citādi — kļūda. */
function safeName(name) {
  const n = String(name).replace(/\\/g, '/');
  if (!n || n.startsWith('/') || /^[a-zA-Z]:/.test(n) || n.includes('\0')) throw new Error(`Nederīgs ceļš paketē: ${name}`);
  const parts = n.split('/');
  if (parts.some((p) => p === '..')) throw new Error(`Nederīgs ceļš paketē: ${name}`);
  return n;
}

/**
 * Nolasa zip → [{ name, dir, data }]. Pārbauda CRC. Simboliskās saites, šifrēti faili, ZIP64 → kļūda.
 * maxTotal — maks. atpakotais apjoms (aizsardzība pret "zip bumbu").
 */
function read(buf, { maxTotal = 300 * 1024 * 1024 } = {}) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Nav derīgs zip fails');
  const count = buf.readUInt16LE(eocd + 10);
  const cdOff = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOff === 0xffffffff) throw new Error('ZIP64 netiek atbalstīts');
  const out = [];
  let p = cdOff;
  let total = 0;
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Bojāts zip (centrālais katalogs)');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28);
    const xlen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const madeBy = buf.readUInt16LE(p + 4) >> 8;
    const ext = buf.readUInt32LE(p + 38);
    const lho = buf.readUInt32LE(p + 42);
    const name = safeName(buf.toString('utf8', p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (flags & 1) throw new Error('Šifrēts zip netiek atbalstīts');
    const unixMode = madeBy === 3 ? (ext >>> 16) & 0xffff : 0;
    if ((unixMode & 0o170000) === 0o120000) throw new Error(`Simboliskā saite paketē nav atļauta: ${name}`);
    if (name.endsWith('/')) { out.push({ name: name.replace(/\/+$/, ''), dir: true }); continue; }
    if (buf.readUInt32LE(lho) !== 0x04034b50) throw new Error('Bojāts zip (lokālā galvene)');
    const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
    const body = buf.subarray(start, start + csize);
    total += usize;
    if (total > maxTotal) throw new Error('Pakete par lielu');
    let data;
    if (method === 0) data = Buffer.from(body);
    else if (method === 8) data = zlib.inflateRawSync(body, { maxOutputLength: Math.max(usize, 1) });
    else throw new Error(`Nezināma saspiešana (${method}): ${name}`);
    if (data.length !== usize || crc32(data) !== crc) throw new Error(`Bojāts fails paketē: ${name}`);
    out.push({ name, dir: false, data, mode: unixMode & 0o777 });
  }
  return out;
}

/** Atpako uz mapi (kurai jābūt tukšai vai neesošai). */
async function extractTo(buf, dest) {
  const items = read(buf);
  const root = path.resolve(dest);
  await fsp.mkdir(root, { recursive: true });
  for (const it of items) {
    const abs = path.resolve(root, it.name);
    if (abs !== root && !abs.startsWith(root + path.sep)) throw new Error(`Nederīgs ceļš paketē: ${it.name}`);
    if (it.dir) { await fsp.mkdir(abs, { recursive: true }); continue; }
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    await fsp.writeFile(abs, it.data, { mode: it.mode && it.mode & 0o111 ? 0o755 : 0o644 });
  }
  return items.filter((x) => !x.dir).length;
}

/** Mapes faili zip ierakstiem (rel ceļi ar '/'). filter(rel, isDir) → false — izlaiž. Simboliskās saites izlaiž. */
async function collect(dir, { prefix = '', filter = () => true } = {}) {
  const out = [];
  async function walk(abs, rel) {
    for (const ent of (await fsp.readdir(abs, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      const a = path.join(abs, ent.name);
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) { if (filter(r, true)) await walk(a, r); continue; }
      if (!ent.isFile() || !filter(r, false)) continue;
      const st = await fsp.stat(a);
      out.push({ name: prefix + r, data: await fsp.readFile(a), mode: st.mode & 0o111 ? 0o755 : 0o644 });
    }
  }
  await walk(dir, '');
  return out;
}

module.exports = { write, read, extractTo, collect, crc32, safeName };
