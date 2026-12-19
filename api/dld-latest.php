<?php
// GET /api/dld-latest on Hostinger: the 50 latest DLD sales for the DLD transactions lists (7 Dec 2026).
//
// Answers at once from our stored copy. When that copy is more than 8 hours old, the first visitor
// after that (Home, Projects, Market Data or Sell) also starts a refresh, which runs AFTER the answer has gone, so no visitor
// waits. A refresh asks DLD's open data, through the Apify actor data_daemon/dubai-property-transactions,
// for sales registered since the last refresh only ("only new" mode), so each sale is paid for once
// (US$0.002 a sale on Apify's free plan; about 300-400 sales a working day). New sales are merged in
// front of the stored ones and the list is cut back to 50.
//
// The Apify token lives OUTSIDE public_html, in obelum-secrets.php next to public_html:
//   define('OBELUM_APIFY_TOKEN', 'apify_api_...');
// Without it nothing is fetched and the stored copy is served as it is.

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, max-age=0, private');   // never kept by the CDN or a browser (17 Dec 2026)
header('CDN-Cache-Control: no-store');
header('Vary: Origin');
$ALLOWED_ORIGINS = ['https://obelum-website.github.io', 'https://obelum.ae', 'https://www.obelum.ae', 'https://obelumproperties.com', 'https://www.obelumproperties.com'];
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if (in_array($origin, $ALLOWED_ORIGINS, true)) { header('Access-Control-Allow-Origin: ' . $origin); }
if ($_SERVER['REQUEST_METHOD'] !== 'GET') { http_response_code(405); echo '{"error":"Use GET."}'; exit; }

const MAX_AGE = 28800;         // refresh at most every 8 hours, and only when someone visits (Nico, 9 Dec 2026)
const RETRY_AFTER = 900;       // after a failed refresh, wait 15 minutes before trying again
const KEEP = 50;

$secrets = dirname(__DIR__, 2) . '/obelum-secrets.php';
if (is_file($secrets)) require_once $secrets;
$dir = dirname(__DIR__, 2) . '/obelum-cache';
if (!is_dir($dir)) @mkdir($dir, 0700, true);
$cache = "$dir/dld-latest.json";
$seed = dirname(__DIR__) . '/data/dld-latest.json';   // the copy shipped with the website

// GET /api/dld-latest?status=1: is the refresh set up, and how did the last try go (9 Dec 2026).
// Says only whether a token is present, never the token itself.
if (isset($_GET['status'])) {
  $tok = defined('OBELUM_APIFY_TOKEN') ? OBELUM_APIFY_TOKEN : getenv('OBELUM_APIFY_TOKEN');
  $mins = fn($f) => is_file($f) ? (int)round((time() - filemtime($f)) / 60) : null;
  echo json_encode(['secrets_file' => is_file($secrets), 'token_set' => (bool)$tok,
    'token_looks_right' => (bool)$tok && strpos((string)$tok, 'apify_api_') === 0 && strlen((string)$tok) > 30,
    'cache_age_min' => $mins($cache), 'last_try_min_ago' => $mins("$dir/dld-latest.tried"),
    'last_result' => json_decode((string)@file_get_contents("$dir/dld-latest.status"), true),
    'state' => json_decode((string)@file_get_contents("$dir/dld-latest.state"), true)]);
  exit;
}
$body = @file_get_contents($cache);
if (!$body || !json_decode($body)) $body = (string)@file_get_contents($seed);
$age = is_file($cache) ? time() - filemtime($cache) : PHP_INT_MAX;
echo $body;

// ---- the answer is out; refresh behind it if due -----------------------------------------
// 9 Dec 2026: the server stops a PHP script after ~30 s once the answer has gone, which cut off the
// old "run and wait" call (an Apify run takes 20-40 s). Now every visit makes only quick calls:
//   1. if the stored copy is over an hour old, look at the latest Apify run of the actor;
//   2. still running -> leave it; finished and not merged yet -> fetch its sales and merge them;
//   3. otherwise start a new run (returns at once); a later visit picks its sales up.
// So nothing runs on a timer: with no visitors, no Apify runs.
$token = defined('OBELUM_APIFY_TOKEN') ? OBELUM_APIFY_TOKEN : getenv('OBELUM_APIFY_TOKEN');
if (!$token || $age < MAX_AGE) exit;
$lock = fopen("$dir/dld-latest.lock", 'c');
if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) exit;   // another visitor is already on it
if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
elseif (function_exists('litespeed_finish_request')) litespeed_finish_request();
ignore_user_abort(true);
@set_time_limit(60);

const ACTOR = 'data_daemon~dubai-property-transactions';
$api = function ($method, $path, $body = null) use ($token) {
  $ch = curl_init('https://api.apify.com/v2/' . $path . (strpos($path, '?') === false ? '?' : '&') . 'token=' . rawurlencode($token));
  curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 20, CURLOPT_CONNECTTIMEOUT => 8]);
  if ($method === 'POST') curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_HTTPHEADER => ['Content-Type: application/json'], CURLOPT_POSTFIELDS => json_encode($body)]);
  $res = curl_exec($ch); $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
  return [$code, json_decode((string)$res, true), $res];
};
$stateFile = "$dir/dld-latest.state";
$state = json_decode((string)@file_get_contents($stateFile), true) ?: [];
$saveState = function () use (&$state, $stateFile) { @file_put_contents($stateFile, json_encode($state)); };
$code = 0;
$note = function ($ok, $extra = []) use ($dir, &$code) { @file_put_contents("$dir/dld-latest.status", json_encode(['at' => gmdate('c'), 'ok' => $ok, 'http' => $code] + $extra)); };
$err = fn($j, $raw) => substr((string)($j['error']['type'] ?? '') . ' ' . ($j['error']['message'] ?? ($raw === false ? 'no answer from Apify' : '')), 0, 200);

[$code, $j, $raw] = $api('GET', 'acts/' . ACTOR . '/runs/last');
$run = $code === 200 ? ($j['data'] ?? null) : null;
if ($code !== 200 && $code !== 404) { $note(false, ['step' => 'check last run', 'error' => $err($j, $raw)]); exit; }
$st = $run['status'] ?? '';
if (in_array($st, ['READY', 'RUNNING'], true) && time() - strtotime($run['startedAt'] ?? 'now') < 900) exit;   // a run is on its way

$items = null;
if ($st === 'SUCCEEDED' && ($state['merged'] ?? '') !== $run['id']) {
  [$code, $items, $raw] = $api('GET', 'datasets/' . $run['defaultDatasetId'] . '/items?clean=true&format=json&limit=300');
  if ($code !== 200 || !is_array($items)) { $note(false, ['step' => 'read sales', 'error' => $err(is_array($items) ? $items : null, $raw)]); exit; }
  $state['merged'] = $run['id']; $state['merged_at'] = gmdate('c'); $saveState();
} else {
  // Nothing new waiting: start a run. Refreshes only when someone visits (no timer). If nobody came for
  // days, look back far enough to cover the gap: cache age in days + 1, between 2 and 14.
  $tried = "$dir/dld-latest.tried";
  if (is_file($tried) && time() - filemtime($tried) < RETRY_AFTER) exit;
  @touch($tried);
  $days = $age === PHP_INT_MAX ? 14 : max(2, min(14, (int)ceil($age / 86400) + 1));
  $input = ['daysBack' => $days, 'transactionGroup' => 'sales', 'sort' => 'TRANSACTION_NUMBER_DESC',
            'maxItems' => 100, 'onlyNew' => true, 'stateName' => 'obelum-website'];
  [$code, $j, $raw] = $api('POST', 'acts/' . ACTOR . '/runs?maxTotalChargeUsd=0.5', $input);
  if ($code >= 200 && $code < 300) { $state['started'] = $j['data']['id'] ?? ''; $state['started_at'] = gmdate('c'); $saveState(); $note(true, ['step' => 'run started']); }
  else $note(false, ['step' => 'start run', 'error' => $err($j, $raw)]);
  exit;
}

// Developer names: matched by project name against our own project list.
$norm = fn($s) => preg_replace('/[^a-z0-9]/', '', strtolower((string)$s));
$devs = [];
$pj = json_decode((string)@file_get_contents(dirname(__DIR__) . '/data/projects.json'), true);
foreach (($pj['projects'] ?? []) as $p) if (!empty($p['dv']) && !isset($devs[$norm($p['n'])])) $devs[$norm($p['n'])] = $p['dv'];
foreach (['Cayan Tower' => 'Cayan', 'Jumeirah Living Marina Gate' => 'Select Group', 'Seventh Heaven - Ashjar' => 'Al Barari'] as $k => $v) $devs[$norm($k)] = $v;   // known, not in our project list
$title = function ($s) {   // "JUMEIRAH LAKES TOWERS" -> "Jumeirah Lakes Towers"; mixed case is left alone
  $s = trim((string)$s);
  return ($s !== '' && $s === strtoupper($s)) ? ucwords(strtolower($s)) : $s;
};

$cur = json_decode($body, true) ?: [];
$rows = $cur['rows'] ?? [];
$seen = [];
foreach ($rows as $r) $seen[$r['n'] ?? ($r['d'] . '|' . $r['v'] . '|' . $r['p'])] = true;
$new = [];
foreach ($items as $it) {
  $v = (float)($it['transactionValueAed'] ?? 0); $m = (float)($it['actualAreaSqm'] ?? $it['procedureAreaSqm'] ?? 0);
  if ($v <= 0) continue;
  $n = (string)($it['transactionNumber'] ?? '');
  $d = (string)($it['transactionDateTime'] ?? $it['transactionDate'] ?? '');
  $d = substr(str_replace(' ', 'T', $d), 0, 16);
  $p = $title($it['project'] ?? '');
  $row = ['n' => $n, 'd' => $d, 'a' => $title($it['area'] ?? ''), 'p' => $p, 't' => (string)($it['propertySubType'] ?? $it['propertyType'] ?? ''),
          'b' => preg_replace('/\s*B\/R$/', ' bed', (string)($it['rooms'] ?? '')), 'm' => $m, 'v' => (int)round($v), 'o' => !empty($it['offPlan']) ? 1 : 0];
  if ($row['b'] === 'NA') $row['b'] = '';
  if ($p !== '' && isset($devs[$norm($p)])) $row['dv'] = $devs[$norm($p)];
  $key = $n !== '' ? $n : ($row['d'] . '|' . $row['v'] . '|' . $row['p']);
  if (isset($seen[$key])) continue; $seen[$key] = true; $new[] = $row;
}
$all = array_merge($new, $rows);
usort($all, fn($a, $b) => strcmp($b['d'], $a['d']));
$cur['rows'] = array_slice($all, 0, KEEP);
$cur['updated'] = gmdate('Y-m-d\TH:i:s\Z');
$cur['source'] = 'Dubai Land Department open data (sales)';
$tmp = "$cache.tmp";
if (@file_put_contents($tmp, json_encode($cur, JSON_UNESCAPED_UNICODE)) !== false) @rename($tmp, $cache);
@touch($cache);   // fresh for the next hour even when DLD had nothing new
$note(true, ['step' => 'merged', 'new' => count($new)]);
