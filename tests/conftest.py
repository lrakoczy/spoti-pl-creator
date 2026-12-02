import warnings

from dotenv import load_dotenv

from spoti_pl_creator.paths import ENV_FILE

warnings.filterwarnings("ignore", message=".*SOCKS support.*")
load_dotenv(ENV_FILE)
