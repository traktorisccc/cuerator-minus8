// Atsaukt / atkārtot (⌘Z / ⌘Y, ⌘⇧Z) visām projekta datu izmaiņām.
// Princips: pirms izmaiņas saglabājam visa project.json momentuzņēmumu atmiņā (fails ir mazs).
// Failu darbības (kopēšana, mapes, miskaste) netiek atsauktas — tās ir diskā ar savu apstiprinājumu.

const MAX = 100;
const MERGE_MS = 1500; // rakstīšana vienā laukā ar īsām pauzēm = viens solis

let undoStack = [];
let redoStack = [];
let base = null; // pēdējais "apstiprinātais" stāvoklis (JSON)
let lastPush = { at: 0, el: null };

// 0.8: "redzētie" klienta komentāri un publicēšanas dati nav lietotāja labojumi — vēsturē tos neliek un
// atsaucot neatjauno (citādi ⌘Z atgrieztu "jauns" atzīmes vai veco saiti klientam).
const SKIP = ['clientSeen', 'publish'];
const snap = (data) => JSON.stringify({ ...data, ...Object.fromEntries(SKIP.map((k) => [k, undefined])) });
const keep = (restored, current) => { for (const k of SKIP) { if (current && current[k] !== undefined) restored[k] = current[k]; else delete restored[k]; } return restored; };

/** Jauns projekts / pārslēgšanās: vēsture sākas no jauna. */
export function resetHistory(data) {
  undoStack = [];
  redoStack = [];
  base = data ? snap(data) : null;
  lastPush = { at: 0, el: null };
}

/** Pirms saglabāšanas: ja dati mainījušies kopš pēdējā soļa — iepriekšējais stāvoklis aiziet vēsturē. */
export function commit(data) {
  if (!data) return;
  const now = snap(data);
  if (base === null) { base = now; return; }
  if (now === base) return;
  const el = document.activeElement;
  const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA');
  const merge = typing && lastPush.el === el && Date.now() - lastPush.at < MERGE_MS && undoStack.length;
  if (!merge) {
    undoStack.push(base);
    if (undoStack.length > MAX) undoStack.shift();
  }
  lastPush = { at: Date.now(), el: typing ? el : null };
  redoStack = [];
  base = now;
}

export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;

/** Atgriež { data, label } vai null. */
export function undo(current) {
  commit(current);
  if (!undoStack.length) return null;
  const prev = undoStack.pop();
  redoStack.push(base);
  const label = describe(JSON.parse(base), JSON.parse(prev));
  base = prev;
  lastPush = { at: 0, el: null };
  return { data: keep(JSON.parse(prev), current), label };
}

export function redo(current) {
  commit(current);
  if (!redoStack.length) return null;
  const next = redoStack.pop();
  undoStack.push(base);
  const label = describe(JSON.parse(base), JSON.parse(next));
  base = next;
  lastPush = { at: 0, el: null };
  return { data: keep(JSON.parse(next), current), label };
}

// ---------- cilvēkam saprotams apraksts, kas mainījās ----------
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const CUE_KEYS = {
  status: 'statuss', final: 'apstiprinātā versija (★)', notes: 'piezīmes', fields: 'lauki', title: 'nosaukums',
  shortName: 'īsais nosaukums', artist: 'izpildītājs', type: 'tips', ignoredFiles: 'noņemti faili', links: 'audio saites',
  duration: 'ilgums', customFields: 'lauki', thumbnails: 'kadri', refOrder: 'references secība', refsClient: 'references klientam', pinnedFiles: 'failu piesaiste (audio loma, versija)',
};

export function describe(a, b) {
  if (!a || !b) return 'izmaiņa';
  const out = [];
  const ca = a.cues || {};
  const cb = b.cues || {};
  const added = Object.keys(cb).filter((k) => !ca[k]);
  const removed = Object.keys(ca).filter((k) => !cb[k]);
  if (added.length || removed.length) out.push('numuri');
  for (const id of Object.keys(cb)) {
    if (!ca[id] || eq(ca[id], cb[id])) continue;
    const keys = Object.keys(CUE_KEYS).filter((k) => !eq(ca[id][k], cb[id][k]));
    out.push(`${keys.map((k) => CUE_KEYS[k]).join(', ') || 'numurs'} — ${cb[id].title || ca[id].title}`);
  }
  if (!eq(a.setlists, b.setlists) && !added.length && !removed.length) out.push('secība');
  if (!eq(a.project, b.project)) out.push('pasākums');
  if (!eq(a.tech, b.tech)) out.push('tehniskie dati');
  if (!eq(a.settings, b.settings)) out.push('iestatījumi');
  if (!eq(a.pendingIntake, b.pendingIntake)) out.push('materiālu saraksts');
  return out.slice(0, 2).join('; ') || 'izmaiņa';
}
