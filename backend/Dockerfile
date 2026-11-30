FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
# Шрифт с кириллицей для PDF лежит в backend/fonts (без apt — сборка не зависит от зеркал Debian)
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
RUN useradd -r -u 10001 app && mkdir -p /app/media && chown app:app /app/media
EXPOSE 8000
# entrypoint.sh: права на том с фото, затем от пользователя app — миграции и сервер.
# Прокси (Caddy) — единственный, кто видит API.
CMD ["/bin/sh", "/app/entrypoint.sh"]
