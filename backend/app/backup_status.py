"""Короткий статус ночного бэкапа для /api/health.

Контейнер backup пишет в общий том /backups файл STATUS.txt
(«2026-12-02_0330 ok gdrive:...», «... local-only», «... upload-failed»)
и копии базы db_<дата>.dump. Наружу отдаём только дату и результат —
без путей и названия облака.
"""

from pathlib import Path


def backup_status(backup_dir: str) -> dict | None:
    if not backup_dir:
        return None
    d = Path(backup_dir)
    dumps = sorted(d.glob("db_*.dump"))
    out: dict = {
        "dumps": len(dumps),
        "latest": dumps[-1].name.removeprefix("db_").removesuffix(".dump") if dumps else None,
        "cloud": None,
    }
    try:
        parts = (d / "STATUS.txt").read_text(encoding="utf-8").split()
    except OSError:
        return out
    if len(parts) >= 2:
        out["cloud"] = {"at": parts[0], "state": parts[1].rstrip(":")}
    return out
