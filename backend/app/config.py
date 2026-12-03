from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_prefix="SHOP_", extra="ignore")

    database_url: str = "postgresql+psycopg://shop:shop@localhost:5432/shop"
    # Версия кода (git-коммит) — ставит deploy/update.sh; видна в /api/health
    version: str = "dev"
    # ОБЯЗАТЕЛЬНО заменить в продакшене (длинная случайная строка)
    jwt_secret: str = "dev-secret-change-me-dev-secret-change-me"
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 30
    refresh_token_days: int = 30

    # Ограничение попыток входа
    login_max_failures: int = 5
    login_window_minutes: int = 15

    # Разрешённые источники для CORS (через запятую)
    cors_origins: str = "http://localhost:5173,https://localhost:5173"

    media_dir: str = "media"
    # Том с ночными бэкапами (только чтение) — статус виден в /api/health
    backup_dir: str = ""
    # Название магазина в push-уведомлениях (SHOP_BRAND в .env)
    brand: str = "NYXO"
    environment: str = "dev"  # dev | prod

    @property
    def cors_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
