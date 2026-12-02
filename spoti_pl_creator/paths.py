from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
SECRETS_DIR = PROJECT_ROOT / ".secrets"
WYBORCZA_STATE = SECRETS_DIR / "wyborcza_state.json"
SPOTIFY_CACHE = PROJECT_ROOT / ".cache-spotify"
ENV_FILE = PROJECT_ROOT / ".env"
