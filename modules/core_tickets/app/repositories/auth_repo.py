from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
import logging
import re
import secrets
import smtplib
from typing import Any, Dict
import psycopg
from app.auth_crypto import hash_secret, sha256_hex, verify_secret
from app.config import settings
from app.database import get_db_connection
from app.repositories.base import RepositoryError, UnauthorizedError, ValidationError
from app.repositories.pg_errors import translate_pg_error
from app.schemas import (
    AuthenticatedUser,
    ChangePasswordRequest,
    NfcLoginRequest,
    PasswordLoginRequest,
    PasswordResetConfirm,
    PasswordResetRequest,
    RecoveryAdminRequestCreate,
    RecoveryConfirmRequest,
    RecoveryRequest,
    RecoveryValidateRequest,
)

logger = logging.getLogger("questdesk.auth")


def _assert_not_locked(row: Dict[str, Any]) -> None:
    if row["is_locked"]:
        raise RepositoryError(
            message="Acceso bloqueado por seguridad tras múltiples intentos fallidos. Solo un administrador puede desbloquear tu cuenta.",
            step="account_locked",
            status_code=423,
        )
    locked_until = row.get("locked_until")
    if locked_until is not None:
        now = datetime.now(timezone.utc)
        if locked_until > now:
            remaining = int((locked_until - now).total_seconds())
            mins, secs = divmod(max(1, remaining), 60)
            raise RepositoryError(
                message=(
                    f"Demasiados intentos fallidos. Espera {mins} min {secs} s antes de volver a intentar; "
                    "después solo tendrás 3 intentos más antes del bloqueo definitivo."
                ),
                step="cooldown_active",
                status_code=429,
            )


def _record_failed_attempt_and_raise(cur: psycopg.Cursor, table: str, key_col: str, key_val: int, conn: psycopg.Connection) -> None:
    cur.execute(
        f"""
        UPDATE {table}
        SET failed_attempts = failed_attempts + 1,
            locked_until = CASE WHEN failed_attempts + 1 = 3 THEN NOW() + INTERVAL '5 minutes' ELSE NULL END,
            is_locked = CASE WHEN failed_attempts + 1 >= 6 THEN TRUE ELSE is_locked END
        WHERE {key_col} = %s
        RETURNING failed_attempts
        """,
        (key_val,),
    )
    new_attempts = cur.fetchone()["failed_attempts"]
    conn.commit()

    if new_attempts == 3:
        raise RepositoryError(
            message=(
                "Has alcanzado 3 intentos fallidos. Espera 5 minutos antes de volver a intentar; "
                "después solo tendrás 3 intentos más antes del bloqueo definitivo."
            ),
            step="cooldown_active",
            status_code=429,
        )
    if new_attempts >= 6:
        raise RepositoryError(
            message="Acceso bloqueado por seguridad tras 6 intentos fallidos. Solo un administrador puede desbloquear tu cuenta.",
            step="account_locked",
            status_code=423,
        )
    if new_attempts in (4, 5):
        remaining = 6 - new_attempts
        raise UnauthorizedError(
            f"Credenciales inválidas. Te quedan {remaining} intento(s) antes del bloqueo definitivo.",
            step="authentication",
        )
    raise UnauthorizedError("Credenciales inválidas.", step="authentication")


def _issue_web_session(cur: psycopg.Cursor, user_id: int) -> str:
    raw_key = f"qd_sess_{secrets.token_urlsafe(32)}"
    cur.execute(
        """
        INSERT INTO user_credentials (user_id, device_label, api_key_hash)
        VALUES (%s, 'web_session', %s)
        """,
        (user_id, sha256_hex(raw_key)),
    )
    return raw_key


def _send_reset_email(recipient: str, raw_token: str, credential_type: str = "PASSWORD") -> None:
    if not settings.smtp_host.strip():
        return
    labels = {
        "PASSWORD": "contraseña",
        "NFC_PIN": "PIN de tarjeta NFC",
        "API_KEY": "API Key",
    }
    label = labels.get(credential_type, "credencial")
    recovery_url = f"{settings.public_base_url.rstrip('/')}/?recover_token={raw_token}"
    msg = EmailMessage()
    msg["Subject"] = f"QuestDesk — Recuperación de {label}"
    msg["From"] = settings.smtp_from
    msg["To"] = recipient
    msg.set_content(
        f"Se ha solicitado recuperar tu {label} en QuestDesk.\n\n"
        f"Abre este enlace (válido por {settings.reset_token_ttl_minutes} minutos):\n{recovery_url}\n\n"
        f"Token temporal:\n{raw_token}\n\n"
        f"Si no realizaste esta solicitud, ignora este mensaje."
    )
    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as smtp:
            if settings.smtp_use_tls:
                smtp.starttls()
            if settings.smtp_user:
                smtp.login(settings.smtp_user, settings.smtp_password)
            smtp.send_message(msg)
    except OSError as exc:
        logger.warning("No se pudo enviar correo de recuperación por SMTP: %s", exc)


class PostgresAuthRepository:
    def login_with_password(self, payload: PasswordLoginRequest) -> Dict[str, Any]:
        with get_db_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        u.id AS user_id,
                        u.user_uuid,
                        u.username,
                        u.first_name,
                        u.last_name,
                        u.display_name,
                        u.email,
                        COALESCE(uh.role, 'AGENT') AS role,
                        (UPPER(COALESCE(uh.role, 'AGENT')) = 'ADMIN' OR COALESCE(uh.can_manage_users, FALSE)) AS can_manage_users,
                        up.password_hash,
                        up.failed_attempts,
                        up.locked_until,
                        up.is_locked
                    FROM users u
                    LEFT JOIN user_hierarchy uh ON uh.user_id = u.id
                    LEFT JOIN user_passwords up ON up.user_id = u.id
                    WHERE LOWER(u.username) = LOWER(%s) AND u.is_active = TRUE
                    """,
                    (payload.username.strip(),),
                )
                row = cur.fetchone()
                if not row or not row["password_hash"]:
                    raise UnauthorizedError("Usuario o contraseña incorrectos.", step="authentication")

                _assert_not_locked(row)

                if not verify_secret(row["password_hash"], payload.password):
                    _record_failed_attempt_and_raise(cur, "user_passwords", "user_id", row["user_id"], conn)

                cur.execute(
                    """
                    UPDATE user_passwords
                    SET failed_attempts = 0, locked_until = NULL, is_locked = FALSE
                    WHERE user_id = %s
                    """,
                    (row["user_id"],),
                )
                session_key = _issue_web_session(cur, row["user_id"])
                conn.commit()

        return {
            "session_api_key": session_key,
            "user": {
                "user_uuid": str(row["user_uuid"]),
                "username": row["username"],
                "first_name": row["first_name"] or "",
                "last_name": row["last_name"] or "",
                "display_name": row["display_name"],
                "email": row["email"],
                "role": row["role"],
                "can_manage_users": bool(row["can_manage_users"]),
            },
        }

    def login_with_nfc(self, payload: NfcLoginRequest) -> Dict[str, Any]:
        token_hash = sha256_hex(payload.nfc_token.strip())
        with get_db_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        n.id AS nfc_id,
                        n.pin_hash,
                        n.failed_attempts,
                        n.locked_until,
                        n.is_locked,
                        u.id AS user_id,
                        u.user_uuid,
                        u.username,
                        u.first_name,
                        u.last_name,
                        u.display_name,
                        u.email,
                        COALESCE(uh.role, 'AGENT') AS role,
                        (UPPER(COALESCE(uh.role, 'AGENT')) = 'ADMIN' OR COALESCE(uh.can_manage_users, FALSE)) AS can_manage_users
                    FROM user_nfc_tokens n
                    JOIN users u ON u.id = n.user_id
                    LEFT JOIN user_hierarchy uh ON uh.user_id = u.id
                    WHERE n.token_hash = %s AND n.is_revoked = FALSE AND u.is_active = TRUE
                    """,
                    (token_hash,),
                )
                row = cur.fetchone()
                if not row:
                    raise UnauthorizedError("Tarjeta NFC inválida o revocada.", step="authentication")

                _assert_not_locked(row)

                if not verify_secret(row["pin_hash"], payload.pin):
                    _record_failed_attempt_and_raise(cur, "user_nfc_tokens", "id", row["nfc_id"], conn)

                cur.execute(
                    """
                    UPDATE user_nfc_tokens
                    SET failed_attempts = 0, locked_until = NULL, is_locked = FALSE
                    WHERE id = %s
                    """,
                    (row["nfc_id"],),
                )
                session_key = _issue_web_session(cur, row["user_id"])
                conn.commit()

        return {
            "session_api_key": session_key,
            "user": {
                "user_uuid": str(row["user_uuid"]),
                "username": row["username"],
                "first_name": row["first_name"] or "",
                "last_name": row["last_name"] or "",
                "display_name": row["display_name"],
                "email": row["email"],
                "role": row["role"],
                "can_manage_users": bool(row["can_manage_users"]),
            },
        }

    def logout_session(self, raw_api_key: str) -> Dict[str, Any]:
        if raw_api_key.strip():
            with get_db_connection() as conn:
                with conn.transaction():
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            UPDATE user_credentials
                            SET is_revoked = TRUE
                            WHERE api_key_hash = %s AND device_label = 'web_session'
                            """,
                            (sha256_hex(raw_api_key.strip()),),
                        )
        return {"ok": True}

    def change_password(self, requester: AuthenticatedUser, payload: ChangePasswordRequest) -> Dict[str, Any]:
        new_hash = hash_secret(payload.new_password)
        with get_db_connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute("SELECT password_hash FROM user_passwords WHERE user_id = %s FOR UPDATE", (requester.user_id,))
                    existing = cur.fetchone()
                    if existing:
                        if not payload.current_password or not verify_secret(existing["password_hash"], payload.current_password):
                            raise UnauthorizedError("La contraseña actual es incorrecta.", step="verify_current_password")

                    cur.execute(
                        """
                        INSERT INTO user_passwords (user_id, password_hash, failed_attempts, locked_until, is_locked, updated_at)
                        VALUES (%s, %s, 0, NULL, FALSE, NOW())
                        ON CONFLICT (user_id) DO UPDATE SET
                            password_hash = EXCLUDED.password_hash,
                            failed_attempts = 0,
                            locked_until = NULL,
                            is_locked = FALSE,
                            updated_at = NOW()
                        """,
                        (requester.user_id, new_hash),
                    )
        return {"ok": True, "detail": "Contraseña actualizada correctamente."}

    def request_password_reset(self, payload: PasswordResetRequest) -> Dict[str, Any]:
        ident = payload.identifier.strip()
        with get_db_connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT id, email FROM users
                        WHERE is_active = TRUE AND (LOWER(username) = LOWER(%s) OR LOWER(email) = LOWER(%s))
                        LIMIT 1
                        """,
                        (ident, ident),
                    )
                    user = cur.fetchone()
                    if user:
                        raw_token = f"qdrst_{secrets.token_urlsafe(32)}"
                        expires_at = datetime.now(timezone.utc) + timedelta(minutes=settings.reset_token_ttl_minutes)
                        cur.execute(
                            """
                            INSERT INTO password_reset_tokens (user_id, token_hash, credential_type, expires_at)
                            VALUES (%s, %s, 'PASSWORD', %s)
                            """,
                            (user["id"], sha256_hex(raw_token), expires_at),
                        )
                        if user["email"]:
                            _send_reset_email(user["email"], raw_token)
        return {"ok": True, "detail": "Si la cuenta existe, se ha generado la solicitud de recuperación."}

    def confirm_password_reset(self, payload: PasswordResetConfirm) -> Dict[str, Any]:
        new_hash = hash_secret(payload.new_password)
        token_hash = sha256_hex(payload.token.strip())
        current_step = "lookup_reset_token"
        try:
            with get_db_connection() as conn:
                with conn.transaction():
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            SELECT r.id, r.user_id, r.expires_at, r.used_at
                            FROM password_reset_tokens r
                            JOIN users u ON u.id = r.user_id
                            WHERE r.token_hash = %s
                              AND r.credential_type = 'PASSWORD'
                              AND u.is_active = TRUE
                            FOR UPDATE OF r
                            """,
                            (token_hash,),
                        )
                        row = cur.fetchone()
                        if not row or row["used_at"] is not None or row["expires_at"] < datetime.now(timezone.utc):
                            raise ValidationError("El token de recuperación es inválido, ya fue usado o expiró.", step=current_step)

                        current_step = "update_password"
                        cur.execute(
                            """
                            INSERT INTO user_passwords (user_id, password_hash, failed_attempts, locked_until, is_locked, updated_at)
                            VALUES (%s, %s, 0, NULL, FALSE, NOW())
                            ON CONFLICT (user_id) DO UPDATE SET
                                password_hash = EXCLUDED.password_hash,
                                failed_attempts = 0,
                                locked_until = NULL,
                                is_locked = FALSE,
                                updated_at = NOW()
                            """,
                            (row["user_id"], new_hash),
                        )
                        cur.execute("UPDATE password_reset_tokens SET used_at = NOW() WHERE id = %s", (row["id"],))
                        cur.execute(
                            "UPDATE user_credentials SET is_revoked = TRUE WHERE user_id = %s AND device_label = 'web_session'",
                            (row["user_id"],),
                        )
            return {"ok": True, "detail": "Contraseña restablecida correctamente."}
        except psycopg.Error as exc:
            raise translate_pg_error(exc, step=current_step) from exc

    def request_recovery(self, payload: RecoveryRequest) -> Dict[str, Any]:
        email = payload.email.strip()
        with get_db_connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT id, email FROM users WHERE is_active = TRUE AND LOWER(email) = LOWER(%s) LIMIT 1",
                        (email,),
                    )
                    user = cur.fetchone()
                    if user and user["email"]:
                        raw_token = f"qdrst_{secrets.token_urlsafe(32)}"
                        expires_at = datetime.now(timezone.utc) + timedelta(minutes=settings.reset_token_ttl_minutes)
                        cur.execute(
                            """
                            INSERT INTO password_reset_tokens (user_id, credential_type, token_hash, expires_at)
                            VALUES (%s, %s, %s, %s)
                            """,
                            (user["id"], payload.credential_type, sha256_hex(raw_token), expires_at),
                        )
                        _send_reset_email(user["email"], raw_token, payload.credential_type)
        return {
            "ok": True,
            "detail": "Si el correo pertenece a una cuenta activa, se envió el enlace de recuperación.",
        }

    def validate_recovery_token(self, payload: RecoveryValidateRequest) -> Dict[str, Any]:
        token_hash = sha256_hex(payload.token.strip())
        with get_db_connection() as conn, conn.cursor() as cur:
            cur.execute(
                """
                SELECT r.credential_type, r.expires_at, r.used_at
                FROM password_reset_tokens r
                JOIN users u ON u.id = r.user_id
                WHERE r.token_hash = %s AND u.is_active = TRUE
                """,
                (token_hash,),
            )
            row = cur.fetchone()
            if not row or row["used_at"] is not None or row["expires_at"] < datetime.now(timezone.utc):
                raise ValidationError(
                    "El enlace de recuperación es inválido, ya fue utilizado o expiró.",
                    step="validate_recovery_token",
                )
            return {
                "valid": True,
                "credential_type": row["credential_type"],
                "expires_at": row["expires_at"],
            }

    def confirm_recovery(self, payload: RecoveryConfirmRequest) -> Dict[str, Any]:
        token_hash = sha256_hex(payload.token.strip())
        current_step = "lookup_recovery_token"
        try:
            with get_db_connection() as conn:
                with conn.transaction():
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            SELECT r.id, r.user_id, r.credential_type, r.expires_at, r.used_at
                            FROM password_reset_tokens r
                            JOIN users u ON u.id = r.user_id
                            WHERE r.token_hash = %s AND u.is_active = TRUE
                            FOR UPDATE OF r
                            """,
                            (token_hash,),
                        )
                        row = cur.fetchone()
                        if not row or row["used_at"] is not None or row["expires_at"] < datetime.now(timezone.utc):
                            raise ValidationError(
                                "El enlace de recuperación es inválido, ya fue utilizado o expiró.",
                                step=current_step,
                            )

                        ctype = row["credential_type"]
                        result: Dict[str, Any] = {"ok": True, "credential_type": ctype}

                        if ctype == "PASSWORD":
                            new_val = payload.new_value or ""
                            conf_val = payload.confirm_value or ""
                            if len(new_val) < 8:
                                raise ValidationError(
                                    "La nueva contraseña debe tener al menos 8 caracteres.",
                                    step="validate_password_length",
                                )
                            if new_val != conf_val:
                                raise ValidationError(
                                    "Las contraseñas ingresadas no coinciden.",
                                    step="validate_password_match",
                                )
                            cur.execute(
                                """
                                INSERT INTO user_passwords (user_id, password_hash, failed_attempts, locked_until, is_locked, updated_at)
                                VALUES (%s, %s, 0, NULL, FALSE, NOW())
                                ON CONFLICT (user_id) DO UPDATE SET
                                    password_hash = EXCLUDED.password_hash,
                                    failed_attempts = 0,
                                    locked_until = NULL,
                                    is_locked = FALSE,
                                    updated_at = NOW()
                                """,
                                (row["user_id"], hash_secret(new_val)),
                            )
                            cur.execute(
                                "UPDATE user_credentials SET is_revoked = TRUE WHERE user_id = %s AND device_label = 'web_session'",
                                (row["user_id"],),
                            )
                            result["detail"] = "Contraseña actualizada correctamente."

                        elif ctype == "NFC_PIN":
                            new_val = (payload.new_value or "").strip()
                            conf_val = (payload.confirm_value or "").strip()
                            if not re.fullmatch(r"[0-9]{4,8}", new_val):
                                raise ValidationError(
                                    "El nuevo PIN debe tener entre 4 y 8 dígitos numéricos.",
                                    step="validate_pin_format",
                                )
                            if new_val != conf_val:
                                raise ValidationError(
                                    "Los PIN ingresados no coinciden.",
                                    step="validate_pin_match",
                                )
                            cur.execute(
                                """
                                UPDATE user_nfc_tokens
                                SET pin_hash = %s, failed_attempts = 0, locked_until = NULL, is_locked = FALSE
                                WHERE user_id = %s AND is_revoked = FALSE
                                RETURNING id
                                """,
                                (hash_secret(new_val), row["user_id"]),
                            )
                            if not cur.fetchall():
                                raise ValidationError(
                                    "No tienes tarjetas NFC activas asociadas a tu cuenta.",
                                    step="lookup_active_nfc",
                                )
                            result["detail"] = "PIN NFC actualizado correctamente."

                        elif ctype == "API_KEY":
                            raw_key = f"qd_{secrets.token_urlsafe(32)}"
                            cur.execute(
                                """
                                INSERT INTO user_credentials (user_id, device_label, api_key_hash)
                                VALUES (%s, %s, %s)
                                """,
                                (row["user_id"], payload.device_label.strip(), sha256_hex(raw_key)),
                            )
                            result["new_api_key"] = raw_key
                            result["detail"] = "Nueva API Key generada. Cópiala ahora; no volverá a mostrarse."

                        cur.execute("UPDATE password_reset_tokens SET used_at = NOW() WHERE id = %s", (row["id"],))
                        return result
        except psycopg.Error as exc:
            raise translate_pg_error(exc, step=current_step) from exc

    def create_admin_recovery_request(self, payload: RecoveryAdminRequestCreate) -> Dict[str, Any]:
        fn = payload.first_name.strip()
        ln = payload.last_name.strip()
        uname = payload.username.strip() if payload.username and payload.username.strip() else None
        notes = payload.notes.strip() if payload.notes and payload.notes.strip() else None

        with get_db_connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT request_uuid, status
                        FROM credential_recovery_requests
                        WHERE status = 'PENDING'
                          AND LOWER(requested_first_name) = LOWER(%s)
                          AND LOWER(requested_last_name) = LOWER(%s)
                          AND credential_type = %s
                        ORDER BY created_at DESC
                        LIMIT 1
                        """,
                        (fn, ln, payload.credential_type),
                    )
                    existing = cur.fetchone()
                    if existing:
                        return {
                            "ok": True,
                            "request_uuid": str(existing["request_uuid"]),
                            "status": existing["status"],
                            "detail": "Tu solicitud de recuperación fue enviada al administrador.",
                        }

                    matched_user_id = None
                    if uname:
                        cur.execute("SELECT id FROM users WHERE LOWER(username) = LOWER(%s) LIMIT 1", (uname,))
                        m = cur.fetchone()
                        if m:
                            matched_user_id = m["id"]
                    if matched_user_id is None:
                        cur.execute(
                            """
                            SELECT id FROM users
                            WHERE LOWER(first_name) = LOWER(%s) AND LOWER(last_name) = LOWER(%s)
                            LIMIT 1
                            """,
                            (fn, ln),
                        )
                        m = cur.fetchone()
                        if m:
                            matched_user_id = m["id"]

                    cur.execute(
                        """
                        INSERT INTO credential_recovery_requests
                            (credential_type, requested_first_name, requested_last_name, requested_username, matched_user_id, notes)
                        VALUES (%s, %s, %s, %s, %s, %s)
                        RETURNING request_uuid, status, created_at
                        """,
                        (payload.credential_type, fn, ln, uname, matched_user_id, notes),
                    )
                    row = cur.fetchone()
                    return {
                        "ok": True,
                        "request_uuid": str(row["request_uuid"]),
                        "status": row["status"],
                        "detail": "Tu solicitud de recuperación fue enviada al administrador.",
                    }


def get_auth_repository() -> PostgresAuthRepository:
    return PostgresAuthRepository()
