"""Dynamic registry for pluggable source and destination connectors."""

from __future__ import annotations

from backend.app.connectors.base import DestinationConnector, SourceConnector
from backend.app.core.exceptions import ConfigurationError


class ConnectorRegistry:
    """Central registry mapping system names (e.g., 'snowflake') to connector classes."""

    def __init__(self) -> None:
        self._sources: dict[str, type[SourceConnector]] = {}
        self._destinations: dict[str, type[DestinationConnector]] = {}

    def register_source(self, name: str, cls: type[SourceConnector]) -> None:
        self._sources[name.lower()] = cls

    def register_destination(self, name: str, cls: type[DestinationConnector]) -> None:
        self._destinations[name.lower()] = cls

    def get_source(self, name: str) -> SourceConnector:
        key = name.lower()
        if key not in self._sources:
            raise ConfigurationError(
                f"No source connector registered for '{name}'. "
                f"Available sources: {sorted(self._sources)}"
            )
        return self._sources[key]()

    def get_destination(self, name: str) -> DestinationConnector:
        key = name.lower()
        if key not in self._destinations:
            raise ConfigurationError(
                f"No destination connector registered for '{name}'. "
                f"Available destinations: {sorted(self._destinations)}"
            )
        return self._destinations[key]()

    def list_registered(self) -> dict[str, list[str]]:
        return {
            "sources": sorted(self._sources.keys()),
            "destinations": sorted(self._destinations.keys()),
        }


_registry = ConnectorRegistry()


def get_connector_registry() -> ConnectorRegistry:
    """Return the global ConnectorRegistry with built-in connectors registered."""
    from backend.app.connectors.databricks.destination_connector import DatabricksDestinationConnector
    from backend.app.connectors.databricks.source_connector import DatabricksSourceConnector
    from backend.app.connectors.snowflake.destination_connector import SnowflakeDestinationConnector
    from backend.app.connectors.snowflake.source_connector import SnowflakeSourceConnector

    registered = _registry.list_registered()
    if "snowflake" not in registered["sources"]:
        _registry.register_source("snowflake", SnowflakeSourceConnector)
    if "databricks" not in registered["sources"]:
        _registry.register_source("databricks", DatabricksSourceConnector)
    if "databricks" not in registered["destinations"]:
        _registry.register_destination("databricks", DatabricksDestinationConnector)
    if "snowflake" not in registered["destinations"]:
        _registry.register_destination("snowflake", SnowflakeDestinationConnector)
    return _registry
