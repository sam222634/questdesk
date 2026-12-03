import secrets
from typing import Any, Dict, List
from uuid import UUID
import psycopg
from app.auth_crypto import sha256_hex
from app.database import get_db_connection
from app.repositories.base import ForbiddenError, ValidationError
from app.repositories.pg_errors import translate_pg_error
from app.repositories.user_credentials_repo import UserCredentialsMixin
from app.repositories.user_repo_helpers import (
    assert_admin,
    assert_can_manage,
    fetch_public_user,
    get_target_user,
)
from app.repositories.user_requests_repo import UserRequestsMixin
from app.schemas import AuthenticatedUser, UserCreate, UserUpdate


class PostgresUserRepository(UserCredentialsMixin, UserRequestsMixin):
    """Repositorio de usuarios, jerarquía, credenciales y solicitudes de administración."""

    def list_users(self, requester: AuthenticatedUser) -> List[Dict[str, Any]]:
        assert_can_manage(requester)
        with get_db_connection() as conn, conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    u.user_uuid,
                    u.username,
                    u.first_name,
                    u.last_name,
                    u.display_name,
                    u.email,
                    u.is_active,
                    COALESCE(uh.role, 'AGENT') AS role,
                    (UPPER(COALESCE(uh.role, 'AGENT')) = 'ADMIN' OR COALESCE(uh.can_manage_users, FALSE)) AS can_manage_users,
                    mgr.user_uuid AS manager_uuid,
                    mgr.display_name AS manager_display_name,
                    (SELECT COUNT(*)::INT FROM user_credentials uc WHERE uc.user_id = u.id AND uc.is_revoked = FALSE AND uc.device_label <> 'web_session') AS active_keys_count,
                    (COALESCE(up.is_locked, FALSE) OR EXISTS (
                        SELECT 1 FROM user_nfc_tokens unt WHERE unt.user_id = u.id AND unt.is_revoked = FALSE AND unt.is_locked = TRUE
                    )) AS is_locked,
                    u.created_at
                FROM users u
                LEFT JOIN user_hierarchy uh ON uh.user_id = u.id
                LEFT JOIN users mgr ON mgr.id = uh.manager_id
                LEFT JOIN user_passwords up ON up.user_id = u.id
                ORDER BY u.is_active DESC, u.last_name ASC, u.first_name ASC, u.display_name ASC
                """
            )
            return cur.fetchall()

    def create_user(self, payload: UserCreate, requester: AuthenticatedUser) -> Dict[str, Any]:
        assert_can_manage(requester)
        is_admin = requester.role.upper() == "ADMIN"
        if not is_admin and (payload.role == "ADMIN" or payload.can_manage_users):
            raise ForbiddenError(
                "Solo un administrador puede asignar rol ADMIN o permisos de gestión de usuarios.",
                step="check_privilege_escalation",
            )

        current_step = "init_transaction"
        try:
            with get_db_connection() as conn:
                with conn.transaction():
                    with conn.cursor() as cur:
                        manager_id = None
                        if payload.manager_uuid is not None:
                            current_step = "lookup_manager"
                            manager = get_target_user(cur, payload.manager_uuid)
                            if not manager["is_active"]:
                                raise ValidationError(
                                    "El supervisor seleccionado está inactivo.",
                                    step=current_step,
                                )
                            manager_id = manager["id"]

                        current_step = "insert_user"
                        clean_email = payload.email.strip() if payload.email and payload.email.strip() else None
                        cur.execute(
                            """
                            INSERT INTO users (username, first_name, last_name, display_name, email)
                            VALUES (%s, %s, %s, %s, %s)
                            RETURNING id
                            """,
                            (
                                payload.username.strip(),
                                (payload.first_name or "").strip(),
                                (payload.last_name or "").strip(),
                                (payload.display_name or "").strip(),
                                clean_email,
                            ),
                        )
                        new_user_id = cur.fetchone()["id"]

                        current_step = "insert_user_hierarchy"
                        effective_can_manage = True if payload.role == "ADMIN" else payload.can_manage_users
                        cur.execute(
                            """
                            INSERT INTO user_hierarchy (user_id, role, manager_id, can_manage_users)
                            VALUES (%s, %s, %s, %s)
                            """,
                            (new_user_id, payload.role, manager_id, effective_can_manage),
                        )

                        raw_key = None
                        if payload.generate_initial_key:
                            current_step = "insert_initial_api_key"
                            raw_key = f"qd_{secrets.token_urlsafe(32)}"
                            cur.execute(
                                """
                                INSERT INTO user_credentials (user_id, device_label, api_key_hash)
                                VALUES (%s, %s, %s)
                                """,
                                (new_user_id, payload.device_label.strip(), sha256_hex(raw_key)),
                            )

                        result = fetch_public_user(cur, new_user_id)
                        if raw_key is not None:
                            result["initial_api_key"] = raw_key
                        return result
        except psycopg.Error as exc:
            raise translate_pg_error(exc, step=current_step) from exc

    def update_user(
        self,
        user_uuid: UUID,
        payload: UserUpdate,
        requester: AuthenticatedUser,
    ) -> Dict[str, Any]:
        assert_can_manage(requester)
        is_admin = requester.role.upper() == "ADMIN"

        current_step = "init_transaction"
        try:
            with get_db_connection() as conn:
                with conn.transaction():
                    with conn.cursor() as cur:
                        current_step = "lookup_user"
                        target = get_target_user(cur, user_uuid)

                        if not is_admin:
                            if target["role"].upper() == "ADMIN":
                                raise ForbiddenError(
                                    "No puedes modificar una cuenta de administrador.",
                                    step="check_privilege_escalation",
                                )
                            if (
                                payload.role == "ADMIN"
                                or payload.can_manage_users is not None
                                or payload.is_active is not None
                            ):
                                raise ForbiddenError(
                                    "Solo un administrador puede cambiar el estado activo, rol ADMIN o permisos de gestión.",
                                    step="check_privilege_escalation",
                                )

                        if target["id"] == requester.user_id and payload.is_active is False:
                            raise ValidationError(
                                "No puedes desactivar tu propia cuenta.",
                                step="check_self_deactivation",
                            )

                        new_manager_id = target["manager_id"]
                        if payload.clear_manager:
                            new_manager_id = None
                        elif payload.manager_uuid is not None:
                            if payload.manager_uuid == target["user_uuid"]:
                                raise ValidationError(
                                    "Un usuario no puede ser su propio supervisor.",
                                    step="check_self_manager",
                                )
                            current_step = "lookup_manager"
                            manager = get_target_user(cur, payload.manager_uuid)
                            if not manager["is_active"]:
                                raise ValidationError(
                                    "El supervisor seleccionado está inactivo.",
                                    step=current_step,
                                )
                            new_manager_id = manager["id"]

                        new_first_name = (
                            payload.first_name.strip()
                            if payload.first_name is not None
                            else target["first_name"]
                        )
                        new_last_name = (
                            payload.last_name.strip()
                            if payload.last_name is not None
                            else target["last_name"]
                        )
                        if payload.display_name is not None:
                            new_display_name = payload.display_name.strip()
                            if payload.first_name is None and payload.last_name is None:
                                parts = new_display_name.split(None, 1)
                                new_first_name = parts[0] if parts else ""
                                new_last_name = parts[1] if len(parts) > 1 else ""
                        elif payload.first_name is not None or payload.last_name is not None:
                            new_display_name = f"{new_first_name} {new_last_name}".strip()
                        else:
                            new_display_name = target["display_name"]

                        new_email = (
                            (payload.email.strip() or None)
                            if payload.email is not None
                            else target["email"]
                        )
                        new_is_active = payload.is_active if payload.is_active is not None else target["is_active"]
                        new_role = payload.role if payload.role is not None else target["role"]
                        if new_role == "ADMIN":
                            new_can_manage = True
                        elif payload.can_manage_users is not None:
                            new_can_manage = payload.can_manage_users
                        else:
                            new_can_manage = target["can_manage_users"]

                        current_step = "update_user"
                        cur.execute(
                            """
                            UPDATE users
                            SET first_name = %s, last_name = %s, display_name = %s, email = %s, is_active = %s
                            WHERE id = %s
                            """,
                            (new_first_name, new_last_name, new_display_name, new_email, new_is_active, target["id"]),
                        )

                        current_step = "upsert_user_hierarchy"
                        cur.execute(
                            """
                            INSERT INTO user_hierarchy (user_id, role, manager_id, can_manage_users)
                            VALUES (%s, %s, %s, %s)
                            ON CONFLICT (user_id) DO UPDATE SET
                                role = EXCLUDED.role,
                                manager_id = EXCLUDED.manager_id,
                                can_manage_users = EXCLUDED.can_manage_users
                            """,
                            (target["id"], new_role, new_manager_id, new_can_manage),
                        )

                        if payload.is_active is False:
                            cur.execute(
                                "UPDATE user_credentials SET is_revoked = TRUE WHERE user_id = %s AND is_revoked = FALSE",
                                (target["id"],),
                            )

                        return fetch_public_user(cur, target["id"])
        except psycopg.Error as exc:
            raise translate_pg_error(exc, step=current_step) from exc

    def deactivate_user(self, user_uuid: UUID, requester: AuthenticatedUser) -> Dict[str, Any]:
        assert_admin(requester)
        current_step = "init_transaction"
        try:
            with get_db_connection() as conn:
                with conn.transaction():
                    with conn.cursor() as cur:
                        current_step = "lookup_user"
                        target = get_target_user(cur, user_uuid)
                        if target["id"] == requester.user_id:
                            raise ValidationError(
                                "No puedes desactivar tu propia cuenta.",
                                step="check_self_deactivation",
                            )

                        current_step = "deactivate_user"
                        cur.execute("UPDATE users SET is_active = FALSE WHERE id = %s", (target["id"],))
                        cur.execute(
                            "UPDATE user_credentials SET is_revoked = TRUE WHERE user_id = %s AND is_revoked = FALSE",
                            (target["id"],),
                        )
                        return fetch_public_user(cur, target["id"])
        except psycopg.Error as exc:
            raise translate_pg_error(exc, step=current_step) from exc

    def unlock_user(self, user_uuid: UUID, requester: AuthenticatedUser) -> Dict[str, Any]:
        assert_admin(requester)
        with get_db_connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    target = get_target_user(cur, user_uuid)
                    cur.execute(
                        "UPDATE user_passwords SET failed_attempts = 0, locked_until = NULL, is_locked = FALSE WHERE user_id = %s",
                        (target["id"],),
                    )
                    cur.execute(
                        "UPDATE user_nfc_tokens SET failed_attempts = 0, locked_until = NULL, is_locked = FALSE WHERE user_id = %s",
                        (target["id"],),
                    )
                    return fetch_public_user(cur, target["id"])


def get_user_repository() -> PostgresUserRepository:
    return PostgresUserRepository()
