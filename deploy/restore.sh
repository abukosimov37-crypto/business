#!/usr/bin/env bash
# Восстановление базы и фото из Google Диска (переезд на новый сервер).
# Запуск на сервере под root ПОСЛЕ install.sh:
#   bash /opt/shop/deploy/restore.sh                         — выбрать копию из списка
#   bash /opt/shop/deploy/restore.sh db_2026-12-07_0330.dump — конкретная копия
#   bash /opt/shop/deploy/restore.sh /root/db_….dump /root/media.zip
#       — из файлов, скачанных с Google Диска вручную и загруженных на сервер (scp);
#         облако для ночных копий потом подключается через backup-setup.sh
#
# Если облако ещё не подключено, скрипт попросит код от `rclone authorize "drive"`
# (как backup-setup.sh). Данные на ЭТОМ сервере заменяются данными из копии.
set -euo pipefail
cd "$(dirname "$0")/.."
FILE="${1:-}"
FOLDER="${2:-nyxostore-backups}"
REMOTE="gdrive:$FOLDER"
CONF=deploy/rclone/rclone.conf

say() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
die() { printf '\033[31mОшибка: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "запустите под root"
[ -f .env ] || die "сначала установите сайт (install.sh)"

# Режим «из файлов»: первый аргумент — путь к скачанному .dump на этом сервере
if [ -f "$FILE" ]; then
  DUMP=$(readlink -f "$FILE"); MEDIA_SRC=""
  MEDIA="${2:-}"
  if [ -n "$MEDIA" ]; then
    [ -e "$MEDIA" ] || die "нет файла $MEDIA"
    MEDIA_SRC=/root/media_restore
    rm -rf "$MEDIA_SRC"; mkdir -p "$MEDIA_SRC"
    if [ -d "$MEDIA" ]; then
      cp -a "$MEDIA"/. "$MEDIA_SRC"/
    else
      command -v unzip >/dev/null || apt-get install -y -qq unzip >/dev/null
      unzip -q "$MEDIA" -d "$MEDIA_SRC"
      # Google Диск кладёт в архив саму папку media/
      if [ -d "$MEDIA_SRC/media" ] && [ ! -d "$MEDIA_SRC/products" ]; then MEDIA_SRC="$MEDIA_SRC/media"; fi
    fi
    echo "Фото в архиве: $(find "$MEDIA_SRC" -type f | wc -l) файлов"
  fi
  echo
  read -rp "Восстановить $(basename "$DUMP")? Данные на этом сервере будут заменены. Напишите да: " ANS </dev/tty
  [ "$ANS" = "да" ] || die "отменено"
  say "1/3 Восстанавливаю базу"
  docker compose stop api >/dev/null
  docker compose run --rm --no-deps -T -v "$DUMP":/restore.dump:ro --entrypoint sh backup -c \
    'pg_restore -h db -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner /restore.dump' \
    || echo "(предупреждения pg_restore выше обычно не страшны — проверим ниже)"
  if [ -n "$MEDIA_SRC" ]; then
    say "2/3 Восстанавливаю фото"
    docker compose run --rm --no-deps -T -v "$MEDIA_SRC":/src:ro --entrypoint sh api -c 'cp -a /src/. /app/media/'
  fi
  say "3/3 Запускаю сайт"
  docker compose up -d api >/dev/null
  for _ in $(seq 1 60); do
    docker compose exec -T api python -c "import urllib.request;urllib.request.urlopen('http://localhost:8000/api/health')" 2>/dev/null && break
    sleep 3
  done
  docker compose exec -T db sh -c \
    'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "select '"'"'товаров: '"'"' || (select count(*) from products) || '"'"', сотрудников: '"'"' || (select count(*) from users)"'
  echo
  echo "Готово! Ночные копии в Google Диск подключите позже: bash $(pwd)/deploy/backup-setup.sh"
  exit 0
fi

if [ ! -s "$CONF" ]; then
  echo
  echo "Вставьте код от rclone authorize (одна строка, начинается с {\"access_token\")"
  echo "и нажмите Enter:"
  read -r TOKEN </dev/tty
  TOKEN=$(printf '%s' "$TOKEN" | tr -d '\r' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')
  case "$TOKEN" in
    \{*access_token*refresh_token*\}) ;;
    *) die "это не похоже на код rclone: нужна строка вида {\"access_token\":...}" ;;
  esac
  umask 077
  mkdir -p deploy/rclone
  printf '[gdrive]\ntype = drive\nscope = drive\ntoken = %s\n' "$TOKEN" > "$CONF"
  chmod 600 "$CONF"
fi
if grep -q '^BACKUP_REMOTE=' .env; then
  sed -i "s|^BACKUP_REMOTE=.*|BACKUP_REMOTE=$REMOTE|" .env
else
  echo "BACKUP_REMOTE=$REMOTE" >> .env
fi

say "1/5 Подключаюсь к Google Диску"
docker compose up -d --force-recreate backup >/dev/null
for _ in $(seq 1 40); do
  docker compose exec -T backup sh -c 'command -v rclone >/dev/null || apk add --no-cache rclone >/dev/null 2>&1; command -v rclone >/dev/null' && break
  sleep 3
done
LIST=$(docker compose exec -T backup rclone lsf "$REMOTE/db" --include 'db_*.dump' | sort) \
  || die "не удалось прочитать папку $FOLDER на Google Диске (код rclone верный?)"
[ -n "$LIST" ] || die "в $REMOTE/db нет копий базы"
echo "Последние копии в облаке:"
echo "$LIST" | tail -8 | sed 's/^/   /'
[ -n "$FILE" ] || FILE=$(echo "$LIST" | tail -1)
echo "$LIST" | grep -qx "$FILE" || die "копии $FILE нет в облаке"

echo
read -rp "Восстановить $FILE? Данные на этом сервере будут заменены. Напишите да: " ANS </dev/tty
[ "$ANS" = "да" ] || die "отменено"

say "2/5 Скачиваю копию базы и фото"
docker compose exec -T backup rclone copyto "$REMOTE/db/$FILE" /backups/restore.dump
docker compose exec -T backup rclone copy "$REMOTE/media" /backups/media_restore

say "3/5 Восстанавливаю базу"
docker compose stop api >/dev/null
docker compose exec -T backup sh -c \
  'pg_restore -h db -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner /backups/restore.dump' \
  || echo "(предупреждения pg_restore выше обычно не страшны — проверим ниже)"

say "4/5 Восстанавливаю фото"
docker compose run --rm --no-deps -T --entrypoint sh api -c 'cp -a /backups/media_restore/. /app/media/'
docker compose exec -T backup rm -rf /backups/media_restore /backups/restore.dump

say "5/5 Запускаю сайт"
docker compose up -d api >/dev/null
for _ in $(seq 1 60); do
  docker compose exec -T api python -c "import urllib.request;urllib.request.urlopen('http://localhost:8000/api/health')" 2>/dev/null && break
  sleep 3
done
docker compose exec -T db sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "select '"'"'товаров: '"'"' || (select count(*) from products) || '"'"', сотрудников: '"'"' || (select count(*) from users)"'

echo
echo "Готово! Данные восстановлены из $FILE. Ночные копии снова идут в Google Диск ($REMOTE)."
