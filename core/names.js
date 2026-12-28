'use strict';
// Nosaukumu likumi: īsais nosaukums, versijas, lomas, failu tipi.
// Tīrs modulis bez atkarībām — testējams ar parasto Node.

const path = require('path');

const EXT = {
  video: ['.mp4', '.mov', '.m4v', '.mxf', '.avi', '.webm', '.mkv'],
  audio: ['.wav', '.aif', '.aiff', '.mp3', '.m4a', '.flac', '.aac', '.ogg'],
  image: ['.png', '.jpg', '.jpeg', '.tif', '.tiff', '.psd', '.webp', '.gif', '.heic', '.bmp'],
  model: ['.skp', '.glb', '.gltf', '.obj', '.fbx', '.blend', '.c4d', '.3ds', '.dae', '.usdz', '.stl', '.3dm'],
  doc: ['.pdf', '.dwg', '.dxf', '.docx', '.doc', '.txt', '.xlsx', '.xls', '.csv', '.pages', '.numbers', '.rtf', '.key', '.pptx'],
  ae: ['.aep', '.aet', '.jsx', '.jsxbin', '.ffx'],
};

function fileKind(name) {
  const ext = path.extname(name).toLowerCase();
  for (const k of Object.keys(EXT)) if (EXT[k].includes(ext)) return k;
  return 'other';
}

function stripDiacritics(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** Salīdzināšanas atslēga: bez garumzīmēm, mazie burti, viss pārējais → "_". */
function normKey(s) {
  return stripDiacritics(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

/** Īsais nosaukums failiem: "Mājās (bis)" → "Majas_bis". */
function toShortName(title) {
  const s = stripDiacritics(title).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return s || 'Numurs';
}

function uniqueShortName(base, takenKeys) {
  let name = base;
  let i = 2;
  while (takenKeys.has(normKey(name))) name = `${base}_${i++}`;
  return name;
}

/** Mapes nosaukums numuram: kā virsraksts, tikai bez simboliem, ko Finder/exFAT neatļauj. */
function safeFolderName(title) {
  const s = String(title || '').replace(/[\\/:*?"<>|]/g, '-').replace(/^\.+/, '').trim();
  return s || 'Numurs';
}

/**
 * Versija faila nosaukuma beigās (bez paplašinājuma).
 * Atpazīst: _v3, _v03, -v3, " v3", " 3", "_13", "Nosaukums5".
 * Ja nav — versija 1, explicit=false.
 */
function parseVersion(stem) {
  const tries = [
    /^(.*?)[_\- ]v0*(\d{1,4})$/i,
    /^(.*?)[_\- ]0*(\d{1,4})$/,
    /^(.*?[A-Za-z])v0*(\d{1,4})$/,
    /^(.*?[A-Za-z])0*(\d{1,4})$/,
  ];
  for (const re of tries) {
    const m = stem.match(re);
    if (m && m[1]) return { base: m[1], version: parseInt(m[2], 10) || 0, explicit: true };
  }
  return { base: stem, version: 1, explicit: false };
}

const ROLE_WORDS = ['build', 'stage', 'server', 'audio', 'tests'];
const AUDIO_SUBROLES = [
  // Secība svarīga: "Saule MINUS final" ir minus, nevis master.
  ['minus', ['minus', 'minuss', 'instrumental', 'instr', 'playback', 'backing']],
  ['click', ['click', 'klik', 'klikis', 'metronome', 'tc', 'ltc', 'timecode']],
  ['ref', ['ref', 'reference', 'demo', 'rough']],
  ['master', ['master', 'mix', 'final']],
];

function audioSubrole(stem) {
  const toks = normKey(stem).split('_');
  for (const [role, words] of AUDIO_SUBROLES) if (words.some((w) => toks.includes(w))) return role;
  return null;
}

/**
 * Atrod numuru pēc īsā nosaukuma faila nosaukumā. Garākā sakritība uzvar.
 * cues: [{id, shortName}]
 */
function matchCue(stem, cues) {
  const key = '_' + normKey(stem) + '_';
  let best = null;
  for (const c of cues) {
    const sk = normKey(c.shortName);
    if (!sk) continue;
    if (key.includes('_' + sk + '_') && (!best || sk.length > best.len)) best = { id: c.id, len: sk.length };
  }
  return best ? best.id : null;
}

/** Pilna renderu nosaukuma analīze: 010_Saule_server_alpha_v4 */
function parseRenderName(fileName, cues) {
  const ext = path.extname(fileName);
  const stem = path.basename(fileName, ext);
  const v = parseVersion(stem);
  const toks = normKey(v.base).split('_');
  const nrMatch = stem.match(/^(\d{1,4})[_\- ]/);
  return {
    stem,
    ext: ext.toLowerCase(),
    nr: nrMatch ? nrMatch[1] : null,
    version: v.version,
    versionExplicit: v.explicit,
    alpha: toks.includes('alpha'),
    nameRole: ROLE_WORDS.find((r) => toks.includes(r)) || null,
    audioSub: audioSubrole(v.base),
    cueId: cues ? matchCue(v.base, cues) : null,
  };
}

/** Versija nosaukumā — vismaz divi cipari (-8 lēmums 2026-12-28): v04, v14. Lasot der arī v4 — tā pati versija. */
const verTag = (n) => `v${String(n).padStart(2, '0')}`;

/** Kompozīcijas/faila bāzes nosaukums: Saule_build (numura nav — 2026-12-01). */
function compName(shortName, role) {
  return `${shortName}_${role}`;
}

function pad(nr, digits = 3) {
  return String(nr).padStart(digits, '0');
}

/**
 * Saņemta audio versija (0.9.7): audio paliek ar oriģinālo nosaukumu, tāpēc "Saule 2024.wav" vai "Saule 24-48.wav" nav versija.
 * Droši: v2. Skaitlis bez "v" (mix3, Saule_2) — tikai līdz 20.
 */
function audioVersion(stem) {
  const m = stem.match(/(?:^|[_\- (.])v0*(\d{1,3})(?=$|[_\- ).])/i);
  if (m) return { version: parseInt(m[1], 10) || 1, explicit: true };
  const v = parseVersion(stem);
  return v.explicit && v.version >= 1 && v.version <= 20 ? { version: v.version, explicit: true } : { version: 1, explicit: false };
}

/** Audio loma no project.json (pinnedFiles): "audio-minus" un "minus" ir tas pats. */
const audioRoleKey = (r) => { const s = String(r || '').replace(/^audio-/, ''); return s === 'click' ? 'click' : ['master', 'minus', 'ref'].includes(s) ? `audio-${s}` : 'audio'; };

module.exports = {
  verTag, audioVersion, audioRoleKey, EXT, fileKind, stripDiacritics, normKey, toShortName, uniqueShortName, safeFolderName,
  parseVersion, audioSubrole, matchCue, parseRenderName, compName, pad,
};
