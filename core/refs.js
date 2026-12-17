'use strict';
// 0.9.4 (7, 9): numura references — secība un saraksts. Faili paliek diskā; secība ir tikai project.json (cues.<id>.refOrder, rel ceļi).

/**
 * Redzamā secība: vispirms refOrder (kas vēl ir), pārējie pēc mtime augošā (jaunākie beigās).
 * files — scan ieraksti ar rel un mtime.
 */
function orderRefs(files, order) {
  const byRel = new Map(files.map((f) => [f.rel, f]));
  const out = [];
  const seen = new Set();
  for (const rel of Array.isArray(order) ? order : []) {
    const f = byRel.get(rel);
    if (f && !seen.has(rel)) { out.push(f); seen.add(rel); }
  }
  const rest = files.filter((f) => !seen.has(f.rel)).sort((a, b) => a.mtime - b.mtime || a.name.localeCompare(b.name));
  return [...out, ...rest];
}

/**
 * Saglabājamā secība: tikai esošie (redzamie + paslēptie) faili; paslēptie — beigās, lai atjaunojot nezaudē vietu.
 * visibleRels — pašreizējā redzamā secība; oldOrder — iepriekš saglabātā; existing — visi references/ faili (rel).
 */
function pruneOrder(visibleRels, oldOrder, existing) {
  const ex = new Set(existing);
  const vis = visibleRels.filter((r) => ex.has(r));
  const visSet = new Set(vis);
  const hidden = (oldOrder || []).filter((r) => ex.has(r) && !visSet.has(r));
  return [...vis, ...hidden];
}

/** Pārvieto elementu from → to (indeksi sarakstā). Atgriež jaunu masīvu. */
function move(list, from, to) {
  const a = list.slice();
  if (from < 0 || from >= a.length) return a;
  const [x] = a.splice(from, 1);
  a.splice(Math.max(0, Math.min(a.length, to)), 0, x);
  return a;
}

/** Aizstāj: jaunais ieņem vecā vietu secībā. */
function replaceInOrder(order, oldRel, newRel) {
  const a = (order || []).filter((r) => r !== newRel);
  const i = a.indexOf(oldRel);
  if (i >= 0) a[i] = newRel; else a.push(newRel);
  return a;
}

const fs = require('fs');
const path = require('path');

/**
 * Video reference atskaņošanai: atgriež { abs, proxy } — abs ir vai nu pats fails (kodeks der pārlūkam), vai proxy kopija
 * kešatmiņā. Avots netiek aiztikts. Ja proxy nevar izveidot (nav ffmpeg) — { abs: null, error }.
 */
async function playable(root, rel, { force = false } = {}) {
  const P = require('./project');
  const media = require('./media');
  const abs = P.resolveCI(root, rel);
  if (!path.resolve(abs).startsWith(path.resolve(root) + path.sep)) throw new Error('Fails ārpus projekta.');
  const st = fs.statSync(abs);
  const f = { rel, abs, size: st.size, mtime: st.mtimeMs };
  let meta = null;
  try { meta = await media.probe(abs); } catch { /* bojāts / nelasāms */ }
  if (!force && !media.needsProxy(meta)) return { abs, proxy: false, meta };
  try {
    const out = await media.makeProxy(abs, f, path.join(P.toolDir(root), 'cache'), !!(meta && meta.hasAudio));
    return out ? { abs: out, proxy: true, meta } : { abs: null, proxy: false, meta, error: 'ffmpeg nav atrasts' };
  } catch (e) { return { abs: null, proxy: false, meta, error: String(e.stderr || e.message || '').trim().split('\n').pop() }; }
}

module.exports = { playable, orderRefs, pruneOrder, move, replaceInOrder };
