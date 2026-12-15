<?php

declare(strict_types=1);

const WDT_API = 'https://wardogstracker.gg/api/v1';
const WDT_REFRESH_SECONDS = 3600;
const WDT_ROSTER_LIMIT = 30;

function wdt_root(): string
{
    return dirname(__DIR__);
}

function wdt_data_dir(): string
{
    $dir = wdt_root() . '/data';
    if (!is_dir($dir) && !mkdir($dir, 0777, true) && !is_dir($dir)) {
        throw new RuntimeException('Could not create the data directory.');
    }
    return $dir;
}

function wdt_roster_path(): string
{
    return wdt_root() . '/config/players.json';
}

function wdt_snapshot_path(): string
{
    return wdt_data_dir() . '/snapshot.json';
}

function wdt_write_json(string $path, array $data): void
{
    $dir = dirname($path);
    if (!is_dir($dir) && !mkdir($dir, 0777, true) && !is_dir($dir)) {
        throw new RuntimeException('Could not create ' . $dir);
    }

    $json = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    if ($json === false) {
        throw new RuntimeException('Could not encode JSON for ' . $path);
    }

    $tmp = $path . '.tmp';
    if (file_put_contents($tmp, $json . "\n", LOCK_EX) === false) {
        throw new RuntimeException('Could not write ' . $path);
    }
    if (!rename($tmp, $path)) {
        @unlink($tmp);
        throw new RuntimeException('Could not replace ' . $path);
    }
    @chmod($path, 0666);
}

function wdt_read_json(string $path): ?array
{
    if (!is_file($path)) {
        return null;
    }
    $data = json_decode((string) file_get_contents($path), true);
    return is_array($data) ? $data : null;
}

function wdt_log(string $line): void
{
    try {
        $path = wdt_data_dir() . '/refresh.log';
        if (is_file($path) && filesize($path) > 1024 * 1024) {
            @unlink($path);
        }
        file_put_contents($path, $line . PHP_EOL, FILE_APPEND | LOCK_EX);
        @chmod($path, 0666);
    } catch (Throwable $e) {
        // Logging should not fail a refresh.
    }
}

function wdt_normalize_steam_id(string $raw): string
{
    $raw = trim($raw);
    if (preg_match('/(7656119\d{10})/', $raw, $match) === 1) {
        return $match[1];
    }
    throw new InvalidArgumentException('Enter a SteamID64 (17 digits) or a WARDOGS / Steam profile URL.');
}

/** @return list<array{steamId: string, note: string}> */
function wdt_roster(): array
{
    $data = wdt_read_json(wdt_roster_path());
    if ($data === null || !isset($data['players']) || !is_array($data['players'])) {
        return [];
    }

    $players = [];
    foreach ($data['players'] as $player) {
        if (!is_array($player) || empty($player['steamId'])) {
            continue;
        }
        try {
            $steamId = wdt_normalize_steam_id((string) $player['steamId']);
        } catch (InvalidArgumentException $e) {
            continue;
        }
        $players[] = [
            'steamId' => $steamId,
            'note' => isset($player['note']) ? mb_substr(trim((string) $player['note']), 0, 40) : '',
        ];
    }
    return $players;
}

/** @param list<array{steamId: string, note: string}> $players */
function wdt_save_roster(array $players): void
{
    wdt_write_json(wdt_roster_path(), ['players' => array_values($players)]);
}

function wdt_add_player(string $rawSteamId, string $note): array
{
    $steamId = wdt_normalize_steam_id($rawSteamId);
    $note = mb_substr(trim($note), 0, 40);
    $players = wdt_roster();
    foreach ($players as $player) {
        if ($player['steamId'] === $steamId) {
            throw new InvalidArgumentException('That player is already on the roster.');
        }
    }
    if (count($players) >= WDT_ROSTER_LIMIT) {
        throw new InvalidArgumentException('The roster is limited to ' . WDT_ROSTER_LIMIT . ' players.');
    }
    $players[] = ['steamId' => $steamId, 'note' => $note];
    wdt_save_roster($players);
    return wdt_refresh(true);
}

function wdt_remove_player(string $rawSteamId): array
{
    $steamId = wdt_normalize_steam_id($rawSteamId);
    $players = array_values(array_filter(
        wdt_roster(),
        static fn (array $player): bool => $player['steamId'] !== $steamId
    ));
    wdt_save_roster($players);
    return wdt_refresh(true);
}

/** @return array{ok: bool, status: int, data: ?array, error: ?string} */
function wdt_api_get(string $path, ?string $bearer = null): array
{
    $url = WDT_API . $path;
    $retryAfter = 5;
    $status = 0;
    $error = null;
    $data = null;
    $headers = [
        'Accept: application/json',
        'User-Agent: wdt-squad-board/1.0',
    ];
    if ($bearer !== null && $bearer !== '') {
        $headers[] = 'Authorization: Bearer ' . $bearer;
    }

    for ($attempt = 0; $attempt < 2; $attempt++) {
        $retryAfter = 5;
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 25,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 3,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_HEADERFUNCTION => static function ($ch, string $header) use (&$retryAfter): int {
                if (stripos($header, 'Retry-After:') === 0) {
                    $value = trim(substr($header, strlen('Retry-After:')));
                    if (ctype_digit($value)) {
                        $retryAfter = (int) $value;
                    }
                }
                return strlen($header);
            },
        ]);

        $body = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $curlError = curl_error($ch);
        curl_close($ch);

        if ($body === false) {
            $error = $curlError !== '' ? $curlError : 'Request failed';
            $data = null;
            break;
        }

        $decoded = json_decode($body, true);
        $data = is_array($decoded) ? $decoded : null;

        if ($status === 429 && $attempt === 0) {
            sleep(max(1, min($retryAfter, 30)));
            continue;
        }
        if ($status >= 500 && $attempt === 0) {
            sleep(2);
            continue;
        }

        $error = null;
        if ($status === 404) {
            $error = 'This profile is private, hidden, or not on WARDOGS Tracker.';
        } elseif ($status < 200 || $status >= 300) {
            $error = 'WARDOGS Tracker returned HTTP ' . $status . '.';
        } elseif ($data === null) {
            $error = 'WARDOGS Tracker returned an unreadable response.';
        }
        break;
    }

    return [
        'ok' => $error === null && $data !== null,
        'status' => $status,
        'data' => $data,
        'error' => $error,
    ];
}

function wdt_slim_unlock_item(array $entry): array
{
    $item = isset($entry['item']) && is_array($entry['item']) ? $entry['item'] : null;
    return [
        'gameId' => isset($entry['gameId']) ? (string) $entry['gameId'] : '',
        'level' => isset($entry['level']) ? (int) $entry['level'] : null,
        'name' => $item['name'] ?? null,
        'group' => $item['group'] ?? null,
        'type' => $item['type'] ?? null,
        'url' => $item['url'] ?? null,
        'imageUrl' => $item['imageUrl'] ?? null,
    ];
}

function wdt_collect_player(array $entry): array
{
    $steamId = $entry['steamId'];
    $base = wdt_blank_player($entry);
    $player = wdt_fetch_player_payload($steamId);
    if ($player === null) {
        $base['error'] = 'This profile is private, hidden, or not on WARDOGS Tracker.';
        return $base;
    }

    $base = wdt_apply_player_payload($base, $player);

    $unlockResponse = wdt_api_get('/players/' . $steamId . '/unlocks');
    if (!$unlockResponse['ok']) {
        $base['unlockError'] = $unlockResponse['error'] ?? 'Could not load unlocks.';
        return $base;
    }

    $unlockData = $unlockResponse['data'];
    $unlocks = $unlockData['unlocks'] ?? null;
    if (is_array($unlocks)) {
        $items = [];
        foreach ($unlocks['items'] ?? [] as $item) {
            if (is_array($item)) {
                $items[] = wdt_slim_unlock_item($item);
            }
        }
        $base['unlocks'] = [
            'total' => $unlocks['total'] ?? null,
            'matched' => $unlocks['matched'] ?? null,
            'unmatched' => $unlocks['unmatched'] ?? null,
            'items' => $items,
        ];
    }
    $base['unlockValue'] = is_array($unlockData['unlockValue'] ?? null) ? [
        'cash' => $unlockData['unlockValue']['cash'] ?? null,
        'itemsCounted' => $unlockData['unlockValue']['itemsCounted'] ?? null,
    ] : null;
    $base['frames'] = is_array($unlockData['frames'] ?? null) ? $unlockData['frames'] : null;

    return $base;
}

function wdt_collect_status(): ?array
{
    $response = wdt_api_get('/status');
    if (!$response['ok']) {
        return null;
    }
    $data = $response['data'];
    $servers = is_array($data['servers'] ?? null) ? $data['servers'] : [];
    $login = is_array($data['login'] ?? null) ? $data['login'] : [];
    return [
        'overall' => $data['overall'] ?? 'unknown',
        'summary' => $servers['summary'] ?? '',
        'detail' => $servers['detail'] ?? '',
        'players' => $servers['players'] ?? null,
        'usualPlayers' => $servers['usualPlayers'] ?? null,
        'officialServers' => $servers['officialServers'] ?? null,
        'login' => $login['health'] ?? 'unknown',
        'loginSummary' => $login['summary'] ?? '',
        'playersHourly' => is_array($data['playersHourly'] ?? null) ? $data['playersHourly'] : [],
        'checkedAt' => $servers['checkedAt'] ?? null,
        'page' => $data['page'] ?? 'https://wardogstracker.gg/status',
    ];
}

function wdt_next_refresh_at(): string
{
    $now = time();
    return gmdate('Y-m-d\TH:i:s\Z', $now - ($now % 3600) + 3600);
}

function wdt_snapshot_age(?array $snapshot): ?int
{
    if ($snapshot === null || empty($snapshot['fetchedAt'])) {
        return null;
    }
    $fetched = strtotime((string) $snapshot['fetchedAt']);
    if ($fetched === false) {
        return null;
    }
    return max(0, time() - $fetched);
}

function wdt_read_snapshot(): ?array
{
    return wdt_read_json(wdt_snapshot_path());
}

function wdt_refresh(bool $force = false): array
{
    $lockPath = wdt_data_dir() . '/refresh.lock';
    $lock = fopen($lockPath, 'c');
    if ($lock === false) {
        throw new RuntimeException('Could not lock the snapshot.');
    }
    @chmod($lockPath, 0666);

    try {
        if (!flock($lock, LOCK_EX)) {
            throw new RuntimeException('Could not lock the snapshot.');
        }

        $existing = wdt_read_snapshot();
        $age = wdt_snapshot_age($existing);
        if (!$force && $existing !== null && $age !== null && $age < WDT_REFRESH_SECONDS) {
            $existing['nextRefreshAt'] = wdt_next_refresh_at();
            return $existing;
        }

        $started = microtime(true);
        $players = [];
        foreach (wdt_roster() as $entry) {
            $players[] = wdt_collect_player($entry);
            usleep(200000);
        }

        $fetchedAt = gmdate('Y-m-d\TH:i:s\Z');
        $snapshot = [
            'fetchedAt' => $fetchedAt,
            'nextRefreshAt' => wdt_next_refresh_at(),
            'refreshEverySeconds' => WDT_REFRESH_SECONDS,
            'source' => 'WARDOGS Tracker',
            'sourceUrl' => 'https://wardogstracker.gg',
            'docs' => 'https://wardogstracker.gg/developers',
            'status' => wdt_collect_status(),
            'players' => $players,
        ];
        wdt_write_json(wdt_snapshot_path(), $snapshot);

        $errors = 0;
        foreach ($players as $player) {
            if (!empty($player['error'])) {
                $errors++;
            }
        }
        $ms = (int) round((microtime(true) - $started) * 1000);
        wdt_log($fetchedAt . ' players=' . count($players) . ' errors=' . $errors . ' ms=' . $ms);
        return $snapshot;
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

function wdt_snapshot(bool $force = false): array
{
    $existing = wdt_read_snapshot();
    $age = wdt_snapshot_age($existing);
    if (!$force && $existing !== null && $age !== null && $age < WDT_REFRESH_SECONDS) {
        $existing['nextRefreshAt'] = wdt_next_refresh_at();
        return $existing;
    }

    try {
        return wdt_refresh($force);
    } catch (Throwable $e) {
        if ($existing !== null) {
            $existing['refreshError'] = $e->getMessage();
            $existing['nextRefreshAt'] = wdt_next_refresh_at();
            return $existing;
        }
        throw $e;
    }
}

function wdt_blank_player(array $entry): array
{
    $steamId = $entry['steamId'];
    return [
        'steamId' => $steamId,
        'note' => $entry['note'] ?? '',
        'name' => ($entry['note'] ?? '') !== '' ? $entry['note'] : $steamId,
        'avatarUrl' => null,
        'avatarFrame' => null,
        'profileUrl' => 'https://wardogstracker.gg/profile/' . $steamId,
        'twitch' => null,
        'clan' => null,
        'error' => null,
        'stats' => null,
        'achievements' => null,
        'leaderboardRank' => null,
        'leaderboardPlayers' => null,
        'unlocks' => null,
        'unlockValue' => null,
        'frames' => null,
    ];
}

function wdt_apply_player_payload(array $base, array $player): array
{
    $base['name'] = isset($player['name']) && $player['name'] !== '' ? (string) $player['name'] : $base['name'];
    $base['avatarUrl'] = $player['avatarUrl'] ?? null;
    $base['avatarFrame'] = $player['avatarFrame'] ?? null;
    $base['profileUrl'] = $player['profileUrl'] ?? $base['profileUrl'];
    $base['twitch'] = $player['twitch'] ?? null;
    $base['clan'] = $player['clan'] ?? null;
    $base['achievements'] = $player['achievements'] ?? null;
    $base['leaderboardRank'] = $player['leaderboardRank'] ?? null;
    $base['leaderboardPlayers'] = $player['leaderboardPlayers'] ?? null;
    $base['error'] = null;

    $stats = $player['stats'] ?? null;
    if (is_array($stats)) {
        $roles = [];
        foreach (['assault', 'medic', 'recon', 'support', 'driver', 'pilot'] as $role) {
            $roleStats = $stats['roles'][$role] ?? null;
            $roles[$role] = [
                'level' => is_array($roleStats) && isset($roleStats['level']) ? $roleStats['level'] : null,
                'xp' => is_array($roleStats) && isset($roleStats['xp']) ? $roleStats['xp'] : null,
            ];
        }
        $base['stats'] = [
            'wardogLevel' => $stats['wardogLevel'] ?? null,
            'careerXp' => $stats['careerXp'] ?? null,
            'cash' => array_key_exists('cash', $stats) ? $stats['cash'] : null,
            'gold' => array_key_exists('gold', $stats) ? $stats['gold'] : null,
            'unlocks' => $stats['unlocks'] ?? null,
            'syncedAt' => $stats['syncedAt'] ?? null,
            'roles' => $roles,
        ];
    }

    return $base;
}

function wdt_connect_config_path(): string
{
    return wdt_root() . '/config/connect.json';
}

function wdt_connected_path(): string
{
    return wdt_data_dir() . '/connected.json';
}

/** @return array{clientId: string, key: string, redirectUris: list<string>} */
function wdt_connect_config(): array
{
    $data = wdt_read_json(wdt_connect_config_path()) ?? [];
    $uris = [];
    foreach ($data['redirectUris'] ?? [] as $uri) {
        if (is_string($uri) && $uri !== '') {
            $uris[] = rtrim($uri, '/');
        }
    }
    return [
        'clientId' => trim((string) ($data['clientId'] ?? '')),
        'key' => trim((string) ($data['key'] ?? '')),
        'redirectUris' => $uris,
    ];
}

function wdt_connect_ready(): bool
{
    $config = wdt_connect_config();
    return $config['clientId'] !== '' && $config['key'] !== '' && $config['redirectUris'] !== [];
}

function wdt_connect_key(): string
{
    return wdt_connect_config()['key'];
}

/** @return list<string> */
function wdt_connected_ids(): array
{
    $data = wdt_read_json(wdt_connected_path());
    if ($data === null || !isset($data['steamIds']) || !is_array($data['steamIds'])) {
        return [];
    }
    $ids = [];
    foreach ($data['steamIds'] as $id) {
        try {
            $ids[] = wdt_normalize_steam_id((string) $id);
        } catch (InvalidArgumentException $e) {
            continue;
        }
    }
    return array_values(array_unique($ids));
}

function wdt_remember_connected(string $steamId): void
{
    $ids = wdt_connected_ids();
    if (!in_array($steamId, $ids, true)) {
        $ids[] = $steamId;
    }
    wdt_write_json(wdt_connected_path(), ['steamIds' => $ids]);
}

function wdt_fetch_player_payload(string $steamId): ?array
{
    if (in_array($steamId, wdt_connected_ids(), true)) {
        $key = wdt_connect_key();
        if ($key !== '') {
            $response = wdt_api_get('/connect/players/' . $steamId, $key);
            $player = $response['data']['player'] ?? null;
            if ($response['ok'] && is_array($player)) {
                return $player;
            }
        }
    }

    $response = wdt_api_get('/players/' . $steamId);
    $player = $response['data']['player'] ?? null;
    return $response['ok'] && is_array($player) ? $player : null;
}

function wdt_request_callback_uri(): string
{
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && $_SERVER['HTTP_X_FORWARDED_PROTO'] === 'https');
    $scheme = $https ? 'https' : 'http';
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
    $script = str_replace('\\', '/', (string) ($_SERVER['SCRIPT_NAME'] ?? '/auth/callback.php'));
    $dir = rtrim(dirname($script), '/');
    $base = preg_replace('#/auth$#', '', $dir);
    if ($base === null || $base === '/' || $base === '.') {
        $base = '';
    }
    return $scheme . '://' . $host . $base . '/auth/callback.php';
}

function wdt_matching_redirect_uri(): ?string
{
    $current = rtrim(wdt_request_callback_uri(), '/');
    foreach (wdt_connect_config()['redirectUris'] as $uri) {
        if ($uri === $current) {
            return $uri;
        }
    }
    return null;
}

function wdt_session_start(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => false,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
}

/** @return array{ok: bool, status: int, data: ?array, error: ?string} */
function wdt_exchange_connect_code(string $code, string $redirectUri): array
{
    $key = wdt_connect_key();
    $payload = json_encode([
        'code' => $code,
        'redirect_uri' => $redirectUri,
    ]);
    $ch = curl_init(WDT_API . '/connect/token');
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 25,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $payload,
        CURLOPT_HTTPHEADER => [
            'Accept: application/json',
            'Content-Type: application/json',
            'Authorization: Bearer ' . $key,
            'User-Agent: wdt-squad-board/1.0',
        ],
    ]);
    $body = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $curlError = curl_error($ch);
    curl_close($ch);

    if ($body === false) {
        return ['ok' => false, 'status' => 0, 'data' => null, 'error' => $curlError !== '' ? $curlError : 'Request failed'];
    }
    $data = json_decode($body, true);
    $data = is_array($data) ? $data : null;
    if ($status < 200 || $status >= 300 || $data === null) {
        $codeName = is_array($data) ? (string) ($data['errorCode'] ?? $data['error'] ?? '') : '';
        $error = $codeName === 'invalid_grant'
            ? 'That sign-in expired. Close WARDOGS and try again.'
            : 'WARDOGS Tracker could not finish the sign-in.';
        return ['ok' => false, 'status' => $status, 'data' => $data, 'error' => $error];
    }
    return ['ok' => true, 'status' => $status, 'data' => $data, 'error' => null];
}

function wdt_attach_unlocks(array $base): array
{
    $unlockResponse = wdt_api_get('/players/' . $base['steamId'] . '/unlocks');
    if (!$unlockResponse['ok']) {
        $base['unlockError'] = $unlockResponse['error'] ?? 'Could not load unlocks.';
        return $base;
    }
    $unlockData = $unlockResponse['data'];
    $unlocks = $unlockData['unlocks'] ?? null;
    if (is_array($unlocks)) {
        $items = [];
        foreach ($unlocks['items'] ?? [] as $item) {
            if (is_array($item)) {
                $items[] = wdt_slim_unlock_item($item);
            }
        }
        $base['unlocks'] = [
            'total' => $unlocks['total'] ?? null,
            'matched' => $unlocks['matched'] ?? null,
            'unmatched' => $unlocks['unmatched'] ?? null,
            'items' => $items,
        ];
        $base['unlockError'] = null;
    }
    $base['unlockValue'] = is_array($unlockData['unlockValue'] ?? null) ? [
        'cash' => $unlockData['unlockValue']['cash'] ?? null,
        'itemsCounted' => $unlockData['unlockValue']['itemsCounted'] ?? null,
    ] : null;
    $base['frames'] = is_array($unlockData['frames'] ?? null) ? $unlockData['frames'] : null;
    return $base;
}

function wdt_save_signed_in_player(array $player): string
{
    $steamId = wdt_normalize_steam_id((string) ($player['steamId'] ?? ''));
    $lockPath = wdt_data_dir() . '/refresh.lock';
    $lock = fopen($lockPath, 'c');
    if ($lock === false || !flock($lock, LOCK_EX)) {
        throw new RuntimeException('Could not lock the snapshot.');
    }
    @chmod($lockPath, 0666);

    try {
        $roster = wdt_roster();
        $note = '';
        $known = false;
        foreach ($roster as $entry) {
            if ($entry['steamId'] === $steamId) {
                $note = $entry['note'];
                $known = true;
                break;
            }
        }
        if (!$known) {
            $roster[] = ['steamId' => $steamId, 'note' => ''];
            wdt_save_roster($roster);
        }
        wdt_remember_connected($steamId);

        $record = wdt_attach_unlocks(wdt_apply_player_payload(
            wdt_blank_player(['steamId' => $steamId, 'note' => $note]),
            $player
        ));

        $snapshot = wdt_read_snapshot() ?? [
            'fetchedAt' => gmdate('Y-m-d\TH:i:s\Z'),
            'nextRefreshAt' => wdt_next_refresh_at(),
            'refreshEverySeconds' => WDT_REFRESH_SECONDS,
            'source' => 'WARDOGS Tracker',
            'sourceUrl' => 'https://wardogstracker.gg',
            'docs' => 'https://wardogstracker.gg/developers',
            'status' => null,
            'players' => [],
        ];
        $replaced = false;
        foreach ($snapshot['players'] as $index => $existing) {
            if (($existing['steamId'] ?? '') !== $steamId) {
                continue;
            }
            if (!empty($record['unlockError']) && !empty($existing['unlocks'])) {
                $record['unlocks'] = $existing['unlocks'];
                $record['unlockValue'] = $existing['unlockValue'] ?? null;
                $record['frames'] = $existing['frames'] ?? null;
                $record['unlockError'] = null;
            }
            $snapshot['players'][$index] = $record;
            $replaced = true;
            break;
        }
        if (!$replaced) {
            $snapshot['players'][] = $record;
        }
        wdt_write_json(wdt_snapshot_path(), $snapshot);
        wdt_log(gmdate('Y-m-d\TH:i:s\Z') . ' sign-in steam=' . $steamId . ' synced=' . (empty($player['stats']) ? '0' : '1'));
        return $steamId;
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

function wdt_connect_error_message(string $error, string $code): string
{
    if ($error === 'access_denied') {
        return 'Steam sign-in was cancelled.';
    }
    if ($code === 'game_running') {
        return 'Close WARDOGS, then try again. Stats can only be read while the game is closed.';
    }
    if (in_array($code, ['servers_down', 'backend_down', 'busy'], true)) {
        return 'WARDOGS could not be read just now. Wait a minute and try again.';
    }
    if ($error === 'sync_failed') {
        return 'WARDOGS refused the sync. Close the game and try again.';
    }
    if ($error === 'server_error') {
        return 'WARDOGS Tracker had a problem finishing the sign-in. Try again.';
    }
    return 'Sign-in did not finish. Try again.';
}

function wdt_auth_page(string $title, string $body): void
{
    header('Content-Type: text/html; charset=utf-8');
    echo '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">';
    echo '<meta name="viewport" content="width=device-width, initial-scale=1">';
    echo '<title>' . htmlspecialchars($title, ENT_QUOTES) . ' · SMNK</title>';
    echo '<link rel="stylesheet" href="../assets/app.css?v=4"></head><body>';
    echo '<p class="back"><a href="../">Back to SMNK</a></p>';
    echo '<main class="auth-panel"><h1>' . htmlspecialchars($title, ENT_QUOTES) . '</h1>';
    echo $body;
    echo '<p class="auth-actions"><a class="sync-button" href="start.php">Try again</a></p>';
    echo '</main></body></html>';
}
