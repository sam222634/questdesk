import json
import psycopg
from fastapi.testclient import TestClient
from app.config import settings
from app.database import get_db_connection
from app.main import app


def test_pg_notify_emite_contrato_semantico_sin_ids_internos(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "bitacoras_dir", tmp_path)
    monkeypatch.setattr(settings, "questdesk_mode", "enterprise")
    created_codes = []

    with get_db_connection() as conn, conn.cursor() as cur:
        cur.execute("SELECT next_seq FROM ticket_queues WHERE slug = 'dev'")
        prev_dev_seq = cur.fetchone()["next_seq"]

    events = []
    try:
        with psycopg.connect(settings.database_url, autocommit=True) as listen_conn:
            listen_conn.execute("LISTEN ticket_events")
            with TestClient(app) as client:
                uuid_a = client.get(
                    "/api/v1/auth/me", headers={"X-API-Key": "key-agente-a"}
                ).json()["user_uuid"]

                res_create = client.post(
                    "/api/v1/tickets",
                    headers={"X-API-Key": "questdesk-local-dev-key"},
                    json={
                        "title": "Prueba evento pg_notify",
                        "description": "Verificar contrato de evento",
                        "queue_slug": "dev",
                        "priority_name": "HIGH",
                        "estimated_points": 2,
                        "assignee_uuid": uuid_a,
                    },
                )
                assert res_create.status_code == 201
                code = res_create.json()["ticket_code"]
                created_codes.append(code)

                res_status = client.patch(
                    f"/api/v1/tickets/{code}/status",
                    headers={"X-API-Key": "key-agente-a"},
                    json={"status_name": "IN_PROGRESS", "notes": "Activando foco"},
                )
                assert res_status.status_code == 200

            for notify in listen_conn.notifies(timeout=2.0):
                payload = json.loads(notify.payload)
                if payload.get("ticket_code") == code:
                    events.append(payload)
                    if len(events) >= 2:
                        break

        assert [e["event"] for e in events] == ["ticket.created", "ticket.status_changed"]
        for ev in events:
            for required_key in (
                "event",
                "ticket_code",
                "status_name",
                "is_closed",
                "queue_slug",
                "queue_name",
                "priority_name",
                "priority_weight",
                "assignee_uuid",
                "assignee_username",
                "estimated_points",
                "timestamp",
            ):
                assert required_key in ev
            for forbidden_key in ("ticket_id", "status_id", "queue_id", "priority_id", "assigned_user_id"):
                assert forbidden_key not in ev

        assert events[0]["status_name"] == "ASSIGNED"
        assert events[1]["status_name"] == "IN_PROGRESS"
        assert events[1]["assignee_username"] == "agente_a"
        assert events[1]["queue_slug"] == "dev"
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
