from typing import Any, Dict
from uuid import UUID
import psycopg
from app.repositories.base import ForbiddenError, NotFoundError
from app.schemas import AuthenticatedUser


def assert_can_manage(requester: AuthenticatedUser) -> None:
    """Verifica que el usuario sea ADMIN o tenga permiso delegado de gestión de usuarios."""
    if requester.role.upper() == "ADMIN" or requester.can_manage_users:
        return
    raise ForbiddenError(
        "No tienes permisos para administrar usuarios o credenciales.",
        step="check_user_admin_permission",
    )


def assert_admin(requester: AuthenticatedUser) -> None:
    """Verifica que el usuario tenga rol ADMIN."""
    if requester.role.upper() == "ADMIN":
        return
    raise ForbiddenError(
        "Esta operación es exclusiva para administradores.",
        step="check_admin_only",
    )


def get_target_user(cur: psycopg.Cursor, user_uuid: UUID) -> Dict[str, Any]:
    """Obtiene los datos internos y jerarquía de un usuario a partir de su UUID."""
    cur.execute(
        """
        SELECT
            u.id,
            u.user_uuid,
            u.username,
            u.first_name,
            u.last_name,
            u.display_name,
            u.email,
            u.is_active,
            u.created_at,
            COALESCE(uh.role, 'AGENT') AS role,
            uh.manager_id,
            COALESCE(uh.can_manage_users, FALSE) AS can_manage_users
        FROM users u
        LEFT JOIN user_hierarchy uh ON uh.user_id = u.id
        WHERE u.user_uuid = %s
        """,
        (user_uuid,),
    )
    row = cur.fetchone()
    if not row:
        raise NotFoundError(f"El usuario '{user_uuid}' no fue encontrado.", step="lookup_user")
    return row


def fetch_public_user(cur: psycopg.Cursor, user_id: int) -> Dict[str, Any]:
    """Devuelve la representación pública de un usuario con conteo de llaves y estado de bloqueo."""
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
        WHERE u.id = %s
        """,
        (user_id,),
    )
    return cur.fetchone()
