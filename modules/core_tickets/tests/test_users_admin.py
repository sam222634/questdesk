from fastapi.testclient import TestClient
from app.database import get_db_connection
from app.main import app


def _headers(api_key: str) -> dict:
    return {"X-API-Key": api_key}


def test_crud_usuarios_llaves_y_solicitudes_de_baja():
    test_usernames = ["pytest_gestor_3a", "pytest_agent_3a"]

    try:
        with TestClient(app) as client:
            # AGENT normal no tiene acceso a /api/v1/users
            denied = client.get("/api/v1/users", headers=_headers("key-agente-b"))
            assert denied.status_code == 403
            assert denied.json()["failed_step"] == "check_user_admin_permission"

            # ADMIN crea un SUPERVISOR con permiso de gestión (can_manage_users=True)
            res_gestor = client.post(
                "/api/v1/users",
                headers=_headers("questdesk-local-dev-key"),
                json={
                    "username": "pytest_gestor_3a",
                    "display_name": "Gestor Prueba 3A",
                    "email": "gestor3a@empresa.local",
                    "role": "SUPERVISOR",
                    "can_manage_users": True,
                    "device_label": "pc_gestor",
                },
            )
            assert res_gestor.status_code == 201
            gestor_data = res_gestor.json()
            gestor_key = gestor_data["initial_api_key"]
            assert gestor_key.startswith("qd_")

            # La llave inicial autentica con can_manage_users=True
            me_gestor = client.get("/api/v1/auth/me", headers=_headers(gestor_key))
            assert me_gestor.status_code == 200
            assert me_gestor.json()["can_manage_users"] is True

            # El gestor crea un AGENT subordinado
            res_agent = client.post(
                "/api/v1/users",
                headers=_headers(gestor_key),
                json={
                    "username": "pytest_agent_3a",
                    "display_name": "Agente Prueba 3A",
                    "role": "AGENT",
                    "manager_uuid": gestor_data["user_uuid"],
                    "device_label": "pc_agente",
                },
            )
            assert res_agent.status_code == 201
            agent_data = res_agent.json()
            agent_uuid = agent_data["user_uuid"]
            agent_key_1 = agent_data["initial_api_key"]

            # El gestor genera una segunda API key para el AGENT, la prueba y la revoca
            res_key2 = client.post(
                f"/api/v1/users/{agent_uuid}/keys",
                headers=_headers(gestor_key),
                json={"device_label": "movil_agente"},
            )
            assert res_key2.status_code == 201
            key2_data = res_key2.json()
            assert client.get("/api/v1/auth/me", headers=_headers(key2_data["api_key"])).status_code == 200

            revoke_res = client.delete(
                f"/api/v1/users/{agent_uuid}/keys/{key2_data['id']}",
                headers=_headers(gestor_key),
            )
            assert revoke_res.status_code == 200
            assert client.get("/api/v1/auth/me", headers=_headers(key2_data["api_key"])).status_code == 401

            # Restricciones del gestor no-ADMIN: no puede promover a ADMIN ni borrar directo
            esc = client.patch(
                f"/api/v1/users/{agent_uuid}",
                headers=_headers(gestor_key),
                json={"role": "ADMIN"},
            )
            assert esc.status_code == 403
            assert esc.json()["failed_step"] == "check_privilege_escalation"

            direct_del = client.delete(f"/api/v1/users/{agent_uuid}", headers=_headers(gestor_key))
            assert direct_del.status_code == 403
            assert direct_del.json()["failed_step"] == "check_admin_only"

            admin_me = client.get("/api/v1/auth/me", headers=_headers("questdesk-local-dev-key")).json()
            req_admin_del = client.post(
                f"/api/v1/users/{admin_me['user_uuid']}/deletion-requests",
                headers=_headers(gestor_key),
                json={"reason": "Intento inválido sobre administrador"},
            )
            assert req_admin_del.status_code == 403

            # El gestor crea solicitud de baja válida para el AGENT
            del_req = client.post(
                f"/api/v1/users/{agent_uuid}/deletion-requests",
                headers=_headers(gestor_key),
                json={"reason": "Fin de proyecto del colaborador"},
            )
            assert del_req.status_code == 201
            req_uuid = del_req.json()["request_uuid"]
            assert del_req.json()["status"] == "PENDING"

            # Un gestor no puede aprobar su propia solicitud
            self_approve = client.patch(
                f"/api/v1/users/deletion-requests/{req_uuid}",
                headers=_headers(gestor_key),
                json={"decision": "APPROVED"},
            )
            assert self_approve.status_code == 403

            # ADMIN aprueba la baja -> usuario inactivo y todas sus llaves revocadas
            approve_res = client.patch(
                f"/api/v1/users/deletion-requests/{req_uuid}",
                headers=_headers("questdesk-local-dev-key"),
                json={"decision": "APPROVED", "review_notes": "Confirmado por administración"},
            )
            assert approve_res.status_code == 200
            assert approve_res.json()["status"] == "APPROVED"

            assert client.get("/api/v1/auth/me", headers=_headers(agent_key_1)).status_code == 401
            users_list = client.get("/api/v1/users", headers=_headers("questdesk-local-dev-key")).json()
            agent_row = next(u for u in users_list if u["user_uuid"] == agent_uuid)
            assert agent_row["is_active"] is False
    finally:
        with get_db_connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        DELETE FROM user_deletion_requests
                        WHERE requested_by_user_id IN (SELECT id FROM users WHERE username = ANY(%s))
                           OR reviewed_by_user_id IN (SELECT id FROM users WHERE username = ANY(%s))
                           OR target_user_id IN (SELECT id FROM users WHERE username = ANY(%s))
                        """,
                        (test_usernames, test_usernames, test_usernames),
                    )
                    cur.execute("DELETE FROM users WHERE username = ANY(%s)", (test_usernames,))
