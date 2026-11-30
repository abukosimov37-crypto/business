#!/bin/sh
# Запуск контейнера бэкапа. rclone ставим «по возможности»: если сети нет,
# локальный бэкап всё равно работает, а backup.sh попробует поставить rclone позже.
apk add --no-cache rclone >/dev/null 2>&1 || echo "rclone пока не установлен — попробуем при бэкапе"
# 22:30 UTC = 03:30 по Душанбе
echo '30 22 * * * /bin/sh /backup.sh >> /proc/1/fd/1 2>&1' | crontab -
exec crond -f
