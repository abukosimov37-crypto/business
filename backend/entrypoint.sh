#!/bin/sh
# Контейнер стартует от root только чтобы поправить права на том с фото
# (если том создал другой контейнер, он принадлежит root и API не может писать),
# затем сервер работает от непривилегированного пользователя app.
set -e
if [ "$(id -u)" = "0" ]; then
  mkdir -p /app/media
  chown -R app:app /app/media
  exec setpriv --reuid=app --regid=app --init-groups /bin/sh "$0" "$@"
fi
alembic upgrade head
python -m app.seed
exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 2 --proxy-headers --forwarded-allow-ips='*'
