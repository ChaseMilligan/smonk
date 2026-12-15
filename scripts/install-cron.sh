#!/bin/bash
set -euo pipefail
line='0 * * * * /usr/bin/php /var/www/wdt-api/scripts/refresh.php >> /var/www/wdt-api/data/refresh.log 2>&1'
(crontab -l 2>/dev/null | grep -v 'wdt-api/scripts/refresh.php' || true
 printf '%s\n' "$line") | crontab -
echo "cron-installed"
crontab -l
