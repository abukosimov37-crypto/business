#!/bin/sh
# Ежедневный бэкап БД и фото. Запускается контейнером backup раз в сутки.
# Копии хранятся локально 14 дней И отправляются за пределы сервера через rclone
# (настройте удалённое хранилище: BACKUP_REMOTE, например "b2:shop-backups").
set -eu
STAMP=$(date +%Y-%m-%d_%H%M)
DIR=/backups
mkdir -p "$DIR"
pg_dump -h db -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f "$DIR/db_$STAMP.dump"
tar -czf "$DIR/media_$STAMP.tar.gz" -C /media .
find "$DIR" -type f -mtime +14 -delete
if [ -n "${BACKUP_REMOTE:-}" ]; then
  rclone copy "$DIR" "$BACKUP_REMOTE" --max-age 25h
  echo "backup $STAMP uploaded to $BACKUP_REMOTE"
else
  echo "WARNING: BACKUP_REMOTE не задан — копия только на этом сервере" >&2
fi
