#!/bin/sh
# Ежедневный бэкап (запускается контейнером backup в 03:30 по Душанбе).
#
# На сервере (том backups): база — 14 дней, архив фото — 7 дней.
# За пределами сервера (BACKUP_REMOTE, например gdrive:nyxostore-backups):
#   db/     — копии базы за 30 дней;
#   media/  — фото: докачиваются только новые; удалённые на сервере НЕ удаляются
#             из облака (если сервер потеряет данные, облачная копия уцелеет).
set -eu
STAMP=$(TZ=Asia/Dushanbe date +%Y-%m-%d_%H%M)
DIR=/backups
STATUS="$DIR/STATUS.txt"
mkdir -p "$DIR"

log() { echo "[$(TZ=Asia/Dushanbe date '+%Y-%m-%d %H:%M')] $*"; }

# 1. База: сначала во временный файл, чтобы не оставить «половинку»
pg_dump -h db -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f "$DIR/db_$STAMP.dump.part"
mv "$DIR/db_$STAMP.dump.part" "$DIR/db_$STAMP.dump"
log "база сохранена: db_$STAMP.dump ($(du -h "$DIR/db_$STAMP.dump" | cut -f1))"

# 2. Фото — архив на сервере
tar -czf "$DIR/media_$STAMP.tar.gz.part" -C /media . && mv "$DIR/media_$STAMP.tar.gz.part" "$DIR/media_$STAMP.tar.gz"
find "$DIR" -name 'db_*.dump' -mtime +14 -delete
find "$DIR" -name 'media_*.tar.gz' -mtime +7 -delete
find "$DIR" -name '*.part' -delete

# 3. Копия за пределы сервера
if [ -z "${BACKUP_REMOTE:-}" ]; then
  log "ВНИМАНИЕ: облако не настроено (BACKUP_REMOTE пуст) — копия только на сервере"
  echo "$STAMP local-only" > "$STATUS"
  exit 0
fi
if ! command -v rclone >/dev/null 2>&1; then
  apk add --no-cache rclone >/dev/null 2>&1 || true
fi
if ! command -v rclone >/dev/null 2>&1; then
  log "ОШИБКА: rclone не установлен (нет сети?) — в облако не отправлено"
  echo "$STAMP upload-failed: no rclone" > "$STATUS"
  exit 1
fi
if rclone copy "$DIR" "$BACKUP_REMOTE/db" --include 'db_*.dump' --max-age 25h \
   && rclone copy /media "$BACKUP_REMOTE/media" \
   && rclone delete "$BACKUP_REMOTE/db" --min-age 30d; then
  log "отправлено в облако: $BACKUP_REMOTE"
  echo "$STAMP ok $BACKUP_REMOTE" > "$STATUS"
else
  log "ОШИБКА отправки в облако: $BACKUP_REMOTE"
  echo "$STAMP upload-failed" > "$STATUS"
  exit 1
fi
