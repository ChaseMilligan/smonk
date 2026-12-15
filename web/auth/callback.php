<?php

declare(strict_types=1);

require __DIR__ . '/../../scripts/lib.php';

wdt_session_start();

$error = (string) ($_GET['error'] ?? '');
$errorCode = (string) ($_GET['error_code'] ?? '');
if ($error !== '') {
    wdt_auth_page('Stats were not updated', '<p>' . htmlspecialchars(wdt_connect_error_message($error, $errorCode), ENT_QUOTES) . '</p>');
    exit;
}

$expected = (string) ($_SESSION['wdt_state'] ?? '');
$received = (string) ($_GET['state'] ?? '');
$redirect = (string) ($_SESSION['wdt_redirect'] ?? '');
unset($_SESSION['wdt_state'], $_SESSION['wdt_redirect']);

if ($expected === '' || $received === '' || !hash_equals($expected, $received) || $redirect === '') {
    wdt_auth_page('Stats were not updated', '<p>This sign-in did not start on this board. Use Update my stats again.</p>');
    exit;
}

$code = (string) ($_GET['code'] ?? '');
if ($code === '') {
    wdt_auth_page('Stats were not updated', '<p>Steam did not return a sign-in code. Try again.</p>');
    exit;
}

$result = wdt_exchange_connect_code($code, $redirect);
if (!$result['ok']) {
    wdt_auth_page('Stats were not updated', '<p>' . htmlspecialchars((string) $result['error'], ENT_QUOTES) . '</p>');
    exit;
}

$payload = $result['data'];
$player = $payload['player'] ?? null;
if (!is_array($player)) {
    wdt_auth_page('Stats were not updated', '<p>WARDOGS Tracker did not return a player. Try again.</p>');
    exit;
}
if (empty($player['steamId']) && !empty($payload['steamId'])) {
    $player['steamId'] = $payload['steamId'];
}

try {
    $steamId = wdt_save_signed_in_player($player);
} catch (Throwable $e) {
    wdt_auth_page('Stats were not updated', '<p>The sign-in worked, but this board could not save the new stats.</p>');
    exit;
}

$notice = !empty($payload['synced'])
    ? 'updated=1'
    : 'updated=stale';
header('Location: ../member.html?steam=' . rawurlencode($steamId) . '&' . $notice, true, 302);
exit;
