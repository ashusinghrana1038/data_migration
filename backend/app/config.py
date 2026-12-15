"""Application configuration loaded from environment variables and YAML defaults."""

from __future__ import annotations

from functools import lru_cache
import os
from pathlib import Path
from typing import Any

import yaml
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BACKEND_ROOT.parent
CONFIGS_DIR = BACKEND_ROOT / "configs"


def _load_dotenv_into_environ(env_path: Path) -> None:
    """Populate os.environ with keys from .env (without overwriting existing env vars)."""
    if not env_path.exists():
        return
    for raw in env_path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        key = k.strip()
        val = v.strip()
        if key and val:
            os.environ.setdefault(key, val)


_load_dotenv_into_environ(BACKEND_ROOT / ".env")


def load_yaml(path: Path) -> dict[str, Any]:
    """Load a YAML file safely, returning an empty dict if missing."""
    if not path.exists():
        return {}
    with path.open("r", encoding="utf-8") as fh:
        return yaml.safe_load(fh) or {}


class Settings(BaseSettings):
    """Global platform settings."""

    model_config = SettingsConfigDict(
        env_prefix="DEP_",
        env_file=str(BACKEND_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "DEP Migrator Accelerator"
    app_version: str = "0.1.0"
    api_prefix: str = "/api/v1"
    debug: bool = False

    # PostgreSQL Control & Metadata Plane (explicit fields or full URL)
    database_url: str = Field(default="")
    pg_host: str = ""
    pg_port: int = 5432
    pg_db: str = ""
    pg_user: str = ""
    pg_password: str = ""
    db_echo: bool = False

    # Cloud Execution Plane defaults
    default_cloud: str = "azure"
    azure_key_vault_url: str = ""
    azure_storage_account: str = ""
    azure_storage_container: str = "migration-staging"
    azure_storage_account_key_ref: str = "env:ADLS_ACCOUNT_KEY"
    aws_region: str = "us-east-1"
    aws_s3_bucket: str = "migration-staging"

    # Default Snowflake connection (optional fallback when omitted in API payload)
    snowflake_account: str = ""
    snowflake_user: str = ""
    snowflake_warehouse: str = ""
    snowflake_role: str = ""
    snowflake_database: str = ""
    snowflake_password_ref: str = "env:SNOWFLAKE_PASSWORD"

    # Default Databricks connection
    databricks_host: str = ""
    databricks_token_ref: str = "env:DATABRICKS_TOKEN"
    databricks_catalog: str = "main"
    databricks_sql_warehouse_id: str = ""
    databricks_config_volume_path: str = ""

    # Loaded from configs/platform.yaml
    platform_defaults: dict[str, Any] = Field(
        default_factory=lambda: load_yaml(CONFIGS_DIR / "platform.yaml")
    )

    @property
    def effective_database_url(self) -> str:
        if self.database_url:
            return self.database_url
        if self.pg_host and self.pg_db and self.pg_user:
            return (
                f"postgresql+psycopg://{self.pg_user}:{self.pg_password}"
                f"@{self.pg_host}:{self.pg_port}/{self.pg_db}"
            )
        return f"sqlite:///{(BACKEND_ROOT / 'dep_migrator.db').as_posix()}"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached Settings instance."""
    return Settings()
