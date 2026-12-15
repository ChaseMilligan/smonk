<?php

declare(strict_types=1);

require __DIR__ . '/../../scripts/lib.php';

wdt_session_start();

$current = wdt_request_callback_uri();
$config = wdt_connect_config();
$redirect = wdt_matching_redirect_uri();

if (!wdt_connect_ready() || $redirect === null) {
    $registered = $config['redirectUris'];
    $items = '';
    foreach ($registered as $uri) {
        $items .= '<li><code>' . htmlspecialchars($uri, ENT_QUOTES) . '</code></li>';
    }
    if ($items === '') {
        $items = '<li><code>' . htmlspecialchars($current, ENT_QUOTES) . '</code></li>';
    }
    $readyBits = [];
    $readyBits[] = $config['clientId'] === '' ? 'The client id is still empty.' : 'Client id is saved.';
    $readyBits[] = $config['key'] === '' ? 'The sign-in key is still empty.' : 'Sign-in key is saved.';
    $hostNote = $redirect === null
        ? '<p>This board is open at <code>' . htmlspecialchars($current, ENT_QUOTES) . '</code>. That address has to be one of the return addresses below, and the same text has to be registered on the key.</p>'
        : '';
    wdt_auth_page('Update stats needs a sign-in key', '
        <p>Friends update from this button. Each person still signs in with their own Steam account. The key is created once, on this server, and it never goes in the page.</p>
        <ol>
          <li>Sign in on <a href="https://wardogstracker.gg/developers/connect">WARDOGS Tracker</a> and make a free sign-in key.</li>
          <li>Register this return address exactly: <code>' . htmlspecialchars($current, ENT_QUOTES) . '</code></li>
          <li>Put the client id and key in <code>config/connect.json</code> on this server. Add every return address friends will use.</li>
        </ol>
        ' . $hostNote . '
        <p>' . htmlspecialchars(implode(' ', $readyBits), ENT_QUOTES) . '</p>
        <p>Return addresses in the config:</p>
        <ul>' . $items . '</ul>
    ');
    exit;
}

$state = bin2hex(random_bytes(16));
$_SESSION['wdt_state'] = $state;
$_SESSION['wdt_redirect'] = $redirect;

$query = http_build_query([
    'client_id' => $config['clientId'],
    'redirect_uri' => $redirect,
    'state' => $state,
]);
header('Location: https://wardogstracker.gg/api/connect?' . $query, true, 302);
exit;
