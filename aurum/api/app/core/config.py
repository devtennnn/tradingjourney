"""Runtime settings. Every value comes from the environment (see aurum/.env.example); nothing secret is hard-coded."""
from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_prefix="AURUM_", extra="ignore")

    env: str = "development"                      # development | production
    supabase_url: str = ""                        # https://<project>.supabase.co  (same project as aromx.trade)
    supabase_jwt_secret: str = ""                 # optional: legacy HS256 secret; asymmetric keys are read from JWKS
    supabase_anon_key: str = ""                   # public key; lets the API ask Supabase Auth to check an HS256 token
    jwt_audience: str = "authenticated"
    database_url: str = ""                        # postgresql+psycopg://... (server-side role; never sent to the browser)
    redis_url: str = ""                           # optional in Phase 1; required once workers run (Phase 2+)
    cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:3000"])
    rate_limit_per_minute: int = 60               # per user (or per IP when anonymous)
    arom_candles_url: str = "https://aromx.trade"  # primary market data provider (its /api/candles endpoint)
    market_cache_s: int = 20

    @property
    def jwks_url(self) -> str:
        return self.supabase_url.rstrip("/") + "/auth/v1/.well-known/jwks.json"

    @property
    def jwt_issuer(self) -> str:
        return self.supabase_url.rstrip("/") + "/auth/v1"


@lru_cache
def get_settings() -> Settings:
    return Settings()
