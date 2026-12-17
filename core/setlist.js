'use strict';
// Setlist teksta sadalīšana numuros. Iecietīgs: neatpazīto iezīmē, nevis met ārā.

const { toShortName, uniqueShortName, normKey } = require('./names');

const L = '[\\p{L}\\p{N}]';
const word = (alts) => new RegExp(`(?<!${L})(?:${alts})(?!${L})`, 'iu');

const TYPE_RULES = [
  ['encore', word('encore|bis|piedeva')],
  ['intro', word('intro|ievads|uvertīra|uvertira|overture')],
  ['pāreja', word('pāreja|pareja|transition|interlude|starpspēle|starpspele|segue')],
  ['pauze', word('pauze|pause|starpbrīdis|starpbridis|intermission|break')],
  ['runa', word('runa|uzruna|speech|talk|monologs|sveiciens')],
  ['aina', word('aina|scene|cēliens|celiens|akts')],
  ['cits', word('outro|noslēgums|nosleguma|nosleegums')],
];

const SKIP_LINE = /^\s*(set\s*-?\s*list[e]?|setliste|programma|dziesmu\s+saraksts|kopā|kopa|total|kopējais\s+ilgums)\b/iu;
const SEP = '[-–—|:•·]';

function fmtDur(sec) {
  if (sec == null || !isFinite(sec)) return '';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

/** Ilgums brīvā tekstā: 3:58, 4.21, 3'58", 20 sek, 2 min. Atgriež {sec, text-bez-ilguma}. */
function extractDuration(text) {
  const pats = [
    { re: /(?<![\d:.])(\d{1,2}):(\d{2}):(\d{2})(?![\d:])/g, f: (m) => +m[1] * 3600 + +m[2] * 60 + +m[3] },
    { re: /(?<![\d:.])(\d{1,3}):(\d{2})(?![\d:])/g, f: (m) => +m[1] * 60 + +m[2] },
    { re: /(?<![\d:.,])(\d{1,2})[.,'′’](\d{2})(?:["″”])?(?![\d.,])/g, f: (m) => (+m[2] < 60 ? +m[1] * 60 + +m[2] : null) },
    { re: /(?<![\d.])(\d{1,4})\s*(?:s|sek|sec|seconds|sekundes|sekundēm|”|")(?!\p{L})\.?/giu, f: (m) => +m[1] },
    { re: /(?<![\d.])(\d{1,3})\s*(?:min|minūtes|minutes)(?!\p{L})\.?/giu, f: (m) => +m[1] * 60 },
  ];
  for (const p of pats) {
    const all = [...text.matchAll(p.re)];
    for (let i = all.length - 1; i >= 0; i--) {
      const m = all[i];
      const sec = p.f(m);
      if (sec == null) continue;
      const rest = text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length);
      return { sec, rest };
    }
  }
  return { sec: null, rest: text };
}

function cleanEdges(s) {
  return s
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(new RegExp(`^[\\s${'\\-–—|:•·*#>'}]+|[\\s${'\\-–—|:•·*#<'}]+$`, 'g'), '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function capFirst(s) {
  return s ? s.charAt(0).toLocaleUpperCase('lv') + s.slice(1) : s;
}

// Piedēkļi no Spotify/Apple Music u.c., kas nav dziesmas nosaukuma daļa → piezīmē
const SUFFIX_PART = /^(?:live(?:\s+(?:at|in|from)\b.*)?|(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?(?:\s+version)?|radio\s+edit|single\s+version|album\s+version|acoustic(?:\s+version)?|original\s+mix|extended(?:\s+mix|\s+version)?|instrumental|edit|mono|stereo|demo|bonus\s+track|official\s+(?:music\s+)?(?:video|audio)|lyric\s+video|dzīvajā|koncertierakst[sā])$/iu;
const SUFFIX_PAREN = /\s*[([]\s*(?:feat\.?|ft\.?|featuring|with|live|remaster(?:ed)?|radio\s+edit|acoustic|official|lyric|from\s+["“]|single\s+version|\d{4}\s+remaster)[^)\]]*[)\]]/giu;

function stripSuffixes(text) {
  const notes = [];
  const t = text.replace(SUFFIX_PAREN, (m) => { notes.push(m.trim().replace(/^[([]|[)\]]$/g, '')); return ' '; });
  return { text: t.replace(/\s{2,}/g, ' ').trim(), notes };
}

function detectType(text) {
  for (const [type, re] of TYPE_RULES) if (re.test(text)) return type;
  return 'dziesma';
}

function parseLine(raw) {
  const flags = [];
  let text = raw.replace(/ /g, ' ').trim();
  let nr = null;
  let artist = '';
  let sec = null;

  if (text.includes('\t')) {
    // Excel / tabulas rinda
    const cells = text.split('\t').map((c) => c.trim()).filter(Boolean);
    const textCells = [];
    for (const c of cells) {
      if (nr == null && /^#?\d{1,3}[.)]?$/.test(c)) { nr = parseInt(c.replace(/\D/g, ''), 10); continue; }
      const d = extractDuration(c);
      if (sec == null && d.sec != null && !/\p{L}{2,}/u.test(d.rest)) { sec = d.sec; continue; }
      textCells.push(c);
    }
    text = textCells[0] || '';
    if (textCells[1]) { artist = textCells[1]; flags.push('Pārbaudi izpildītāju'); }
  } else {
    const m = text.match(/^\s*(?:#|nr\.?\s*)?(\d{1,3})(?![:\d])(?:\s*[.)\]]\s*|\s*[-–—]\s+|\s+)(?=\S)/iu);
    if (m) { nr = parseInt(m[1], 10); text = text.slice(m[0].length); }
    const d = extractDuration(text);
    sec = d.sec;
    text = d.rest;
  }

  const type = detectType(text);
  // "ENCORE: Mājās" → nosaukums "Mājās"
  const prefix = text.match(new RegExp(`^\\s*(encore|bis|intro|outro)\\s*${SEP}\\s*(?=\\S)`, 'iu'));
  if (prefix) text = text.slice(prefix[0].length);

  text = cleanEdges(text);
  const st = stripSuffixes(text);
  const notes = st.notes;
  // "Ogles - Live — Prāta Vētra" → ["Ogles", "Live", "Prāta Vētra"]; izpildītāju izlemj parseSetlist (pēc atkārtojuma)
  const parts = [];
  for (const p of st.text.split(/\s+[-–—|]\s+/).map(cleanEdges).filter(Boolean)) {
    if (SUFFIX_PART.test(p)) notes.push(p);
    else parts.push(p);
  }
  return { nr, parts, artist: cleanEdges(artist), type, duration: sec, flags, raw, notes };
}

/** Rindas galīgais nosaukums/izpildītājs. artistKeys — izpildītāji, kas atkārtojas sarakstā vai ir projektā. */
function finalize(r, artistKeys) {
  let parts = [...r.parts];
  let artist = r.artist;
  if (!artist) {
    const i = parts.findIndex((p, k) => artistKeys.has(normKey(p)) && (parts.length > 1 || k > 0));
    if (i >= 0 && parts.length > 1) { artist = parts[i]; parts.splice(i, 1); }
  }
  if (!artist && parts.length === 2) {
    artist = parts[1];
    parts = [parts[0]];
    r.flags.push('Pārbaudi izpildītāju');
  }
  let title = capFirst(cleanEdges(parts.join(' – ')));
  if (!title && r.type !== 'dziesma') title = capFirst(r.type);
  if (!/\p{L}/u.test(title)) r.flags.push('Neatpazīts');
  const out = { nr: r.nr, title, artist: cleanEdges(artist), type: r.type, duration: r.duration, flags: r.flags, raw: r.raw, note: r.notes.join(', ') };
  return out;
}

/**
 * Sadala setlist tekstu numuros.
 * existingShortKeys — esošo numuru īsie nosaukumi (lai jaunie būtu unikāli).
 */
function parseSetlist(input, existingCues = [], { projectArtist = '' } = {}) {
  const lines = String(input || '').split(/\r?\n/);
  const rows = [];
  const raws = [];
  const taken = new Set(existingCues.map((c) => normKey(c.shortName)));
  const byKey = new Map();
  for (const c of existingCues) {
    byKey.set(normKey(c.title), c);
    byKey.set(normKey(c.shortName), c);
  }
  for (const raw of lines) {
    if (!raw.trim()) continue;
    if (/^[\s\-–—=_*.]+$/.test(raw)) continue;
    if (SKIP_LINE.test(raw)) {
      rows.push({ include: false, title: raw.trim(), artist: '', type: 'cits', duration: null, flags: ['Virsraksts — izlaists'], raw, shortName: '', note: '' });
      continue;
    }
    raws.push(parseLine(raw));
    rows.push(null); // aizpilda zemāk, kad zināms izpildītājs
  }
  // Izpildītājs = daļa, kas atkārtojas lielākajā daļā rindu (Prāta Vētra 10/10), vai projekta izpildītājs
  const freq = new Map();
  for (const r of raws) for (const p of new Set(r.parts.map(normKey))) freq.set(p, (freq.get(p) || 0) + 1);
  const multi = raws.filter((r) => r.parts.length > 1).length;
  const artistKeys = new Set();
  for (const [k, n] of freq) if (k && n >= 2 && n >= Math.max(2, multi * 0.5)) artistKeys.add(k);
  for (const a of String(projectArtist || '').split(/[,;&/]| un | and /i)) if (normKey(a)) artistKeys.add(normKey(a));

  let k = 0;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i] !== null) continue;
    const r = finalize(raws[k++], artistKeys);
    r.include = !r.flags.includes('Neatpazīts');
    const existing = byKey.get(normKey(r.title));
    if (existing) {
      r.cueId = existing.id;
      r.shortName = existing.shortName;
    } else {
      r.cueId = null;
      r.shortName = uniqueShortName(toShortName(r.title), taken);
      taken.add(normKey(r.shortName));
    }
    rows[i] = r;
  }
  return rows;
}

module.exports = { parseSetlist, parseLine, extractDuration, fmtDur };
