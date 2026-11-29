#!/usr/bin/env bash
# Обновление до последней версии из GitHub. Данные и настройки сохраняются.
set -euo pipefail
cd /opt/shop
echo "==> Делаю бэкап перед обновлением"
docker compose exec -T backup /backup.sh || echo "!! бэкап не удался — продолжаю"
echo "==> Скачиваю новую версию"
git pull --ff-only
echo "==> Пересобираю и перезапускаю (миграции БД применяются сами)"
docker compose up -d --build
docker image prune -f >/dev/null
docker compose ps
