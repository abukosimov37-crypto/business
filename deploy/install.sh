#!/usr/bin/env bash
# Установка учёта магазина на чистый VPS (Ubuntu 22.04 / 24.04).
#
# Запуск на сервере под root:
#   curl -fsSL https://raw.githubusercontent.com/abukosimov37-crypto/business/main/deploy/install.sh | bash -s -- nyxostore.com
#
# Повторный запуск безопасен: пароли не перезаписываются, данные не удаляются.
set -euo pipefail

DOMAIN="${1:-}"
REPO="${SHOP_REPO:-https://github.com/abukosimov37-crypto/business.git}"
DIR="${SHOP_DIR:-/opt/shop}"

say()  { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[33m!! %s\033[0m\n' "$*"; }
die()  { printf '\033[31mОшибка: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "запустите под root (или через sudo)"
[ -n "$DOMAIN" ] || die "укажите домен: ... | bash -s -- nyxostore.com"
case "$DOMAIN" in *[!a-z0-9.-]*|.*|*.) die "странный домен: $DOMAIN" ;; esac
. /etc/os-release
[ "${ID:-}" = "ubuntu" ] || warn "скрипт проверен на Ubuntu, у вас ${PRETTY_NAME:-неизвестная ОС}"

say "1/6 Обновляю систему и ставлю Docker"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl git openssl dnsutils >/dev/null
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh >/dev/null
fi
systemctl enable --now docker >/dev/null 2>&1 || service docker start >/dev/null 2>&1 || true
docker info >/dev/null 2>&1 || die "Docker не запустился"
docker compose version

say "2/6 Настраиваю защиту сервера (firewall)"
if command -v ufw >/dev/null; then
  ufw allow OpenSSH >/dev/null      # сначала SSH, чтобы не потерять доступ
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw --force enable >/dev/null
  ufw status | head -8
fi

say "3/6 Скачиваю код"
if [ -d "$DIR/.git" ]; then
  git -C "$DIR" pull --ff-only
else
  git clone --depth 1 "$REPO" "$DIR"
fi
cd "$DIR"

say "4/6 Создаю настройки (.env)"
if [ ! -f .env ]; then
  umask 077
  cat > .env <<EOF
DOMAIN=$DOMAIN
POSTGRES_USER=shop
POSTGRES_PASSWORD=$(openssl rand -hex 24)
POSTGRES_DB=shop
JWT_SECRET=$(openssl rand -hex 48)
BACKUP_REMOTE=
EOF
  echo "Создан $DIR/.env (пароли сгенерированы случайно, никому их не пересылайте)"
else
  echo ".env уже есть — оставляю как есть"
fi

say "5/6 Проверяю, что домен смотрит на этот сервер"
MY_IP=$(curl -fsS4 https://api.ipify.org || true)
DNS_IP=$(dig +short A "$DOMAIN" | tail -n1)
echo "IP сервера: ${MY_IP:-?}   ·   $DOMAIN указывает на: ${DNS_IP:-ничего}"
if [ -z "$DNS_IP" ] || [ "$DNS_IP" != "$MY_IP" ]; then
  warn "Домен пока не указывает на этот сервер. Сайт запустится, но HTTPS-сертификат"
  warn "выдастся только когда DNS обновится (Caddy будет пробовать сам). Проверьте A-записи."
fi

say "6/6 Собираю и запускаю (первый раз 3–7 минут)"
docker compose up -d --build
echo -n "Жду, пока сервер ответит"
for _ in $(seq 1 60); do
  if docker compose exec -T api python -c "import urllib.request;urllib.request.urlopen('http://localhost:8000/api/health')" 2>/dev/null; then
    echo " — готово"; break
  fi
  echo -n "."; sleep 3
done

# SHOP_NO_OWNER=1 — переезд: владелец придёт из копии (deploy/restore.sh)
if [ "${SHOP_NO_OWNER:-}" != 1 ] && ! docker compose exec -T db psql -U shop -d shop -tAc "select 1 from users u join roles r on r.id=u.role_id where r.code='owner' limit 1" | grep -q 1; then
  say "Создаём учётную запись владельца"
  read -rp "Логин владельца (латиница): " OWNER_LOGIN </dev/tty
  read -rp "Ваше имя: " OWNER_NAME </dev/tty
  docker compose exec api python -m app.seed create-user "$OWNER_LOGIN" "$OWNER_NAME" owner </dev/tty
fi

say "Готово!"
cat <<EOF
Откройте на iPhone в Safari:  https://$DOMAIN
Затем «Поделиться» → «На экран „Домой“».

Обновить до новой версии:      bash $DIR/deploy/update.sh
Посмотреть журнал ошибок:      cd $DIR && docker compose logs --tail=100 api
Бэкап делается каждый день в 03:30 (пока только на этом сервере, см. README).
EOF
