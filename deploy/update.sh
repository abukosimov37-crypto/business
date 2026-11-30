#!/usr/bin/env bash
# Обновление до последней версии из GitHub. Данные и настройки сохраняются.
# Запускается вручную или автоматически (deploy/autodeploy.sh).
set -euo pipefail

main() {
  cd /opt/shop
  echo "==> Делаю бэкап перед обновлением"
  docker compose exec -T backup /backup.sh || echo "!! бэкап не удался — продолжаю"
  echo "==> Скачиваю новую версию"
  git pull --ff-only
  APP_VERSION=$(git rev-parse --short HEAD)
  export APP_VERSION
  echo "==> Пересобираю и перезапускаю версию $APP_VERSION (миграции БД применяются сами)"
  docker compose up -d --build
  docker image prune -f >/dev/null
  docker compose ps
}

# Весь скрипт читается целиком до запуска: git pull может его же и обновить
main "$@"
