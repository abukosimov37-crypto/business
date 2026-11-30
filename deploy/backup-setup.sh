#!/usr/bin/env bash
# Подключение облака (Google Диск) для бэкапов. Запуск на сервере под root:
#   bash /opt/shop/deploy/backup-setup.sh
#
# Перед запуском на своём компьютере выполните `rclone authorize "drive"`
# и скопируйте выданный код (строка между ---> и <---End paste).
set -euo pipefail
cd "$(dirname "$0")/.."
CONF=deploy/rclone/rclone.conf
FOLDER="${1:-nyxostore-backups}"

echo
echo "Вставьте код от rclone authorize (одна строка, начинается с {\"access_token\")"
echo "и нажмите Enter:"
read -r TOKEN </dev/tty
TOKEN=$(printf '%s' "$TOKEN" | tr -d '\r' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')
case "$TOKEN" in
  \{*access_token*refresh_token*\}) ;;
  *) echo "Это не похоже на код rclone: нужна строка вида {\"access_token\":...}" >&2; exit 1 ;;
esac

umask 077
mkdir -p deploy/rclone
cat > "$CONF" <<EOF
[gdrive]
type = drive
scope = drive
token = $TOKEN
EOF
chmod 600 "$CONF"
echo "Настройка сохранена в $CONF (доступна только root)"

# Куда складывать копии
if grep -q '^BACKUP_REMOTE=' .env; then
  sed -i "s|^BACKUP_REMOTE=.*|BACKUP_REMOTE=gdrive:$FOLDER|" .env
else
  echo "BACKUP_REMOTE=gdrive:$FOLDER" >> .env
fi

echo
echo "==> Перезапускаю контейнер бэкапа"
docker compose up -d --force-recreate backup
sleep 5
echo "==> Делаю пробный бэкап и отправляю в Google Диск (может занять пару минут)"
docker compose exec -T backup /bin/sh /backup.sh
echo
echo "==> Что лежит в облаке:"
docker compose exec -T backup rclone lsf "gdrive:$FOLDER" --recursive --max-depth 2 | head -20
echo
echo "Готово! Папка «$FOLDER» в вашем Google Диске. Дальше бэкап — каждую ночь в 03:30."
