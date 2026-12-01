import os
import httpx
from fastapi.testclient import TestClient
from app.database import get_db_connection
from app.main import app


WEB_UI_URL = os.environ.get("WEB_UI_URL", "http://web-ui:8080")


def _headers(api_key: str) -> dict:
    return {"X-API-Key": api_key}


def test_auth_argon2id_bloqueo_3_5min_3_reset_nfc_y_anti_inyeccion():
    test_username = "pytest_auth_3b"
    created_codes = []

    try:
        with TestClient(app) as client:
            # 1. ADMIN crea usuario de prueba
            res_u = client.post(
                "/api/v1/users",
                headers=_headers("questdesk-local-dev-key"),
                json={
                    "username": test_username,
                    "display_name": "Usuario Auth 3B",
                    "email": "auth3b@empresa.local",
                    "role": "AGENT",
                    "device_label": "pc_auth3b",
                },
            )
            assert res_u.status_code == 201
            u_data = res_u.json()
            u_uuid = u_data["user_uuid"]
            u_key = u_data["initial_api_key"]

            # 2. Definir contraseña Argon2id por primera vez y probar login
            res_cp = client.post(
                "/api/v1/auth/change-password",
                headers=_headers(u_key),
                json={"new_password": "ClaveSegura#2026"},
            )
            assert res_cp.status_code == 200

            login_ok = client.post(
                "/api/v1/auth/login-password",
                json={"username": test_username, "password": "ClaveSegura#2026"},
            )
            assert login_ok.status_code == 200
            sess_key = login_ok.json()["session_api_key"]
            assert client.get("/api/v1/auth/me", headers=_headers(sess_key)).status_code == 200

            # Logout revoca session_api_key
            assert client.post("/api/v1/auth/logout", headers=_headers(sess_key)).status_code == 200
            assert client.get("/api/v1/auth/me", headers=_headers(sess_key)).status_code == 401

            # 3. Política de bloqueo: 3 intentos -> espera 5 min (429) -> 3 intentos -> bloqueo (423)
            for _ in range(2):
                r = client.post(
                    "/api/v1/auth/login-password",
                    json={"username": test_username, "password": "MalPassword"},
                )
                assert r.status_code == 401

            r3 = client.post(
                "/api/v1/auth/login-password",
                json={"username": test_username, "password": "MalPassword"},
            )
            assert r3.status_code == 429
            assert r3.json()["failed_step"] == "cooldown_active"

            # Durante los 5 minutos, incluso con clave correcta rechaza en 429 sin gastar Argon2id
            r_during = client.post(
                "/api/v1/auth/login-password",
                json={"username": test_username, "password": "ClaveSegura#2026"},
            )
            assert r_during.status_code == 429

            # Simular vencimiento de los 5 minutos en BD
            with get_db_connection() as conn:
                with conn.transaction():
                    with conn.cursor() as cur:
                        cur.execute(
                            "UPDATE user_passwords SET locked_until = NOW() - INTERVAL '1 second' "
                            "WHERE user_id = (SELECT id FROM users WHERE username = %s)",
                            (test_username,),
                        )

            r4 = client.post(
                "/api/v1/auth/login-password",
                json={"username": test_username, "password": "MalPassword"},
            )
            assert r4.status_code == 401
            assert "2 intento" in r4.json()["detail"]

            r5 = client.post(
                "/api/v1/auth/login-password",
                json={"username": test_username, "password": "MalPassword"},
            )
            assert r5.status_code == 401
            assert "1 intento" in r5.json()["detail"]

            r6 = client.post(
                "/api/v1/auth/login-password",
                json={"username": test_username, "password": "MalPassword"},
            )
            assert r6.status_code == 423
            assert r6.json()["failed_step"] == "account_locked"

            # Bloqueo activo impide entrar aunque envíe clave correcta
            assert client.post(
                "/api/v1/auth/login-password",
                json={"username": test_username, "password": "ClaveSegura#2026"},
            ).status_code == 423

            # Empleado sin ADMIN no puede desbloquear
            assert client.post(
                f"/api/v1/users/{u_uuid}/unlock",
                headers=_headers("key-agente-a"),
            ).status_code == 403

            # ADMIN desbloquea la cuenta -> login vuelve a funcionar
            unlock_res = client.post(
                f"/api/v1/users/{u_uuid}/unlock",
                headers=_headers("questdesk-local-dev-key"),
            )
            assert unlock_res.status_code == 200
            assert unlock_res.json()["is_locked"] is False

            assert client.post(
                "/api/v1/auth/login-password",
                json={"username": test_username, "password": "ClaveSegura#2026"},
            ).status_code == 200

            # 4. Recuperación por token temporal (un solo uso)
            tok_res = client.post(
                f"/api/v1/users/{u_uuid}/password-reset-token",
                headers=_headers("questdesk-local-dev-key"),
            )
            assert tok_res.status_code == 201
            reset_token = tok_res.json()["reset_token"]

            conf_res = client.post(
                "/api/v1/auth/password-reset/confirm",
                json={"token": reset_token, "new_password": "NuevaClave#2026"},
            )
            assert conf_res.status_code == 200
            # Reutilizar mismo token falla
            assert client.post(
                "/api/v1/auth/password-reset/confirm",
                json={"token": reset_token, "new_password": "OtraClave#2026"},
            ).status_code == 400

            assert client.post(
                "/api/v1/auth/login-password",
                json={"username": test_username, "password": "NuevaClave#2026"},
            ).status_code == 200

            # 5. NFC + PIN y proxy PHP sin exponer session_api_key
            nfc_res = client.post(
                f"/api/v1/users/{u_uuid}/nfc-cards",
                headers=_headers("questdesk-local-dev-key"),
                json={"card_label": "llavero_test", "pin": "4829"},
            )
            assert nfc_res.status_code == 201
            nfc_card = nfc_res.json()

            assert client.post(
                "/api/v1/auth/login-nfc",
                json={"nfc_token": nfc_card["nfc_token"], "pin": "0000"},
            ).status_code == 401

            with httpx.Client(base_url=WEB_UI_URL, timeout=10.0) as web:
                p_res = web.post(
                    "/?auth=login-password",
                    headers={"X-Requested-With": "fetch"},
                    json={"username": test_username, "password": "NuevaClave#2026"},
                )
                assert p_res.status_code == 200
                assert "session_api_key" not in p_res.json()
                assert p_res.json()["user"]["username"] == test_username
                assert web.post("/?auth=logout", headers={"X-Requested-With": "fetch"}).status_code == 200

                n_res = web.post(
                    "/?auth=login-nfc",
                    headers={"X-Requested-With": "fetch"},
                    json={"nfc_token": nfc_card["nfc_token"], "pin": "4829"},
                )
                assert n_res.status_code == 200
                assert "session_api_key" not in n_res.json()
                assert web.post("/?auth=logout", headers={"X-Requested-With": "fetch"}).status_code == 200

            # Revocar tarjeta NFC bloquea el acceso
            assert client.delete(
                f"/api/v1/users/{u_uuid}/nfc-cards/{nfc_card['id']}",
                headers=_headers("questdesk-local-dev-key"),
            ).status_code == 200
            assert client.post(
                "/api/v1/auth/login-nfc",
                json={"nfc_token": nfc_card["nfc_token"], "pin": "4829"},
            ).status_code == 401

            # 6. Anti-inyección SQLi y XSS en campos de entrada
            assert client.post(
                "/api/v1/auth/login-password",
                json={"username": "admin' OR '1'='1'--", "password": "x"},
            ).status_code == 422

            xss_user = client.post(
                "/api/v1/users",
                headers=_headers("questdesk-local-dev-key"),
                json={
                    "username": "xss_probe",
                    "display_name": "<script>alert(1)</script>",
                    "role": "AGENT",
                },
            )
            assert xss_user.status_code == 422

            xss_ticket = client.post(
                "/api/v1/tickets",
                headers=_headers("questdesk-local-dev-key"),
                json={
                    "title": "<img src=x onerror=alert(1)>",
                    "description": "Prueba XSS",
                    "queue_slug": "dev",
                    "assignee_uuid": u_uuid,
                },
            )
            assert xss_ticket.status_code == 422
    finally:
        with get_db_connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    if created_codes:
                        cur.execute("DELETE FROM tickets WHERE ticket_code = ANY(%s)", (created_codes,))
                    cur.execute("DELETE FROM users WHERE username = %s", (test_username,))
