from fastapi.testclient import TestClient
from app.database import get_db_connection
from app.main import app


def _headers(api_key: str) -> dict:
    return {"X-API-Key": api_key}


def test_nombres_separados_y_recuperacion_contextual_completa():
    test_username = "pytest_rec_4b1"

    try:
        with TestClient(app) as client:
            # 1. Alta con first_name + last_name sincroniza display_name y /auth/me devuelve email y nombre
            res_u = client.post(
                "/api/v1/users",
                headers=_headers("questdesk-local-dev-key"),
                json={
                    "username": test_username,
                    "first_name": "Lucía",
                    "last_name": "Mendoza",
                    "email": "lucia.mendoza@empresa.local",
                    "role": "AGENT",
                    "device_label": "pc_lucia",
                },
            )
            assert res_u.status_code == 201
            u_data = res_u.json()
            u_uuid = u_data["user_uuid"]
            assert u_data["first_name"] == "Lucía"
            assert u_data["last_name"] == "Mendoza"
            assert u_data["display_name"] == "Lucía Mendoza"

            me = client.get("/api/v1/auth/me", headers=_headers(u_data["initial_api_key"])).json()
            assert me["first_name"] == "Lucía"
            assert me["last_name"] == "Mendoza"
            assert me["email"] == "lucia.mendoza@empresa.local"

            # Emitir tarjeta NFC inicial para poder recuperar su PIN luego
            nfc_card = client.post(
                f"/api/v1/users/{u_uuid}/nfc-cards",
                headers=_headers("questdesk-local-dev-key"),
                json={"card_label": "llavero_lucia", "pin": "1234"},
            ).json()

            # 2. Recuperación de PASSWORD con validación y doble confirmación
            tok_pwd = client.post(
                f"/api/v1/users/{u_uuid}/password-reset-token",
                headers=_headers("questdesk-local-dev-key"),
                json={"credential_type": "PASSWORD"},
            ).json()["reset_token"]

            val_pwd = client.post("/api/v1/auth/recovery/validate", json={"token": tok_pwd})
            assert val_pwd.status_code == 200
            assert val_pwd.json()["credential_type"] == "PASSWORD"

            mismatch_pwd = client.post(
                "/api/v1/auth/recovery/confirm",
                json={"token": tok_pwd, "new_value": "ClaveUno#2026", "confirm_value": "ClaveDos#2026"},
            )
            assert mismatch_pwd.status_code == 400

            ok_pwd = client.post(
                "/api/v1/auth/recovery/confirm",
                json={"token": tok_pwd, "new_value": "ClaveFinal#2026", "confirm_value": "ClaveFinal#2026"},
            )
            assert ok_pwd.status_code == 200
            assert client.post(
                "/api/v1/auth/login-password",
                json={"username": test_username, "password": "ClaveFinal#2026"},
            ).status_code == 200

            # 3. Recuperación de NFC_PIN con doble confirmación
            tok_pin = client.post(
                f"/api/v1/users/{u_uuid}/password-reset-token",
                headers=_headers("questdesk-local-dev-key"),
                json={"credential_type": "NFC_PIN"},
            ).json()["reset_token"]

            assert client.post(
                "/api/v1/auth/recovery/confirm",
                json={"token": tok_pin, "new_value": "5678", "confirm_value": "9999"},
            ).status_code == 400

            assert client.post(
                "/api/v1/auth/recovery/confirm",
                json={"token": tok_pin, "new_value": "5678", "confirm_value": "5678"},
            ).status_code == 200

            assert client.post(
                "/api/v1/auth/login-nfc",
                json={"nfc_token": nfc_card["nfc_token"], "pin": "5678"},
            ).status_code == 200

            # 4. Recuperación de API_KEY emite nueva llave funcional
            tok_key = client.post(
                f"/api/v1/users/{u_uuid}/password-reset-token",
                headers=_headers("questdesk-local-dev-key"),
                json={"credential_type": "API_KEY"},
            ).json()["reset_token"]

            ok_key = client.post(
                "/api/v1/auth/recovery/confirm",
                json={"token": tok_key, "device_label": "laptop_recuperada"},
            )
            assert ok_key.status_code == 200
            new_api_key = ok_key.json()["new_api_key"]
            assert new_api_key.startswith("qd_")
            assert client.get("/api/v1/auth/me", headers=_headers(new_api_key)).status_code == 200

            # 5. Solicitud pública al ADMIN cuando no recuerda su correo
            adm_req = client.post(
                "/api/v1/auth/recovery/admin-request",
                json={
                    "first_name": "Lucía",
                    "last_name": "Mendoza",
                    "credential_type": "NFC_PIN",
                    "notes": "No recuerdo mi correo corporativo",
                },
            )
            assert adm_req.status_code == 201
            req_uuid = adm_req.json()["request_uuid"]

            # Un agente normal no puede leer las solicitudes de recuperación
            assert client.get("/api/v1/users/recovery-requests", headers=_headers("key-agente-b")).status_code == 403

            # ADMIN lista la solicitud con coincidencia automática de usuario y la resuelve
            reqs = client.get("/api/v1/users/recovery-requests", headers=_headers("questdesk-local-dev-key")).json()
            found = next(r for r in reqs if r["request_uuid"] == req_uuid)
            assert found["matched_username"] == test_username
            assert found["status"] == "PENDING"

            dec = client.patch(
                f"/api/v1/users/recovery-requests/{req_uuid}",
                headers=_headers("questdesk-local-dev-key"),
                json={"decision": "RESOLVED", "review_notes": "Token entregado por canal interno"},
            )
            assert dec.status_code == 200
            assert dec.json()["status"] == "RESOLVED"
    finally:
        with get_db_connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        "DELETE FROM credential_recovery_requests WHERE requested_first_name = 'Lucía' AND requested_last_name = 'Mendoza'"
                    )
                    cur.execute("DELETE FROM users WHERE username = %s", (test_username,))


def test_legacy_password_reset_rejects_non_password_token():
    test_username = "pytest_nfc_isolation"

    try:
        with TestClient(app) as client:
            res_u = client.post(
                "/api/v1/users",
                headers=_headers("questdesk-local-dev-key"),
                json={
                    "username": test_username,
                    "first_name": "Marco",
                    "last_name": "Solis",
                    "email": "marco.solis@empresa.local",
                    "role": "AGENT",
                    "device_label": "pc_marco",
                },
            )
            assert res_u.status_code == 201
            u_uuid = res_u.json()["user_uuid"]

            tok_nfc = client.post(
                f"/api/v1/users/{u_uuid}/password-reset-token",
                headers=_headers("questdesk-local-dev-key"),
                json={"credential_type": "NFC_PIN"},
            ).json()["reset_token"]

            res_legacy = client.post(
                "/api/v1/auth/password-reset/confirm",
                json={"token": tok_nfc, "new_password": "IntentoCrossType#2026"},
            )
            assert res_legacy.status_code == 400
    finally:
        with get_db_connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute("DELETE FROM users WHERE username = %s", (test_username,))


def test_admin_recovery_request_deduplicates_pending():
    payload = {
        "first_name": "Elena",
        "last_name": "Rivas",
        "credential_type": "PASSWORD",
        "notes": "Olvidé mi correo institucional",
    }
    try:
        with TestClient(app) as client:
            first = client.post("/api/v1/auth/recovery/admin-request", json=payload)
            second = client.post("/api/v1/auth/recovery/admin-request", json=payload)

            assert first.status_code == 201
            assert second.status_code == 201
            assert first.json()["request_uuid"] == second.json()["request_uuid"]

            with get_db_connection() as conn, conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT COUNT(*)::INT AS total
                    FROM credential_recovery_requests
                    WHERE LOWER(requested_first_name) = 'elena'
                      AND LOWER(requested_last_name) = 'rivas'
                      AND status = 'PENDING'
                    """
                )
                assert cur.fetchone()["total"] == 1
    finally:
        with get_db_connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        "DELETE FROM credential_recovery_requests WHERE requested_first_name = 'Elena' AND requested_last_name = 'Rivas'"
                    )
