// 0.9.7: ekrānu nosaukumu likumi saskarnei — tie paši, kas core/screens.js (test/screens.test.js pārbauda, ka abi sakrīt).
// Bez importiem, lai to var ielādēt arī tests.
export const MAX_SCREENS = 10;
const strip = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const normKey = (s) => strip(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

function badForm(fileName) {
  const toks = normKey(fileName).split('_');
  if (/^\d+$/.test(toks.join(''))) return 'tikai cipari';
  if (/^v\d+$/.test(toks[toks.length - 1])) return 'izskatās pēc versijas (v2)';
  if (['build', 'stage', 'server'].includes(toks[0])) return `sākas ar "${toks[0]}"`;
  if (toks.includes('alpha')) return 'satur "alpha"';
  return null;
}

/** "Slice 1" → "Slice_1" */
export function toFileName(name) {
  const s = strip(name).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (!s) return '';
  if (!badForm(s)) return s;
  return `Ekrans_${s.replace(/v(\d+)$/i, '$1').replace(/alpha/gi, 'alfa')}`;
}

/** Kļūdas teksts vai null. */
export function checkFileName(fileName, displays, selfId) {
  if (!fileName) return 'Ekrānam vajag nosaukumu.';
  if (!/^[A-Za-z0-9]+(_[A-Za-z0-9]+)*$/.test(fileName)) return 'Failos der tikai burti bez garumzīmēm, cipari un apakšsvītra.';
  const bad = badForm(fileName);
  if (bad) return `Šāds nosaukums failos neder: ${bad}.`;
  const key = normKey(fileName);
  for (const s of displays || []) {
    if (s.id === selfId) continue;
    if (normKey(s.fileName) === key) return `"${fileName}" jau ir citam ekrānam.`;
    if ((s.oldFileNames || []).some((n) => normKey(n) === key)) return `"${fileName}" ir ekrāna "${s.name}" agrākais nosaukums — tā faili tad sajauktos.`;
  }
  return null;
}
export const sameFileName = (a, b) => normKey(a) === normKey(b);
