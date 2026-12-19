<?php
// POST /api/tokens on Hostinger: the daily limit on project windows (7 Dec 2026).
//
// Every visitor gets 500 tokens a day = 5 project windows (100 each). Opening a project they
// already opened (today for free ones, ever for paid ones) costs nothing. After that, a window
// costs 100 of their granted tokens, if they have any. Granted tokens come from a one-time link
// Nico sends on WhatsApp (obelum.ae/?t=CODE), never expire, and are made on grant.html.
//
// Requests (JSON, from our own pages only):
//   {"a":"status","dev":"<32 hex>"}               -> {"free":n,"tokens":n}
//   {"a":"open","dev":"...","pid":123}            -> {"ok":true|false,"free":n,"tokens":n}
//   {"a":"redeem","dev":"...","code":"..."}        -> {"ok":true,"added":1000,"tokens":n}
//   {"a":"mint","key":"<admin key>","tokens":1000} -> {"code":"...","link":"https://obelum.ae/?t=..."}
//
// The admin key lives OUTSIDE public_html, in obelum-secrets.php next to public_html:
//   define('OBELUM_TOKENS_ADMIN_KEY', 'a long random phrase');
// Without it, minting is off; the daily limit still works.

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$ALLOWED_ORIGINS = ['https://obelum-website.github.io', 'https://obelum.ae', 'https://www.obelum.ae', 'https://obelumproperties.com', 'https://www.obelumproperties.com'];
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if (in_array($origin, $ALLOWED_ORIGINS, true)) {
  header('Access-Control-Allow-Origin: ' . $origin);
  header('Vary: Origin');
  header('Access-Control-Allow-Methods: POST, OPTIONS');
  header('Access-Control-Allow-Headers: Content-Type');
  header('Access-Control-Max-Age: 86400');
}
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }
function out($d, $c = 200) { http_response_code($c); echo json_encode($d); exit; }
if ($_SERVER['REQUEST_METHOD'] !== 'POST') out(['error' => 'Use POST.'], 405);
if (!in_array($origin, $ALLOWED_ORIGINS, true)) out(['error' => 'Not allowed.'], 403);
if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 2000) out(['error' => 'Too large.'], 413);

const FREE_PER_DAY = 5;      // project windows a day, per device (= 500 tokens)
const FREE_PER_IP  = 15;     // per network a day: stops resets by clearing the browser or incognito,
                             // while a shared office or home wifi still gets room for a few people
const COST = 100;            // tokens per project window after the free ones
const MAX_GRANT = 20000;

$secrets = dirname(__DIR__, 2) . '/obelum-secrets.php';
if (is_file($secrets)) require_once $secrets;

// Storage: outside the public website.
$dir = dirname(__DIR__, 2) . '/obelum-tokens';
foreach (['', '/day', '/bal', '/codes'] as $sub) if (!is_dir($dir . $sub)) @mkdir($dir . $sub, 0700, true);
if (!is_dir($dir . '/bal')) out(['error' => 'Storage unavailable.'], 503);

$b = json_decode(file_get_contents('php://input'), true) ?: [];
$a = (string)($b['a'] ?? '');
$ip = $_SERVER['REMOTE_ADDR'] ?? 'x';
$today = gmdate('Y-m-d', time() + 4 * 3600);   // Dubai day

// Old daily files are cleared now and then.
if (mt_rand(1, 200) === 1) foreach ((array)glob("$dir/day/*") as $f) if (filemtime($f) < time() - 3 * 86400) @unlink($f);

function rd($f, $def) { $s = @file_get_contents($f); $j = $s ? json_decode($s, true) : null; return is_array($j) ? $j : $def; }
function wr($f, $d) { @file_put_contents($f, json_encode($d), LOCK_EX); }

if ($a === 'mint') {
  $key = defined('OBELUM_TOKENS_ADMIN_KEY') ? OBELUM_TOKENS_ADMIN_KEY : getenv('OBELUM_TOKENS_ADMIN_KEY');
  // Wrong keys are slowed down and counted, so the key can't be guessed.
  $fails = $dir . '/mintfail-' . md5($ip . '|' . $today) . '.txt';
  if ((int)@file_get_contents($fails) >= 10) out(['error' => 'Blocked for today.'], 403);
  if (!$key || !hash_equals((string)$key, (string)($b['key'] ?? ''))) {
    @file_put_contents($fails, (int)@file_get_contents($fails) + 1); usleep(800000);
    out(['error' => $key ? 'Wrong key.' : 'Granting is not set up yet.'], $key ? 403 : 503);
  }
  $n = max(COST, min(MAX_GRANT, (int)($b['tokens'] ?? 1000)));
  $code = strtoupper(bin2hex(random_bytes(6)));
  wr("$dir/codes/$code.json", ['tokens' => $n, 'made' => time(), 'note' => mb_substr((string)($b['note'] ?? ''), 0, 80), 'used' => null]);
  out(['code' => $code, 'tokens' => $n, 'link' => 'https://obelum.ae/?t=' . $code]);
}

$dev = strtolower((string)($b['dev'] ?? ''));
if (!preg_match('/^[a-f0-9]{32}$/', $dev)) out(['error' => 'Bad device.'], 400);

// One device at a time, so two quick clicks can't both spend the same tokens.
$lock = fopen("$dir/bal/" . md5($dev) . '.lock', 'c'); if ($lock) flock($lock, LOCK_EX);
$fDay = "$dir/day/$today-d-" . md5($dev) . '.json';
$fIp  = "$dir/day/$today-i-" . md5($ip) . '.txt';
$fBal = "$dir/bal/" . md5($dev) . '.json';
$day = rd($fDay, ['opened' => []]);
$bal = rd($fBal, ['tokens' => 0, 'paid' => []]);
$ipN = (int)@file_get_contents($fIp);
$freeLeft = max(0, min(FREE_PER_DAY - count($day['opened']), FREE_PER_IP - $ipN));
$state = function () use (&$freeLeft, &$bal) { return ['free' => $freeLeft, 'tokens' => (int)$bal['tokens']]; };

if ($a === 'status') out($state());

if ($a === 'redeem') {
  $code = strtoupper(preg_replace('/[^A-Fa-f0-9]/', '', (string)($b['code'] ?? '')));
  $fc = "$dir/codes/$code.json";
  if (strlen($code) !== 12 || !is_file($fc)) { usleep(500000); out(['ok' => false, 'error' => 'This link is not valid.'] + $state()); }
  $c = rd($fc, null);
  if (!$c || $c['used']) out(['ok' => false, 'error' => 'This link was already used.'] + $state());
  $c['used'] = ['dev' => md5($dev), 'at' => time()]; wr($fc, $c);
  $bal['tokens'] = (int)$bal['tokens'] + (int)$c['tokens']; wr($fBal, $bal);
  out(['ok' => true, 'added' => (int)$c['tokens']] + $state());
}

if ($a === 'open') {
  $pid = (int)($b['pid'] ?? 0); if ($pid <= 0) out(['error' => 'Bad project.'], 400);
  if (in_array($pid, $day['opened'], true) || in_array($pid, $bal['paid'], true)) out(['ok' => true] + $state());
  if ($freeLeft > 0) {
    $day['opened'][] = $pid; wr($fDay, $day); @file_put_contents($fIp, $ipN + 1, LOCK_EX); $freeLeft--;
    out(['ok' => true] + $state());
  }
  if ((int)$bal['tokens'] >= COST) {
    $bal['tokens'] -= COST; $bal['paid'][] = $pid; wr($fBal, $bal);
    out(['ok' => true] + $state());
  }
  out(['ok' => false, 'limit' => true] + $state());
}

out(['error' => 'Unknown request.'], 400);
