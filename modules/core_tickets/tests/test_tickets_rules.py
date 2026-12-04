from fastapi.testclient import TestClient
from app.config import settings
from app.database import get_db_connection
from app.main import app


def _headers(api_key: str) -> dict:
    return {"X-API-Key": api_key}


def _uuid_of(client: TestClient, api_key: str) -> str:
    res = client.get("/api/v1/auth/me", headers=_headers(api_key))
    assert res.status_code == 200
    return res.json()["user_uuid"]


def test_reglas_empresa_delegacion_solo_lectura_y_summary(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "bitacoras_dir", tmp_path)
    monkeypatch.setattr(settings, "questdesk_mode", "enterprise")
    created_codes = []
    with get_db_connection() as conn, conn.cursor() as cur:
        cur.execute("SELECT next_seq FROM ticket_queues WHERE slug = 'dev'")
        prev_dev_seq = cur.fetchone()["next_seq"]

    try:
        with TestClient(app) as client:
            assert client.get("/api/v1/tickets").status_code == 401

            uuid_a = _uuid_of(client, "key-agente-a")
            uuid_b = _uuid_of(client, "key-agente-b")
            uuid_ext = _uuid_of(client, "key-agente-ext")

            # AGENT sin subordinados no puede crear
            res = client.post(
                "/api/v1/tickets",
                headers=_headers("key-agente-b"),
                json={
                    "title": "Autoticket prohibido",
                    "description": "Debe fallar",
                    "queue_slug": "dev",
                    "priority_name": "LOW",
                    "estimated_points": 1,
                },
            )
            assert res.status_code == 403
            assert res.json()["failed_step"] == "check_self_assignment"

            # SUPERVISOR no puede autoasignarse en modo empresa
            res = client.post(
                "/api/v1/tickets",
                headers=_headers("key-agente-a"),
                json={
                    "title": "Autoasignación supervisor",
                    "description": "Debe fallar",
                    "queue_slug": "dev",
                    "priority_name": "LOW",
                    "estimated_points": 1,
                    "assignee_uuid": uuid_a,
                },
            )
            assert res.status_code == 403
            assert res.json()["failed_step"] == "check_self_assignment"

            # ADMIN crea ticket asignado a agente_a -> nace en ASSIGNED
            res = client.post(
                "/api/v1/tickets",
                headers=_headers("questdesk-local-dev-key"),
                json={
                    "title": "Prueba integral pytest",
                    "description": "Validar reglas de negocio",
                    "queue_slug": "dev",
                    "priority_name": "HIGH",
                    "estimated_points": 3,
                    "assignee_uuid": uuid_a,
                },
            )
            assert res.status_code == 201
            code = res.json()["ticket_code"]
            created_codes.append(code)
            assert res.json()["status_name"] == "ASSIGNED"

            # agente_a delega a agente_b
            res = client.patch(
                f"/api/v1/tickets/{code}/assign",
                headers=_headers("key-agente-a"),
                json={"target_user_uuid": uuid_b, "notes": "Delegación de prueba"},
            )
            assert res.status_code == 200

            # agente_a conserva lectura pero queda bloqueado para escritura
            detail_a = client.get(f"/api/v1/tickets/{code}", headers=_headers("key-agente-a"))
            assert detail_a.status_code == 200
            assert detail_a.json()["can_edit"] is False

            for method, path, body in (
                ("PATCH", f"/api/v1/tickets/{code}/status", {"status_name": "RESOLVED"}),
                ("PATCH", f"/api/v1/tickets/{code}/priority", {"priority_name": "CRITICAL"}),
                ("POST", f"/api/v1/tickets/{code}/work-logs", {"notes": "Intento"}),
                ("PUT", f"/api/v1/tickets/{code}/bitacora/sections/causa_raiz", {"content": "x", "mode": "replace"}),
                ("PATCH", f"/api/v1/tickets/{code}/assign", {"target_user_uuid": uuid_a}),
            ):
                blocked = client.request(method, path, headers=_headers("key-agente-a"), json=body)
                assert blocked.status_code == 403
                assert blocked.json()["failed_step"] == "fn_assert_ticket_write"

            # agente_b cambia la prioridad a CRITICAL y queda auditoria old->new
            prio_res = client.patch(
                f"/api/v1/tickets/{code}/priority",
                headers=_headers("key-agente-b"),
                json={"priority_name": "CRITICAL", "notes": "Escalamiento de impacto"},
            )
            assert prio_res.status_code == 200
            assert prio_res.json()["previous_priority"] == "HIGH"
            assert prio_res.json()["new_priority"] == "CRITICAL"
            detail_prio = client.get(f"/api/v1/tickets/{code}", headers=_headers("key-agente-b")).json()
            assert detail_prio["priority_name"] == "CRITICAL"
            assert any(
                a["action"] == "PRIORITY_CHANGED"
                and a["old_value"] == {"priority": "HIGH"}
                and a["new_value"].get("priority") == "CRITICAL"
                for a in detail_prio["audit_logs"]
            )

            # agente_b no puede asignar a un usuario externo
            bad_assign = client.patch(
                f"/api/v1/tickets/{code}/assign",
                headers=_headers("key-agente-b"),
                json={"target_user_uuid": uuid_ext},
            )
            assert bad_assign.status_code == 403
            assert bad_assign.json()["failed_step"] == "check_delegation_hierarchy"

            # agente_b devuelve el ticket a agente_a (quien se lo delegó)
            ret = client.patch(
                f"/api/v1/tickets/{code}/assign",
                headers=_headers("key-agente-b"),
                json={"target_user_uuid": uuid_a, "notes": "Devuelto para revisión"},
            )
            assert ret.status_code == 200

            # agente_a resuelve el ticket
            before_summary = client.get("/api/v1/tickets/summary", headers=_headers("key-agente-a")).json()
            res_done = client.patch(
                f"/api/v1/tickets/{code}/status",
                headers=_headers("key-agente-a"),
                json={"status_name": "RESOLVED", "notes": "Listo"},
            )
            assert res_done.status_code == 200

            # No se puede asignar ni cambiar prioridad a un ticket resuelto
            closed_assign = client.patch(
                f"/api/v1/tickets/{code}/assign",
                headers=_headers("key-agente-a"),
                json={"target_user_uuid": uuid_b},
            )
            assert closed_assign.status_code == 400
            assert closed_assign.json()["failed_step"] == "fn_mark_ticket_assigned"

            closed_prio = client.patch(
                f"/api/v1/tickets/{code}/priority",
                headers=_headers("key-agente-a"),
                json={"priority_name": "LOW"},
            )
            assert closed_prio.status_code == 400

            # /tickets/summary refleja el resuelto y devuelve los 4 niveles de prioridad ordenados
            after_summary = client.get("/api/v1/tickets/summary", headers=_headers("key-agente-a")).json()
            assert after_summary["count_resolved"] == before_summary["count_resolved"] + 1
            assert [p["priority_name"] for p in after_summary["by_priority"]] == ["CRITICAL", "HIGH", "MEDIUM", "LOW"]
            open_codes = [t["ticket_code"] for t in client.get("/api/v1/tickets?include_closed=false", headers=_headers("key-agente-a")).json()]
            assert code not in open_codes
    finally:
        if created_codes:
            with get_db_connection() as conn:
                with conn.transaction():
                    with conn.cursor() as cur:
                        cur.execute("DELETE FROM tickets WHERE ticket_code = ANY(%s)", (created_codes,))
                        cur.execute(
                            "UPDATE ticket_queues SET next_seq = %s WHERE slug = 'dev' AND next_seq = %s",
                            (prev_dev_seq, prev_dev_seq + len(created_codes)),
                        )
