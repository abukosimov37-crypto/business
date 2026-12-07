# Учёт продаж и склада — магазин обуви

PWA для iPhone (React + Vite) + API (FastAPI) + PostgreSQL. ТЗ — `docs/TZ.pdf`.

## Статус этапов

Все 10 этапов ТЗ готовы.

| Этап | Что | Статус |
|---|---|---|
| 1 | Каркас, БД, вход, роли и права | ✅ |
| 2 | Товары, размеры, штрихкоды, фото, этикетки | ✅ |
| 3 | Сканер и продажа | ✅ |
| 4 | Добавление из сканера, приход, склад | ✅ |
| 5 | Офлайн-очередь продаж и синхронизация | ✅ |
| 6 | Отчёты, бухгалтерия, Excel/PDF | ✅ |
| 7 | Админ-панель (на компьютере — боковое меню и таблицы) | ✅ |
| 8 | Публичный каталог (`/shop`) и заказы с сайта | ✅ |
| 9 | Оплата: наличные, карта, перевод, в долг/рассрочка | ✅ |
| 10 | Таджикский язык интерфейса | ✅ (нужна вычитка носителем) |

### Адреса

* `https://домен/` — для гостей открывается каталог магазина (`/shop`);
* `https://домен/login` — вход для сотрудников (иконка на «Домой» ведёт сюда).

### Языки

Русский и таджикский, переключатель — на экране входа, в профиле и в шапке сайта.
Строки — `frontend/src/i18n/ru.ts` и `tg.ts`; компилятор не даст собрать приложение,
если в `tg.ts` не хватает строки. Перевод таджикского сделан без носителя языка —
его стоит вычитать. По-русски остаются: тексты уведомлений с сервера (заголовки
переводятся), файлы Excel/PDF, данные (названия товаров, имена).

## Структура

```
backend/            FastAPI
  app/models.py       вся схема БД (раздел 6 ТЗ), деньги — целые дирамы (*_minor)
  app/permissions.py  права и роли (раздел 3 ТЗ) — единственное место, где они заданы
  app/deps.py         проверка прав на каждом запросе: Depends(require(P.X))
  app/routers/        API: auth (вход, токены), users (сотрудники, журнал)
  alembic/            миграции
  tests/              pytest (на отдельной БД shop_test)
frontend/           React PWA
  src/styles/tokens.css  дизайн-система, стиль A «Графит»: цвета, шрифты, отступы, светлая/тёмная тема
  src/i18n/              переводы: ru.ts (основной), tg.ts (таджикский, этап 10)
  src/api/client.ts      HTTP-клиент с автообновлением токена
deploy/             Caddy (HTTPS), Dockerfile сайта, бэкап
docker-compose.yml  продакшен-стек
```

## Локальный запуск (разработка)

Нужны Python 3.12+, Node 22, PostgreSQL 16.

```bash
# БД
createuser -s shop && psql -c "ALTER USER shop PASSWORD 'shop'"
createdb -O shop shop && createdb -O shop shop_test

# API
cd backend
python -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
cp .env.example .env
.venv/bin/alembic upgrade head
.venv/bin/python -m app.seed create-user owner "Имя владельца" owner   # спросит пароль
.venv/bin/uvicorn app.main:app --reload --port 8000

# Клиент (в другом терминале)
cd frontend && npm install && npm run dev        # http://localhost:5173
```

### Проверка с iPhone в локальной сети

Safari даёт камеру только по HTTPS, поэтому:

```bash
cd frontend && HTTPS=1 npm run dev
```

Откройте на iPhone `https://<IP-компьютера>:5173`, примите предупреждение о сертификате,
затем «Поделиться → На экран „Домой“».

## Тесты и проверки

```bash
cd backend  && .venv/bin/python -m pytest && .venv/bin/ruff check app tests && .venv/bin/alembic check
cd frontend && npx tsc -b && npm run lint && npx vitest run && npm run build
```

## Новый магазин на этом шаблоне

Настройки магазина — `frontend/src/brand.ts`, пошагово — [docs/TEMPLATE.md](docs/TEMPLATE.md).

## Продакшен (VPS)

Ubuntu 22.04/24.04, 2 ядра, 2–4 ГБ памяти. A-записи `@` и `www` домена указывают на IP сервера.
На сервере под `root` — одна команда:

```bash
curl -fsSL https://raw.githubusercontent.com/abukosimov37-crypto/business/main/deploy/install.sh | bash -s -- nyxostore.com
```

Скрипт ставит Docker, включает firewall (SSH, 80, 443), скачивает код в `/opt/shop`,
генерирует пароли в `/opt/shop/.env`, запускает всё и спрашивает логин/пароль владельца.
Caddy сам получает HTTPS-сертификат Let's Encrypt. Повторный запуск безопасен.

* Обновление: `bash /opt/shop/deploy/update.sh` (сначала делает бэкап).
* Автообновление из GitHub (включается один раз:
  `cd /opt/shop && git pull && bash deploy/autodeploy-setup.sh`): сервер каждые 3 минуты
  проверяет ветку `main` и сам обновляется. Журнал: `tail -n 50 /var/log/shop-autodeploy.log`,
  текущая версия: `https://домен/api/health`. Выключить: `rm /etc/cron.d/shop-autodeploy`.
* Журнал ошибок: `cd /opt/shop && docker compose logs --tail=100 api`.
* Бэкап: каждый день в 03:30 по Душанбе. На сервере — база 14 дней, фото 7 дней.
  Переезд на новый сервер: `install.sh` (с `SHOP_NO_OWNER=1`), затем
  `bash /opt/shop/deploy/restore.sh` — база и фото из Google Диска.
  В облако (Google Диск): `bash /opt/shop/deploy/backup-setup.sh` — база за 30 дней,
  фото докачиваются по мере появления и не удаляются из облака. Статус последнего
  бэкапа: `docker compose exec backup cat /backups/STATUS.txt`.
* Восстановление: `pg_restore -h db -U shop -d shop --clean db_<дата>.dump`.

## Роли

| Роль | Код | Права |
|---|---|---|
| Продавец | seller | сканер, продажа (наличные/карта/перевод), товары и остатки |
| Менеджер | manager | + себестоимость, товары, цены, приход, отмена продаж, заказы, отчёты по продажам, продажа в долг, приём платежей по долгам |
| Бухгалтер | accountant | сканер (просмотр), себестоимость, отчёты, финансы, расходы, долги и платежи по ним, выгрузка; не меняет товары и цены |
| Владелец | owner | всё + сотрудники и журнал действий |

Права меняются в `backend/app/permissions.py`; при старте сервера (`python -m app.seed`)
БД синхронизируется, изменение пишется в журнал.
