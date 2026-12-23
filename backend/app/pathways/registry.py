"""Dynamic registry for migration pathways."""

from __future__ import annotations

from backend.app.core.exceptions import ConfigurationError
from backend.app.pathways.base import PathwayProfile


class PathwayRegistry:
    """Resolves (source_type, destination_type) to a PathwayProfile."""

    def __init__(self) -> None:
        self._pathways: dict[tuple[str, str], PathwayProfile] = {}

    def register(self, profile: PathwayProfile) -> None:
        key = (profile.source_type.lower(), profile.destination_type.lower())
        self._pathways[key] = profile

    def get(self, source_type: str, destination_type: str) -> PathwayProfile:
        key = (source_type.lower(), destination_type.lower())
        if key not in self._pathways:
            available = [f"{s} -> {d}" for s, d in sorted(self._pathways)]
            raise ConfigurationError(
                f"No pathway registered for '{source_type} -> {destination_type}'. "
                f"Available pathways: {available}"
            )
        return self._pathways[key]

    def list_pathways(self) -> list[dict[str, str]]:
        return [
            {
                "pathway_id": p.pathway_id,
                "source_type": p.source_type,
                "destination_type": p.destination_type,
                "source_dialect": p.source_dialect,
                "target_dialect": p.target_dialect,
            }
            for p in self._pathways.values()
        ]


_pathway_registry = PathwayRegistry()


def get_pathway_registry() -> PathwayRegistry:
    from backend.app.pathways.databricks_to_databricks.profile import DatabricksToDatabricksProfile
    from backend.app.pathways.databricks_to_snowflake.profile import DatabricksToSnowflakeProfile
    from backend.app.pathways.snowflake_to_databricks.profile import SnowflakeToDatabricksProfile
    from backend.app.pathways.snowflake_to_snowflake.profile import SnowflakeToSnowflakeProfile

    existing = {p["pathway_id"] for p in _pathway_registry.list_pathways()}
    if "snowflake_to_databricks" not in existing:
        _pathway_registry.register(SnowflakeToDatabricksProfile())
    if "databricks_to_snowflake" not in existing:
        _pathway_registry.register(DatabricksToSnowflakeProfile())
    if "databricks_to_databricks" not in existing:
        _pathway_registry.register(DatabricksToDatabricksProfile())
    if "snowflake_to_snowflake" not in existing:
        _pathway_registry.register(SnowflakeToSnowflakeProfile())
    return _pathway_registry
