'use strict';
// 0.9.7 (ideja 15): ekrāni. Viens ekrāns (noklusējums) — viss kā līdz 0.9.6: tech.output / tech.serverOutput / settings.serverMapping,
// faili <īsais>_build_v3, <īsais>_server_v3. Vairāki (tech.displays, 2–10) — katram savs nosaukums, izmērs, AE kompozīcija un fails.
//
// Dati (project.json):
//   tech.displays: [{ id, name, fileName, oldFileNames, output, serverMapping, serverOutput }]
//     — pirmais ieraksts = esošais build mapping: tā izmēri paliek tech.output / serverOutput / settings.serverMapping (viens avots);
//     — name: kā saka operators ("Slice 1"); fileName: kā failos ("Slice_1"; maināms ar roku); oldFileNames: agrākie (vecie faili paliek atpazīti).
//   tech.displaysRemoved: noņemtie ekrāni — lai to faili nekļūtu par pirmā ekrāna versijām.
//
// Failu nosaukumi, ja ekrānu ir vairāki (-8 lēmums 2026-12-28):
//   ekrānam NAV atsevišķa render mapping → bez lomas vārda: Saule_MAIN_v4 (RENDER/BUILD — preview, RENDER/SERVERIEM — servera fails);
//   IR atsevišķs → Saule_build_MAIN_v4 un Saule_server_MAIN_v4. Stage — viens visiem: Saule_stage_v4.
// Faili bez ekrāna nosaukuma (no laika, kad ekrāns bija viens) pieder pirmajam ekrānam. Nekas netiek pārsaukts.
// Tas pats likums ir AE skriptos 1–4 (ExtendScript nevar ielādēt šo moduli) — mainot šeit, jāmaina arī tur (sk. test/screens.test.js).

const names = require('./names');

const MAX = 10;
const RENDER_ROLES = ['build', 'stage', 'server'];

const rawDisplays = (data) => ((data && data.tech && Array.isArray(data.tech.displays)) ? data.tech.displays : []);
const size = (o) => ({ width: (o && o.width) || null, height: (o && o.height) || null, source: (o && o.source) || '' });

/** Vai projektā ir vairāki ekrāni (2+)? */
const isMulti = (data) => rawDisplays(data).length > 1;

/** Visi ekrāni vienādā formā. Viens ekrāns → viens ieraksts bez nosaukuma. */
function list(data) {
  const t = (data && data.tech) || {};
  const raw = rawDisplays(data);
  const first = { id: (raw[0] && raw[0].id) || 'e1', index: 0, name: (raw[0] && raw[0].name) || '', fileName: (raw[0] && raw[0].fileName) || '',
    oldFileNames: (raw[0] && raw[0].oldFileNames) || [], mapping: (data && data.settings && data.settings.serverMapping) === 'compact' ? 'compact' : 'same',
    output: size(t.output), serverOutput: size(t.serverOutput) };
  return [first, ...raw.slice(1).map((s, i) => ({ id: s.id, index: i + 1, name: s.name || '', fileName: s.fileName || '', oldFileNames: s.oldFileNames || [],
    mapping: s.serverMapping === 'compact' ? 'compact' : 'same', output: size(s.output), serverOutput: size(s.serverOutput) }))];
}

/** Servera faila gaidāmais izmērs ekrānam. */
const serverSize = (s) => (s.mapping === 'compact' ? s.serverOutput : s.output);

/** Ekrāni failu atpazīšanai: [{ id, names: [normalizēti], removed }]. Tukšs — projektam ekrānu nosaukumu nekad nav bijis. */
function known(data) {
  const conv = (s, removed) => ({ id: s.id, removed, names: [s.fileName, ...(s.oldFileNames || [])].map(names.normKey).filter(Boolean) });
  const raw = rawDisplays(data);
  if (!raw.length) return [];
  return [...raw.map((s) => conv(s, false)), ...((data.tech.displaysRemoved || []).map((s) => conv(s, true)))].filter((s) => s.names.length);
}

/** Lomas atslēga skenēšanā un final: pirmajam ekrānam "build", pārējiem "build@<id>". Stage — vienmēr viena. */
const roleKey = (role, screen) => (!screen || !screen.index || role === 'stage' ? role : `${role}@${screen.id}`);
const baseRole = (key) => String(key).split('@')[0];

/** Noklusētais nosaukums failos no operatora nosaukuma: "Slice 1" → "Slice_1", "Ekrāns Ā" → "Ekrans_A". */
function toFileName(name) {
  const s = names.stripDiacritics(name).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (!s) return '';
  if (!badForm(s)) return s;
  return `Ekrans_${s.replace(/v(\d+)$/i, '$1').replace(/alpha/gi, 'alfa')}`; // "v2" → "Ekrans_2"
}

/** Forma, ko nevar atšķirt no versijas, lomas vai alfa atzīmes. */
function badForm(fileName) {
  const toks = names.normKey(fileName).split('_');
  if (/^\d+$/.test(toks.join(''))) return 'tikai cipari';
  if (/^v\d+$/.test(toks[toks.length - 1])) return 'izskatās pēc versijas (v2)';
  if (RENDER_ROLES.includes(toks[0])) return `sākas ar "${toks[0]}"`;
  if (toks.includes('alpha')) return 'satur "alpha"';
  return null;
}

/** Vai nosaukums failos der? Atgriež kļūdas tekstu vai null. displays — tech.displays; selfId — labojamais ekrāns. */
function checkFileName(fileName, displays, selfId) {
  if (!fileName) return 'Ekrānam vajag nosaukumu.';
  if (!/^[A-Za-z0-9]+(_[A-Za-z0-9]+)*$/.test(fileName)) return 'Failos der tikai burti bez garumzīmēm, cipari un apakšsvītra.';
  const bad = badForm(fileName);
  if (bad) return `Šāds nosaukums failos neder: ${bad}.`;
  const key = names.normKey(fileName);
  for (const s of displays || []) {
    if (s.id === selfId) continue;
    if (names.normKey(s.fileName) === key) return `"${fileName}" jau ir citam ekrānam.`;
    if ((s.oldFileNames || []).some((n) => names.normKey(n) === key)) return `"${fileName}" ir ekrāna "${s.name}" agrākais nosaukums — tā faili tad sajauktos.`;
  }
  return null;
}

/** Kompozīcijas / faila bāze bez versijas. */
function baseName(shortName, role, screen, multi) {
  if (!multi || role === 'stage' || !screen.fileName) return `${shortName}_${role}`;
  return screen.mapping === 'compact' ? `${shortName}_${role}_${screen.fileName}` : `${shortName}_${screen.fileName}`;
}

/** project.json → derīga forma (ar roku labots vai vecs fails). */
function normalizeDisplays(tech) {
  const arr = (x) => (Array.isArray(x) ? x : []);
  const strs = (x) => arr(x).filter((s) => typeof s === 'string' && s);
  const seen = new Set();
  const conv = (s, i, prefix) => {
    let id = /^[a-z0-9_]+$/i.test(s.id || '') ? s.id : `${prefix}${i + 1}`;
    while (seen.has(id)) id += '_';
    seen.add(id);
    return { id, name: String(s.name || ''), fileName: String(s.fileName || '') || toFileName(s.name || ''), oldFileNames: strs(s.oldFileNames) };
  };
  const objs = (x) => arr(x).filter((s) => s && typeof s === 'object');
  const displays = objs(tech.displays).slice(0, MAX).map((s, i) => {
    const base = conv(s, i, 'e');
    return i === 0 ? base : { ...base, output: size(s.output), serverMapping: s.serverMapping === 'compact' ? 'compact' : 'same', serverOutput: size(s.serverOutput) };
  });
  return { displays, displaysRemoved: objs(tech.displaysRemoved).map((s, i) => conv(s, i, 'n')) };
}

/** Lomas, alfas, ekrāna un varianta nolasīšana no daļas PĒC īsā nosaukuma ("build_main_v2" → build · main · variants v2). */
function readTail(rest, screens) {
  let r = rest;
  const eat = (w) => {
    if (r === w) { r = ''; return true; }
    if (r.startsWith(`${w}_`)) { r = r.slice(w.length + 1); return true; }
    return false;
  };
  const all = screens.flatMap((s) => s.names.map((n) => ({ s, n }))).sort((a, b) => b.n.length - a.n.length);
  const eatScreen = () => { const hit = all.find((x) => eat(x.n)); return hit ? hit.s : null; };
  let role = null;
  let alpha = false;
  let screen = eatScreen();
  if (!screen) {
    role = RENDER_ROLES.find((x) => eat(x)) || null;
    if (role) { alpha = eat('alpha'); screen = eatScreen(); }
  }
  const toks = r.split('_').filter(Boolean);
  if (toks.includes('alpha')) alpha = true;
  const variant = toks.filter((t) => t !== 'alpha').join('_') || null;
  return { role, alpha, screen, variant };
}

/**
 * Nosaukums (bez versijas) → numurs, loma, ekrāns. Numuru meklē tikai PIRMS lomas / ekrāna, lai ekrāns "Centrs" netraucē numuram "Centrs".
 * Ja der vairāki numuri — garākais, aiz kura seko loma vai ekrāns. null — nosaukums neatbilst konvencijai.
 */
function splitName(base, cues, screens) {
  const key = names.normKey(base);
  let best = null;
  for (const k of [key, key.replace(/^\d{1,4}_/, '')]) {
    for (const c of cues) {
      const sk = names.normKey(c.shortName);
      if (!sk || !k.startsWith(`${sk}_`)) continue;
      const t = readTail(k.slice(sk.length + 1), screens);
      if (!t.role && !t.screen) continue;
      if (!best || sk.length > best.len) best = { ...t, cueId: c.id, len: sk.length };
    }
    if (best) return best;
  }
  return null;
}

/** Rendera nosaukuma analīze projektam ar ekrānu nosaukumiem. Bez tiem — tieši tā pati, kas līdz 0.9.6. */
function parseRender(fileName, cues, screens) {
  const info = names.parseRenderName(fileName, cues);
  if (!screens || !screens.length) return { ...info, screen: null };
  const v = names.parseVersion(info.stem);
  let hit = splitName(v.base, cues || [], screens);
  // "Saule_Slice_1" bez versijas: 1 ir ekrāna nosaukuma daļa, nevis versija
  if (v.explicit && !/v\d+$/i.test(info.stem) && !(hit && hit.screen)) {
    const whole = splitName(info.stem, cues || [], screens);
    if (whole && whole.screen && !whole.variant) return { ...info, version: 1, versionExplicit: false, alpha: whole.alpha, nameRole: whole.role, cueId: whole.cueId, screen: whole.screen };
  }
  if (hit) return { ...info, alpha: hit.alpha, nameRole: hit.role, cueId: hit.cueId, screen: hit.screen };
  // Neatbilst konvencijai — kā līdz šim, bet numuru meklē tikai daļā pirms lomas (ja tāda ir)
  const m = names.normKey(v.base).match(/^(.+?)_(?:build|stage|server)(?:_|$)/);
  return { ...info, cueId: m ? names.matchCue(m[1], cues || []) : info.cueId, screen: null };
}

module.exports = { MAX, isMulti, list, serverSize, known, roleKey, baseRole, toFileName, checkFileName, baseName, normalizeDisplays, splitName, parseRender };
