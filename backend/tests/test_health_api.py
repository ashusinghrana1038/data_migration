def test_health_endpoint_reports_component_checks(test_client):
    response = test_client.get("/api/v1/health")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["checks"]["control_plane"]["status"] == "ok"
    assert payload["checks"]["metadata_plane"]["status"] == "ok"
    assert payload["checks"]["execution_plane"]["status"] in {
        "configured",
        "not_configured",
    }
    assert payload["checks"]["execution_plane"]["cloud_target"]