'use strict';
// Komentāri ar taimkodu: PROJEKTI/Cuerator/komentari/<autors>.jsonl — katra rinda viens notikums,
// tikai pievieno (nekad nelabo un nedzēš). Komentāra stāvoklis = visu rindu salikums.
// Notikumi: comment, reply, state, edit, approval (0.8).
//
// 0.8 (kā Frame.io): komentāram viens stāvoklis — atvērts (open) vai izdarīts ✓ (done); dzēsts = hidden.
// Vecie stāvokļi verified / wontfix rādās kā ✓ (done). Klients apstiprina visu numuru: approval { cue, state:
// approved | changes, versions: { build, stage } }.

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const P = require('./project');

const STATES = ['open', 'done', 'verified', 'wontfix', 'hidden'];
/** Vecie stāvokļi → 0.8 modelis. */
const SHOWN = { open: 'open', done: 'done', verified: 'done', wontfix: 'done', hidden: 'hidden' };
const APPROVALS = ['approved', 'changes'];

function dir(root) {
  return path.join(P.toolDir(root), 'komentari');
}

function newId(prefix = 'k') {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Visi notikumi no visiem autoru failiem (laika secībā). */
async function events(root) {
  let files = [];
  try { files = (await fsp.readdir(dir(root))).filter((f) => f.endsWith('.jsonl')); } catch { return []; }
  const events = [];
  for (const f of files) {
    let text = '';
    try { text = await fsp.readFile(path.join(dir(root), f), 'utf8'); } catch { continue; }
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try { events.push(JSON.parse(line)); } catch { /* bojāta rinda — izlaiž, pārējās paliek */ }
    }
  }
  events.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return events;
}

/** Notikumi → komentāri (ar atbildēm, pašreizējo stāvokli un kas / kad atzīmēja ✓). */
function fold(events) {
  const byId = new Map();
  for (const e of events) {
    if (e.type === 'comment' && e.id && !byId.has(e.id)) {
      byId.set(e.id, { ...e, state: 'open', doneBy: null, doneAt: null, replies: [], history: [] });
    }
  }
  for (const e of events) {
    if (e.type === 'reply') {
      const c = byId.get(e.replyTo);
      if (c) c.replies.push({ id: e.id, text: e.text, author: e.author, at: e.at });
    } else if (e.type === 'state') {
      const c = byId.get(e.comment);
      if (c && STATES.includes(e.state)) {
        c.state = SHOWN[e.state];
        if (c.state === 'done') { c.doneBy = e.author; c.doneAt = e.at; } else if (c.state === 'open') { c.doneBy = null; c.doneAt = null; }
        c.history.push({ state: c.state, note: e.note || '', author: e.author, at: e.at });
      }
    } else if (e.type === 'edit') {
      const c = byId.get(e.comment);
      if (c && typeof e.text === 'string') c.text = e.text;
    }
  }
  return [...byId.values()];
}

/** Klienta apstiprinājumi: numurs → pēdējais { id, state, versions, at, author }. */
function approvals(events) {
  const out = {};
  for (const e of events) {
    if (e.type !== 'approval' || !e.cue || !APPROVALS.includes(e.state)) continue;
    out[e.cue] = { id: e.id || null, state: e.state, versions: e.versions || {}, at: e.at, author: e.author };
  }
  return out;
}

/** Nolasa visus autoru failus → komentāri (ar atbildēm un pašreizējo stāvokli). */
async function load(root) {
  return fold(await events(root));
}

/** Komentāri + klienta apstiprinājumi + klienta notikumu id ("jauns" atzīmēm). */
async function loadAll(root) {
  const ev = await events(root);
  return { comments: fold(ev), approvals: approvals(ev) };
}

/** Pievieno vienu notikumu autora failam (rindas beigās). */
async function append(root, author, event) {
  const safe = String(author || 'autors').replace(/[^A-Za-z0-9_-]+/g, '_') || 'autors';
  await fsp.mkdir(dir(root), { recursive: true });
  const e = { ...event, author: event.author || safe, at: new Date().toISOString() };
  // 0.9.2: arī stāvokļa notikumiem savs id ("s_…"); vecie notikumi bez id paliek un tiek nolasīti kā līdz šim
  if (e.type === 'comment' || e.type === 'reply' || e.type === 'approval' || e.type === 'state') e.id = e.id || newId(e.type === 'approval' ? 'a' : e.type === 'state' ? 's' : 'k');
  if (e.type === 'state' && !STATES.includes(e.state)) throw new Error(`Nezināms stāvoklis: ${e.state}`);
  if (e.type === 'approval' && !APPROVALS.includes(e.state)) throw new Error(`Nezināms apstiprinājums: ${e.state}`);
  await fsp.appendFile(path.join(dir(root), `${safe}.jsonl`), JSON.stringify(e) + '\n', 'utf8');
  return e;
}

module.exports = { load, loadAll, events, fold, approvals, append, STATES, SHOWN, APPROVALS, dir };
