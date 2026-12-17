'use strict';
// LTC saraksts (0.6.1, -8 lēmums 2026-12-02): ielīmēts teksts → numuru LTC Start / End; eksports PDF.
// Imports tikai no teksta (nokopēts no jebkura dokumenta). PDF: Song · Start · End · LTC duration · Klipa duration.
// Pre-roll / post-roll laukus neveido — tos nosaka uz vietas pasākumā.

const names = require('./names');

const TC_RE = /(\d{1,2})[:.](\d{2})[:.](\d{2})[:;.](\d{2})/g;
const NO_LTC_RE = /\b(no\s*ltc|nav\s*ltc|bez\s*ltc|—|-{1,2})\s*$/i;

/** "HH:MM:SS:FF" → kadri (fps noapaļots, bez drop-frame). null, ja nav derīgs. */
function tcToFrames(tc, fps) {
  const m = String(tc || '').trim().match(/^(\d{1,2})[:.](\d{2})[:.](\d{2})[:;.](\d{2})$/);
  if (!m) return null;
  const fr = Math.round(fps || 25);
  const [h, mi, s, f] = m.slice(1).map(Number);
  if (mi > 59 || s > 59 || f >= fr) return null;
  return ((h * 60 + mi) * 60 + s) * fr + f;
}

/** Kadri → "HH:MM:SS:FF". */
function framesToTc(frames, fps) {
  if (frames == null || !Number.isFinite(frames)) return '';
  const fr = Math.round(fps || 25);
  const neg = frames < 0;
  let f = Math.abs(Math.round(frames));
  const p2 = (n) => String(n).padStart(2, '0');
  const ff = f % fr; f = Math.floor(f / fr);
  return `${neg ? '−' : ''}${p2(Math.floor(f / 3600))}:${p2(Math.floor(f / 60) % 60)}:${p2(f % 60)}:${p2(ff)}`;
}

/** Sekundes → "HH:MM:SS:FF". */
const secToTc = (sec, fps) => (sec == null ? '' : framesToTc(Math.round(sec * Math.round(fps || 25)), fps));

/** Normalizēta salīdzināšanai: mazie burti, bez garumzīmēm un pieturzīmēm. */
const norm = (s) => names.stripDiacritics(String(s || '')).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Parsē ielīmēto tekstu. Katrā rindā: [numurs] nosaukums [Start [End]] | "No LTC".
 * Atdalītāji: tabi, vairākas atstarpes, ; | ,
 * Atgriež [{ line, nr, title, start, end, none, error }].
 */
function parseText(text, fps = 25) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/ /g, ' ').trim();
    if (!line) continue;
    const tcs = [...line.matchAll(TC_RE)].map((m) => m[0]);
    let rest = line.replace(TC_RE, ' ');
    const none = !tcs.length && NO_LTC_RE.test(rest);
    rest = rest.replace(/\b(no\s*ltc|nav\s*ltc|bez\s*ltc)\b/ig, ' ').replace(/[\t;|,]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    const mNr = rest.match(/^(\d{1,3})[.)]?\s+(.*)$/);
    const nr = mNr ? Number(mNr[1]) : null;
    const title = (mNr ? mNr[2] : rest).replace(/^[-–—:\s]+|[-–—:\s]+$/g, '').trim();
    // virsraksta rindas ("Song Start End", "LTC") izlaiž
    if (!tcs.length && !none && (/^(song|dziesma|nr\.?|ltc)(\s+(start|end|sākums|beigas))*$/i.test(title) || !title)) continue;
    const row = { line, nr, title, start: tcs[0] || null, end: tcs[1] || null, none, error: null };
    if (!tcs.length && !none) row.error = 'nav taimkoda';
    for (const k of ['start', 'end']) {
      if (row[k]) {
        row[k] = row[k].replace(/[.;]/g, ':');
        const [h, m, s, f] = row[k].split(':');
        row[k] = [h.padStart(2, '0'), m, s, f].join(':');
        if (tcToFrames(row[k], fps) == null) row.error = `nederīgs taimkods ${row[k]} (${Math.round(fps)} fps)`;
      }
    }
    if (!row.error && row.start && row.end && tcToFrames(row.end, fps) <= tcToFrames(row.start, fps)) row.error = 'End nav pēc Start';
    out.push(row);
  }
  return out;
}

/**
 * Piesaista rindas numuriem: vispirms pēc nosaukuma (arī bez garumzīmēm), tad pēc numura setlistā.
 * cues: [{ id, title, shortName }] aktīvā setlist secībā. Atgriež rindas ar cueId (vai null).
 */
function match(rows, cues) {
  const used = new Set();
  const byTitle = new Map();
  for (const c of cues) {
    for (const k of [norm(c.title), norm(c.shortName)]) if (k && !byTitle.has(k)) byTitle.set(k, c.id);
  }
  const res = rows.map((r) => ({ ...r, cueId: null, how: null }));
  for (const r of res) {
    const id = byTitle.get(norm(r.title));
    if (id && !used.has(id)) { r.cueId = id; r.how = 'nosaukums'; used.add(id); }
  }
  for (const r of res) {
    if (r.cueId || r.nr == null) continue;
    const c = cues[r.nr - 1];
    if (c && !used.has(c.id)) { r.cueId = c.id; r.how = 'numurs'; used.add(c.id); }
  }
  return res;
}

/** Numura LTC no datiem: { start, end, none } vai null. */
const cueLtc = (c) => (c && c.ltc && (c.ltc.start || c.ltc.none) ? c.ltc : null);

/**
 * Rindas PDF / tabulai. durations: { cueId: sekundes } (klipa garums).
 * Atgriež { fps, rows: [{ nr, title, start, end, ltcDur, clipDur, none, missing }] }.
 */
function table(data, order, durations = {}) {
  const fps = (data.tech && data.tech.fps) || (data.project && data.project.fps) || 25;
  const rows = order.map((id, i) => {
    const c = data.cues[id];
    const l = cueLtc(c);
    const s = l && l.start ? tcToFrames(l.start, fps) : null;
    const e = l && l.end ? tcToFrames(l.end, fps) : null;
    return {
      id, nr: String(i + 1).padStart(2, '0'), title: c.title,
      start: l && !l.none ? l.start || '' : '', end: l && !l.none ? l.end || '' : '',
      ltcDur: s != null && e != null && e > s ? framesToTc(e - s, fps) : '',
      clipDur: durations[id] ? secToTc(durations[id], fps) : '',
      none: !!(l && l.none), missing: !l,
    };
  });
  return { fps, rows };
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

/** Vienkārša A4 lapa (tāda pati kā iesūtītais piemērs) — HTML, ko Electron pārvērš PDF. */
function html(data, order, durations = {}) {
  const { fps, rows } = table(data, order, durations);
  const title = (data.project && data.project.title) || 'Projekts';
  const date = (data.project && data.project.date) || '';
  const tr = rows.map((r) => `<tr${r.none || r.missing ? ' class="no"' : ''}><td>${r.nr} ${esc(r.title)}</td>`
    + (r.none || r.missing ? `<td class="muted">${r.none ? 'No LTC' : '—'}</td><td></td><td></td>` : `<td>${r.start}</td><td>${r.end}</td><td>${r.ltcDur}</td>`)
    + `<td>${r.clipDur}</td></tr>`).join('\n');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>LTC — ${esc(title)}</title><style>
@page { size: A4; margin: 18mm 16mm; }
body { font-family: Helvetica, Arial, sans-serif; color: #111; font-size: 11pt; }
h1 { font-size: 20pt; margin: 0 0 2mm; } .meta { color: #555; font-size: 10pt; margin-bottom: 8mm; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
th { text-align: left; font-size: 11pt; padding: 0 2mm 3mm; border-bottom: 1.5pt solid #111; }
td { padding: 2.6mm 2mm; } tr:nth-child(even) td { background: #f2f2f2; }
td:not(:first-child), th:not(:first-child) { white-space: nowrap; }
.muted { color: #999; }
</style></head><body>
<h1>LTC</h1><div class="meta">${esc(title)}${date ? ' · ' + esc(date) : ''} · ${fps} fps</div>
<table><thead><tr><th>Song</th><th>Start</th><th>End</th><th>LTC duration</th><th>Klipa duration</th></tr></thead>
<tbody>
${tr}
</tbody></table></body></html>`;
}

const hasAny = (data) => Object.values(data.cues || {}).some((c) => cueLtc(c));

module.exports = { tcToFrames, framesToTc, secToTc, parseText, match, table, html, hasAny, cueLtc };
