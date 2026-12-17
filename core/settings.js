'use strict';
// 0.9.5: lietotnes iestatījumi (vieni visiem projektiem) — lietotnes datu mapē (iestatijumi.json, app.getPath('userData')).
//   author — kas raksta komentārus šajā datorā: id (komentāru fails komentari/<id>.jsonl) un vārds (redzams komentāros);
//   logo   — savs logo (fails tajā pašā mapē); nav → Cuerator logo.
// Servera (FTP) iestatījumi paliek atsevišķi (publicesana.json, parole macOS Keychain) — tos lasa main.js.
// Rīks raksta tikai savā mapē; lietotāja failus neaiztiek (savu logo NOKOPĒ, oriģināls paliek).

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const FILE = 'iestatijumi.json';
const DEFAULT_ID = 'autors';
const LOGO_EXT = ['.png', '.jpg', '.jpeg', '.svg', '.webp'];
const LOGO_MAX = 5 * 1024 * 1024;
const RESERVED = ['klients', 'client'];

/** Komentāru faila nosaukumam derīgs id: mazie latīņu burti, cipari, - un _ (garumzīmes noņem). */
function slugId(s) {
  const id = String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return id && !RESERVED.includes(id) ? id : '';
}

function normalize(s) {
  const a = (s && s.author) || {};
  const logo = s && typeof s.logo === 'string' && LOGO_EXT.includes(path.extname(s.logo).toLowerCase()) && path.basename(s.logo) === s.logo ? s.logo : null;
  return {
    author: { id: slugId(a.id) || DEFAULT_ID, name: String(a.name || '').trim().slice(0, 40) },
    logo,
  };
}

async function load(dir) {
  try { return { ...normalize(JSON.parse(await fsp.readFile(path.join(dir, FILE), 'utf8'))), saved: true }; } catch { return { ...normalize({}), saved: false }; }
}

async function write(dir, s) {
  await fsp.mkdir(dir, { recursive: true });
  const out = normalize(s);
  await fsp.writeFile(path.join(dir, FILE), JSON.stringify(out, null, 2));
  return { ...out, saved: true };
}

/** Saglabā autoru. id tukšs → no vārda (ja derīgs), citādi "autors". */
async function saveAuthor(dir, { id, name } = {}) {
  const cur = await load(dir);
  const nextId = slugId(id) || slugId(name) || DEFAULT_ID;
  return write(dir, { ...cur, author: { id: nextId, name } });
}

/** Nokopē logo failu uz iestatījumu mapi (logo<ext>); iepriekšējo savu logo failu noņem (rīka paša fails). */
async function setLogo(dir, src) {
  const ext = path.extname(src).toLowerCase();
  if (!LOGO_EXT.includes(ext)) throw new Error('Logo jābūt PNG, JPG, SVG vai WebP failam');
  const st = await fsp.stat(src);
  if (st.size > LOGO_MAX) throw new Error('Logo fails par lielu (maks. 5 MB)');
  const cur = await load(dir);
  await fsp.mkdir(dir, { recursive: true });
  const name = `logo${ext}`;
  await fsp.copyFile(src, path.join(dir, name));
  if (cur.logo && cur.logo !== name) await fsp.rm(path.join(dir, cur.logo), { force: true });
  return write(dir, { ...cur, logo: name });
}

async function resetLogo(dir) {
  const cur = await load(dir);
  if (cur.logo) await fsp.rm(path.join(dir, cur.logo), { force: true });
  return write(dir, { ...cur, logo: null });
}

/** Sava logo absolūtais ceļš vai null (ja nav vai fails pazudis). */
function logoPath(dir, s) {
  if (!s || !s.logo) return null;
  const p = path.join(dir, s.logo);
  return fs.existsSync(p) ? p : null;
}

module.exports = { FILE, DEFAULT_ID, LOGO_EXT, slugId, normalize, load, saveAuthor, setLogo, resetLogo, logoPath };
