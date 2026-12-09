<?php
// GET /api/dld-latest on Hostinger: the 50 latest DLD sales for the DLD transactions lists (7 Dec 2026).
//
// Answers at once from our stored copy. When that copy is more than an hour old, the first visitor
// after that (any page) also starts a refresh, which runs AFTER the answer has gone, so no visitor
// waits. A refresh asks DLD's open data, through the Apify actor data_daemon/dubai-property-transactions,
// for sales registered since the last refresh only ("only new" mode), so each sale is paid for once
// (US$0.002 a sale on Apify's free plan; about 300-400 sales a working day). New sales are merged in
// front of the stored ones and the list is cut back to 50.
//
// The Apify token lives OUTSIDE public_html, in obelum-secrets.php next to public_html:
//   define('OBELUM_APIFY_TOKEN', 'apify_api_...');
// Without it nothing is fetched and the stored copy is served as it is.

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-cache');
$ALLOWED_ORIGINS = ['https://obelum-website.github.io', 'https://obelum.ae', 'https://www.obelum.ae'];
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if (in_array($origin, $ALLOWED_ORIGINS, true)) { header('Access-Control-Allow-Origin: ' . $origin); header('Vary: Origin'); }
if ($_SERVER['REQUEST_METHOD'] !== 'GET') { http_response_code(405); echo '{"error":"Use GET."}'; exit; }

const MAX_AGE = 3600;          // refresh at most once an hour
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
    'last_result' => json_decode((string)@file_get_contents("$dir/dld-latest.status"), true)]);
  exit;
}
$body = @file_get_contents($cache);
if (!$body || !json_decode($body)) $body = (string)@file_get_contents($seed);
$age = is_file($cache) ? time() - filemtime($cache) : PHP_INT_MAX;
echo $body;

// ---- the answer is out; refresh behind it if due -----------------------------------------
$token = defined('OBELUM_APIFY_TOKEN') ? OBELUM_APIFY_TOKEN : getenv('OBELUM_APIFY_TOKEN');
if (!$token || $age < MAX_AGE) exit;
$tried = "$dir/dld-latest.tried";
if (is_file($tried) && time() - filemtime($tried) < RETRY_AFTER) exit;
$lock = fopen("$dir/dld-latest.lock", 'c');
if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) exit;   // another visitor is already refreshing
@touch($tried);
if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
elseif (function_exists('litespeed_finish_request')) litespeed_finish_request();
ignore_user_abort(true);
set_time_limit(150);

// Refreshes only when someone visits (no timer). If nobody came for days, look back far enough to
// cover the gap: cache age in days + 1, between 2 and 14 (9 Dec 2026).
$days = $age === PHP_INT_MAX ? 14 : max(2, min(14, (int)ceil($age / 86400) + 1));
$input = [
  'daysBack' => $days, 'transactionGroup' => 'sales', 'sort' => 'TRANSACTION_NUMBER_DESC',
  'maxItems' => 300, 'onlyNew' => true, 'stateName' => 'obelum-website',
];
$url = 'https://api.apify.com/v2/acts/data_daemon~dubai-property-transactions/run-sync-get-dataset-items'
     . '?timeout=120&maxTotalChargeUsd=1&clean=true&token=' . rawurlencode($token);
$ch = curl_init($url);
curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 140,
  CURLOPT_HTTPHEADER => ['Content-Type: application/json'], CURLOPT_POSTFIELDS => json_encode($input)]);
$res = curl_exec($ch); $code = curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
$items = ($code >= 200 && $code < 300) ? json_decode((string)$res, true) : null;
$note = function ($ok, $extra = []) use ($dir, $code) { @file_put_contents("$dir/dld-latest.status", json_encode(['at' => gmdate('c'), 'ok' => $ok, 'http' => $code] + $extra)); };
if (!is_array($items)) {   // keep the stored copy; try again after RETRY_AFTER
  $e = json_decode((string)$res, true);
  $note(false, ['error' => substr((string)($e['error']['type'] ?? '') . ' ' . ($e['error']['message'] ?? ($res === false ? 'no answer from Apify' : '')), 0, 200)]);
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
$note(true, ['new' => count($new)]);
