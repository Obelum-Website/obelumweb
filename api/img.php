<?php
// GET /img/<path>  or  /img/_<w>x<h>[f][p]/<path>  (rewritten here by .htaccess)
// The size is part of the path (the CDN in front drops ?query strings on images): _420x560 = 420 wide,
// 560 high, cropped to fill; _1200x0 = 1200 wide; a trailing f stretches instead of cropping, p asks for PNG.
// Project photos and developer logos, served from our own domain. Where each picture really comes
// from is set on the server only (obelum-img-source.php, outside public_html, not in the repo), so
// no outside address ever reaches the browser. Copies are kept in obelum-cache/img; browsers keep
// them for a year.

$cfg = @include dirname(__DIR__, 2) . '/obelum-img-source.php';
if (!is_array($cfg) || empty($cfg['sources'])) { http_response_code(503); exit; }

$uri  = strtok($_SERVER['REQUEST_URI'] ?? '', '?');
$path = preg_replace('~^/img/~', '', $uri, 1, $n);
$size = null;
if (preg_match('~^_(\d{1,4})x(\d{1,4})(f?)(p?)/(.+)$~', $path, $m)) { $size = $m; $path = $m[5]; }
if (!$n || strpos($path, '..') !== false || !preg_match('~^[A-Za-z0-9_\-]+(/[A-Za-z0-9_\-.%=]+)+$~', $path)
    || !preg_match('~\.(jpe?g|png|webp|gif|jfif|svg)$~i', $path)) { http_response_code(404); exit; }

// Longest matching prefix wins ('' is the default source).
$src = null;
foreach ($cfg['sources'] as $prefix => $base) {
  if ($prefix === '' || strpos($path, $prefix) === 0) {
    if ($src === null || strlen($prefix) > strlen($src[0])) $src = [$prefix, $base];
  }
}
if ($src === null) { http_response_code(404); exit; }
$origin = rtrim($src[1], '/') . '/' . substr($path, strlen($src[0]));

$w   = max(0, min(2400, (int)($size[1] ?? 0)));
$h   = max(0, min(2400, (int)($size[2] ?? 0)));
$fit = !empty($size[3]) ? 'fill' : 'cover';
$fmt = !empty($size[4]) ? 'png' : 'webp';
$svg = (bool)preg_match('~\.svg$~i', $path);
$resize = ($w || $h) && !$svg;

$dir = dirname(__DIR__, 2) . '/obelum-cache/img';
if (!is_dir($dir)) @mkdir($dir, 0700, true);
$key  = sha1($origin . '|' . ($resize ? "$w|$h|$fit|$fmt" : 'orig'));
$file = $dir . '/' . substr($key, 0, 2) . '/' . $key;
$meta = $file . '.type';

$send = function ($file, $type) {
  header('Content-Type: ' . $type);
  header('Cache-Control: public, max-age=31536000, immutable');
  header('X-Content-Type-Options: nosniff');
  if ($type === 'image/svg+xml') header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'");
  $etag = '"' . basename($file) . '"';
  header('ETag: ' . $etag);
  if (($_SERVER['HTTP_IF_NONE_MATCH'] ?? '') === $etag) { http_response_code(304); exit; }
  header('Content-Length: ' . filesize($file));
  readfile($file);
  exit;
};

if (is_file($file) && is_file($meta)) $send($file, trim(file_get_contents($meta)));

$get = function ($url) {
  $c = curl_init($url);
  curl_setopt_array($c, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_MAXREDIRS => 3,
    CURLOPT_CONNECTTIMEOUT => 6, CURLOPT_TIMEOUT => 25, CURLOPT_USERAGENT => 'Mozilla/5.0 (compatible; ObelumImages/1.0)']);
  $body = curl_exec($c);
  $code = curl_getinfo($c, CURLINFO_HTTP_CODE);
  $type = (string)curl_getinfo($c, CURLINFO_CONTENT_TYPE);
  curl_close($c);
  return ($code === 200 && $body !== false && strlen($body) > 0) ? [$body, $type] : null;
};

$res = null;
if ($resize && !empty($cfg['resizer'])) {
  $q = 'url=' . rawurlencode(preg_replace('~^https?://~', '', $origin)) . ($w ? "&w=$w" : '') . ($h ? "&h=$h&fit=$fit" : '')
     . '&output=' . $fmt . ($fmt === 'webp' ? '&q=74' : '') . '&we';
  $res = $get(rtrim($cfg['resizer'], '?&') . '?' . $q);
}
if (!$res) $res = $get($origin);
if (!$res) { http_response_code(404); header('Cache-Control: no-store'); exit; }

[$body, $type] = $res;
$type = strtolower(trim(explode(';', $type)[0]));
if (strpos($type, 'image/') !== 0) {
  $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
  $type = ['png' => 'image/png', 'webp' => 'image/webp', 'gif' => 'image/gif', 'svg' => 'image/svg+xml'][$ext] ?? 'image/jpeg';
}
@mkdir(dirname($file), 0700, true);
$tmp = $file . '.' . getmypid() . '.tmp';
if (@file_put_contents($tmp, $body) !== false && @rename($tmp, $file)) {
  @file_put_contents($meta, $type);
  $send($file, $type);
}
@unlink($tmp);
header('Content-Type: ' . $type);
header('Cache-Control: public, max-age=86400');
echo $body;
