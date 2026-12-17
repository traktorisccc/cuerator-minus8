<?php
// Cuerator — klienta komentāru API (0.7, 0.8, 0.9.2). Viens projekts = viena mape; komentāri _c/klients.jsonl (tikai pievieno).
// GET  api.php            → visi klienta notikumi (JSON masīvs) — lasa klienta skats un Cuerator (automātiski)
// POST api.php  {event}   → pievieno vienu notikumu, autors vienmēr "klients":
//                            comment / reply / state (tikai "hidden" — dzēst savu komentāru) / approval (numurs:
//                            approved | changes, ar redzētajām versijām)
// 0.9.2: katram notikumam savs id (arī state — klienta dotais "s_…" vai, ja nav, servera izveidots). Vecie notikumi bez id
// paliek kā ir (lasītāji tos saprot).
// Mape _c/ ir slēgta no pārlūka (.htaccess). Ja projektam ir parole, visu mapi sargā Basic Auth (arī šo failu).

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');

$dir = __DIR__ . '/_c';
$file = $dir . '/klients.jsonl';
const MAX_TEXT = 4000;
const MAX_FILE = 5 * 1024 * 1024; // 5 MB — vairāk komentāru vienam projektam nebūs

function fail($code, $msg) { http_response_code($code); echo json_encode(['error' => $msg]); exit; }

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
  $out = [];
  if (is_file($file)) {
    foreach (file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
      $e = json_decode($line, true);
      if (is_array($e)) $out[] = $e;
    }
  }
  echo json_encode($out, JSON_UNESCAPED_UNICODE);
  exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail(405, 'Tikai GET vai POST');

$in = json_decode(file_get_contents('php://input', false, null, 0, 20000), true);
if (!is_array($in)) fail(400, 'Nederīgs pieprasījums');

$type = $in['type'] ?? '';
$str = function ($k, $max = 200) use ($in) { return isset($in[$k]) ? mb_substr(trim((string)$in[$k]), 0, $max) : ''; };
$id = 'k_' . base_convert((string)floor(microtime(true) * 1000), 10, 36) . bin2hex(random_bytes(3));
$e = ['type' => $type, 'author' => 'klients', 'at' => gmdate('Y-m-d\TH:i:s.000\Z')];

if ($type === 'comment') {
  $text = $str('text', MAX_TEXT);
  $cue = $str('cue', 80);
  if ($text === '' || $cue === '') fail(400, 'Trūkst teksta vai numura');
  $e += ['id' => $id, 'cue' => $cue, 'role' => $str('role', 20), 'file' => $str('file', 300), 'version' => (int)($in['version'] ?? 1),
         'fps' => (float)($in['fps'] ?? 25), 'tcIn' => max(0, (int)($in['tcIn'] ?? 0)), 'text' => $text, 'visibility' => 'client'];
  if (isset($in['tcOut'])) $e['tcOut'] = max(0, (int)$in['tcOut']);
} elseif ($type === 'reply') {
  $text = $str('text', MAX_TEXT);
  $to = $str('replyTo', 80);
  if ($text === '' || $to === '') fail(400, 'Trūkst teksta');
  $e += ['id' => $id, 'replyTo' => $to, 'text' => $text];
} elseif ($type === 'state') {
  // 0.8: klients var tikai dzēst savu komentāru (✓ izdarīts atzīmē -8)
  $st = $str('state', 20);
  $cid = $str('comment', 80);
  if ($st !== 'hidden') fail(400, 'Klients var tikai dzēst savu komentāru');
  $own = false;
  if (is_file($file)) {
    foreach (file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
      $x = json_decode($line, true);
      if (is_array($x) && ($x['type'] ?? '') === 'comment' && ($x['id'] ?? '') === $cid) { $own = true; break; }
    }
  }
  if (!$own) fail(403, 'Var dzēst tikai savus komentārus');
  $sid = $str('id', 40);
  if (!preg_match('/^s_[a-z0-9]{4,36}$/', $sid)) $sid = 's_' . substr($id, 2);
  $e += ['id' => $sid, 'comment' => $cid, 'state' => $st];
} elseif ($type === 'approval') {
  $st = $str('state', 20);
  $cue = $str('cue', 80);
  if (!in_array($st, ['approved', 'changes'], true) || $cue === '') fail(400, 'Nederīgs apstiprinājums');
  $v = [];
  if (isset($in['versions']) && is_array($in['versions'])) {
    foreach (['build', 'stage'] as $r) if (isset($in['versions'][$r])) $v[$r] = (int)$in['versions'][$r];
  }
  $e += ['id' => 'a_' . substr($id, 2), 'cue' => $cue, 'state' => $st, 'versions' => (object)$v, 'note' => $str('note', 500)];
} else {
  fail(400, 'Nezināms notikums');
}

if (!is_dir($dir) && !mkdir($dir, 0755, true)) fail(500, 'Nevar izveidot komentāru mapi');
if (is_file($file) && filesize($file) > MAX_FILE) fail(507, 'Komentāru fails pārāk liels');
$fh = fopen($file, 'ab');
if (!$fh || !flock($fh, LOCK_EX)) fail(500, 'Nevar saglabāt');
fwrite($fh, json_encode($e, JSON_UNESCAPED_UNICODE) . "\n");
fflush($fh); flock($fh, LOCK_UN); fclose($fh);
echo json_encode($e, JSON_UNESCAPED_UNICODE);
