#!/usr/bin/env bash
# Включает автообновление сайта из GitHub. Один раз на сервере под root:
#   cd /opt/shop && git pull && bash deploy/autodeploy-setup.sh
# Выключить: rm /etc/cron.d/shop-autodeploy
set -euo pipefail
cd /opt/shop

cat > /etc/cron.d/shop-autodeploy <<'CRON'
# Автообновление магазина из GitHub (см. /opt/shop/deploy/autodeploy.sh)
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
*/3 * * * * root bash /opt/shop/deploy/autodeploy.sh >> /var/log/shop-autodeploy.log 2>&1
CRON
chmod 644 /etc/cron.d/shop-autodeploy

cat > /etc/logrotate.d/shop-autodeploy <<'ROT'
/var/log/shop-autodeploy.log {
  weekly
  rotate 4
  compress
  missingok
  notifempty
}
ROT

systemctl enable --now cron >/dev/null 2>&1 || true
echo "==> Автообновление включено: сервер проверяет GitHub каждые 3 минуты."
echo "==> Сейчас обновляю сайт до последней версии…"
bash deploy/update.sh
echo
echo "Готово. Журнал обновлений: tail -n 50 /var/log/shop-autodeploy.log"
