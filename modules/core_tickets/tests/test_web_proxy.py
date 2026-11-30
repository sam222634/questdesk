import os
import httpx


WEB_UI_URL = os.environ.get("WEB_UI_URL", "http://web-ui:8080")


def test_web_proxy_rutas_csrf_y_logout():
    with httpx.Client(base_url=WEB_UI_URL, timeout=10.0) as client:
        status_res = client.get("/?auth=status")
        assert status_res.status_code == 200
        assert status_res.json()["authenticated"] is False
        assert "no-store" in status_res.headers.get("cache-control", "")

        # Mutación sin X-Requested-With debe rechazarse
        csrf_res = client.post("/?auth=login", json={"api_key": "questdesk-local-dev-key"})
        assert csrf_res.status_code == 403
        assert csrf_res.json()["failed_step"] == "csrf_check"

        # Login correcto
        login_res = client.post(
            "/?auth=login",
            headers={"X-Requested-With": "fetch"},
            json={"api_key": "questdesk-local-dev-key"},
        )
        assert login_res.status_code == 200
        assert login_res.json()["ok"] is True

        # Endpoint de métricas permitido
        summary_res = client.get("/?api=/tickets/summary")
        assert summary_res.status_code == 200
        assert "count_resolved" in summary_res.json()

        # Rutas no autorizadas o sección fija bloqueadas por lista blanca PHP
        bad_section = client.put(
            "/?api=/tickets/DEV-0001/bitacora/sections/descripcion",
            headers={"X-Requested-With": "fetch"},
            json={"content": "x", "mode": "replace"},
        )
        assert bad_section.status_code == 400
        assert bad_section.json()["failed_step"] == "web_proxy"

        bad_route = client.get("/?api=/ruta-invalida")
        assert bad_route.status_code == 400
        assert bad_route.json()["failed_step"] == "web_proxy"

        # Logout invalida sesión
        logout_res = client.post("/?auth=logout", headers={"X-Requested-With": "fetch"})
        assert logout_res.status_code == 200
        post_status = client.get("/?auth=status")
        assert post_status.json()["authenticated"] is False
