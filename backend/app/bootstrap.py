"""Create local demonstration identities once, before model training."""

from .auth import seed_accounts
from .store import Config, connection


def main():
    from pathlib import Path

    config = Config.environment()
    config.home.mkdir(parents=True, exist_ok=True)
    with connection(config.db) as db:
        db.executescript(Path(__file__).with_name("schema.sql").read_text())
    seed_accounts(config)
    if config.demo:
        print("Private demo credentials:", config.private / "DEMO_CREDENTIALS.md")


if __name__ == "__main__":
    main()
