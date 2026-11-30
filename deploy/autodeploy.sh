#!/usr/bin/env bash
# Автообновление сайта: если в GitHub (ветка main) появилась новая версия —
# бэкап и обновление через deploy/update.sh. Запускается cron каждые 3 минуты,
# журнал — /var/log/shop-autodeploy.log. Включение: deploy/autodeploy-setup.sh
set -euo pipefail

main() {
  cd /opt/shop
  # Не запускаться второй раз, пока идёт предыдущее обновление
  exec 9>/tmp/shop-autodeploy.lock
  flock -n 9 || exit 0
  git fetch -q origin main
  local here there
  here=$(git rev-parse HEAD)
  there=$(git rev-parse origin/main)
  [ "$here" = "$there" ] && exit 0
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] новая версия: ${here:0:7} → ${there:0:7}"
  if bash deploy/update.sh; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] обновлено до ${there:0:7}"
  else
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] ОШИБКА обновления до ${there:0:7}"
    exit 1
  fi
}

main "$@"
