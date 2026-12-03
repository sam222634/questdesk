from datetime import datetime, timedelta, timezone
import secrets
from typing import Any, Dict, List
from uuid import UUID
import psycopg
from app.auth_crypto import hash_secret, sha256_hex
from app.config import settings
from app.database import get_db_connection
from app.repositories.base import ForbiddenError, NotFoundError, ValidationError
from app.repositories.pg_errors import translate_pg_error
from app.repositories.user_repo_helpers import assert_can_manage, get_target_user
from app.schemas import ApiKeyCreate, AuthenticatedUser, NfcCardCreate


class UserCredentialsMixin:
    """Operaciones de credenciales (API Keys, tokens de recuperación y tarjetas NFC) sobre usuarios."""

    def list_user_keys(self, user_uuid: UUID, requester: AuthenticatedUser) -> List[Dict[str, Any]]:
        assert_can_manage(requester)
        with get_db_connection() as conn, conn.cursor() as cur:
            target = get_target_user(cur, user_uuid)
            if requester.role.upper() != "ADMIN" and target["role"].upper() == "ADMIN":
                raise ForbiddenError(
                    "No tienes permisos para ver credenciales de un administrador.",
                    step="check_privilege_escalation",
                )
            cur.execute(
                """
                SELECT id, device_label, is_revoked, created_at
                FROM user_credentials
                WHERE user_id = %s AND device_label <> 'web_session'
                ORDER BY is_revoked ASC, created_at DESC
                """,
                (target["id"],),
            )
            return cur.fetchall()

    def create_user_key(
        self,
        user_uuid: UUID,
        payload: ApiKeyCreate,
        requester: AuthenticatedUser,
    ) -> Dict[str, Any]:
        assert_can_manage(requester)
        current_step = "init_transaction"
        try:
            with get_db_connection() as conn:
                with conn.transaction():
                    with conn.cursor() as cur:
                        current_step = "lookup_user"
                        target = get_target_user(cur, user_uuid)
                        if requester.role.upper() != "ADMIN" and target["role"].upper() == "ADMIN":
                            raise ForbiddenError(
                                "No tienes permisos para emitir credenciales a un administrador.",
                                step="check_privilege_escalation",
                            )
                        if not target["is_active"]:
                            raise ValidationError(
                                "No se pueden emitir llaves para un usuario inactivo.",
                                step="check_user_active",
                            )

                        current_step = "insert_api_key"
                        raw_key = f"qd_{secrets.token_urlsafe(32)}"
                        cur.execute(
                            """
                            INSERT INTO user_credentials (user_id, device_label, api_key_hash)
                            VALUES (%s, %s, %s)
                            RETURNING id, device_label, is_revoked, created_at
                            """,
                            (target["id"], payload.device_label.strip(), sha256_hex(raw_key)),
                        )
                        row = cur.fetchone()
                        return {**row, "api_key": raw_key}
        except psycopg.Error as exc:
            raise translate_pg_error(exc, step=current_step) from exc

    def revoke_user_key(
        self,
        user_uuid: UUID,
        key_id: int,
        requester: AuthenticatedUser,
    ) -> Dict[str, Any]:
        assert_can_manage(requester)
        with get_db_connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    target = get_target_user(cur, user_uuid)
                    if requester.role.upper() != "ADMIN" and target["role"].upper() == "ADMIN":
                        raise ForbiddenError(
                            "No tienes permisos para revocar credenciales de un administrador.",
                            step="check_privilege_escalation",
                        )
                    cur.execute(
                        """
                        UPDATE user_credentials
                        SET is_revoked = TRUE
                        WHERE id = %s AND user_id = %s
                        RETURNING id, device_label, is_revoked, created_at
                        """,
                        (key_id, target["id"]),
                    )
                    row = cur.fetchone()
                    if not row:
                        raise NotFoundError("La credencial indicada no existe para este usuario.", step="lookup_key")
                    return row

    def create_password_reset_token(
        self,
        user_uuid: UUID,
        requester: AuthenticatedUser,
        credential_type: str = "PASSWORD",
    ) -> Dict[str, Any]:
        assert_can_manage(requester)
        with get_db_connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    target = get_target_user(cur, user_uuid)
                    if requester.role.upper() != "ADMIN" and target["role"].upper() == "ADMIN":
                        raise ForbiddenError(
                            "No tienes permisos para generar tokens de recuperación para un administrador.",
                            step="check_privilege_escalation",
                        )
                    if not target["is_active"]:
                        raise ValidationError("El usuario está inactivo.", step="check_user_active")

                    raw_token = f"qdrst_{secrets.token_urlsafe(32)}"
                    expires_at = datetime.now(timezone.utc) + timedelta(minutes=settings.reset_token_ttl_minutes)
                    cur.execute(
                        """
                        INSERT INTO password_reset_tokens (user_id, credential_type, token_hash, expires_at, created_by_user_id)
                        VALUES (%s, %s, %s, %s, %s)
                        """,
                        (target["id"], credential_type, sha256_hex(raw_token), expires_at, requester.user_id),
                    )
                    return {
                        "username": target["username"],
                        "credential_type": credential_type,
                        "reset_token": raw_token,
                        "recovery_url": f"{settings.public_base_url.rstrip('/')}/?recover_token={raw_token}",
                        "expires_at": expires_at,
                    }

    def list_user_nfc_cards(self, user_uuid: UUID, requester: AuthenticatedUser) -> List[Dict[str, Any]]:
        assert_can_manage(requester)
        with get_db_connection() as conn, conn.cursor() as cur:
            target = get_target_user(cur, user_uuid)
            if requester.role.upper() != "ADMIN" and target["role"].upper() == "ADMIN":
                raise ForbiddenError(
                    "No tienes permisos para consultar tarjetas NFC de un administrador.",
                    step="check_privilege_escalation",
                )
            cur.execute(
                """
                SELECT id, card_label, is_locked, is_revoked, created_at
                FROM user_nfc_tokens
                WHERE user_id = %s
                ORDER BY is_revoked ASC, created_at DESC
                """,
                (target["id"],),
            )
            return cur.fetchall()

    def create_user_nfc_card(
        self,
        user_uuid: UUID,
        payload: NfcCardCreate,
        requester: AuthenticatedUser,
    ) -> Dict[str, Any]:
        assert_can_manage(requester)
        current_step = "init_transaction"
        try:
            with get_db_connection() as conn:
                with conn.transaction():
                    with conn.cursor() as cur:
                        current_step = "lookup_user"
                        target = get_target_user(cur, user_uuid)
                        if requester.role.upper() != "ADMIN" and target["role"].upper() == "ADMIN":
                            raise ForbiddenError(
                                "No tienes permisos para emitir tarjetas NFC a un administrador.",
                                step="check_privilege_escalation",
                            )
                        if not target["is_active"]:
                            raise ValidationError(
                                "No se pueden emitir tarjetas para un usuario inactivo.",
                                step="check_user_active",
                            )

                        current_step = "insert_nfc_card"
                        raw_token = f"qdnfc_{secrets.token_urlsafe(32)}"
                        cur.execute(
                            """
                            INSERT INTO user_nfc_tokens (user_id, card_label, token_hash, pin_hash)
                            VALUES (%s, %s, %s, %s)
                            RETURNING id, card_label, is_locked, is_revoked, created_at
                            """,
                            (target["id"], payload.card_label.strip(), sha256_hex(raw_token), hash_secret(payload.pin)),
                        )
                        row = cur.fetchone()
                        return {**row, "nfc_token": raw_token}
        except psycopg.Error as exc:
            raise translate_pg_error(exc, step=current_step) from exc

    def revoke_user_nfc_card(
        self,
        user_uuid: UUID,
        card_id: int,
        requester: AuthenticatedUser,
    ) -> Dict[str, Any]:
        assert_can_manage(requester)
        with get_db_connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    target = get_target_user(cur, user_uuid)
                    if requester.role.upper() != "ADMIN" and target["role"].upper() == "ADMIN":
                        raise ForbiddenError(
                            "No tienes permisos para revocar tarjetas NFC de un administrador.",
                            step="check_privilege_escalation",
                        )
                    cur.execute(
                        """
                        UPDATE user_nfc_tokens
                        SET is_revoked = TRUE
                        WHERE id = %s AND user_id = %s
                        RETURNING id, card_label, is_locked, is_revoked, created_at
                        """,
                        (card_id, target["id"]),
                    )
                    row = cur.fetchone()
                    if not row:
                        raise NotFoundError("La tarjeta NFC indicada no existe para este usuario.", step="lookup_nfc_card")
                    return row
