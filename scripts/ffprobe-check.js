#!/usr/bin/env node
'use strict';
// K5 (0.9.4): salīdzina divu ffprobe nolasījumu uz failiem — vecais (ffprobe-static) pret jauno (@ffprobe-installer).
// Lietošana: node scripts/ffprobe-check.js <mape|fails> [--old <ffprobe>] [--new <ffprobe>]
// Bez --new lieto rīka pašreizējo ffprobe (core/media.js findBinaries). Bez --old tikai izdrukā jaunā nolasījumu.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const media = require('../core/media');
const names = require('../core/names');

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const target = args.find((a, i) => !a.startsWith('--') && (i === 0 || !args[i - 1].startsWith('--')));
if (!target) { console.error('node scripts/ffprobe-check.js <mape|fails> [--old <ffprobe>] [--new <ffprobe>]'); process.exit(2); }
const NEW = opt('--new') || media.findBinaries().ffprobe;
const OLD = opt('--old');

function walk(p, out = []) {
  const st = fs.statSync(p);
  if (st.isFile()) { out.push(p); return out; }
  for (const n of fs.readdirSync(p)) { if (n.startsWith('.')) continue; walk(path.join(p, n), out); }
  return out;
}
const ver = (b) => { try { return execFileSync(b, ['-version'], { encoding: 'utf8' }).split('\n')[0]; } catch (e) { return '? ' + e.message; } };
const arch = (b) => { try { return execFileSync('file', ['-b', b], { encoding: 'utf8' }).trim().slice(0, 70); } catch { return '?'; } };
const FIELDS = ['codec', 'codecTag', 'width', 'height', 'fps', 'pixFmt', 'profile', 'hasAudio', 'sampleRate', 'channels'];
const same = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 0.01 : a === b);

(async () => {
  console.log('JAUNAIS:', NEW, '\n   ', ver(NEW), '\n   ', arch(NEW));
  if (OLD) console.log('VECAIS: ', OLD, '\n   ', ver(OLD), '\n   ', arch(OLD));
  const files = walk(path.resolve(target)).filter((f) => ['video', 'audio'].includes(names.fileKind(f)));
  let diffs = 0, fails = 0;
  for (const f of files) {
    let n = null, o = null, err = '';
    try { n = await media.probe(f, NEW); } catch (e) { err = 'JAUNAIS KĻŪDA: ' + e.message.split('\n')[0]; }
    if (OLD) { try { o = await media.probe(f, OLD); } catch (e) { err += ' VECAIS KĻŪDA: ' + e.message.split('\n')[0]; } }
    const rel = path.relative(path.resolve(target), f) || path.basename(f);
    if (!n) { fails++; console.log(`✗ ${rel}  ${err}`); continue; }
    const line = `${n.codec || '-'}${n.codecTag ? '/' + n.codecTag : ''} ${n.width || '-'}×${n.height || '-'} ${n.fps || '-'}fps ${n.duration ? n.duration.toFixed(2) : '-'}s ${n.hasAudio ? 'audio' : ''}`;
    if (!OLD) { console.log(`• ${rel}  ${line}`); continue; }
    if (!o) { diffs++; console.log(`✗ ${rel}  jaunais: ${line}  ${err}`); continue; }
    const d = FIELDS.filter((k) => !same(n[k], o[k])).map((k) => `${k}: ${o[k]} → ${n[k]}`);
    if (n.duration && o.duration && Math.abs(n.duration - o.duration) > 0.04) d.push(`duration: ${o.duration} → ${n.duration}`);
    if (d.length) { diffs++; console.log(`≠ ${rel}  ${line}\n     ${d.join('; ')}`); } else console.log(`= ${rel}  ${line}`);
  }
  console.log(`\nFaili: ${files.length} · atšķirības: ${diffs} · nenolasīti ar jauno: ${fails}`);
  process.exit(diffs || fails ? 1 : 0);
})();
