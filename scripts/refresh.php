<?php

declare(strict_types=1);

require __DIR__ . '/lib.php';

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

try {
    $snapshot = wdt_refresh(true);
    $count = count($snapshot['players']);
    fwrite(STDOUT, 'refreshed ' . $count . ' players at ' . $snapshot['fetchedAt'] . PHP_EOL);
    exit(0);
} catch (Throwable $e) {
    fwrite(STDERR, $e->getMessage() . PHP_EOL);
    exit(1);
}
