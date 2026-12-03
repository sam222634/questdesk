from datetime import datetime, timedelta, timezone
import secrets
from typing import Any, Dict, List
from uuid import UUID
import psycopg
from app.auth_crypto import hash_secret, sha256_hex
from app.config import settings
from app.database import get_db_connection
from app.repositories.base import ConflictError, ForbiddenError, NotFoundError, ValidationError
from app.repositories.pg_errors import translate_pg_error
from app.schemas import (
    ApiKeyCreate,
    AuthenticatedUser,
    DeletionRequestCreate,
    DeletionRequestDecision,
    NfcCardCreate,
    RecoveryAdminDecision,
    UserCreate,
    UserUpdate,
)


def _sha256_hex(raw_value: str) -> str:
    return sha256_hex(raw_value)


def _assert_can_manage(requester: AuthenticatedUser) -> None:
    if requester.role.upper() == "ADMIN" or requester.can_manage_users:
        return
    raise ForbiddenError(
        "No tienes permisos para administrar usuarios o credenciales.",
        step="check_user_admin_permission",
    )


def _assert_admin(requester: AuthenticatedUser) -> None:
    if requester.role.upper() == "ADMIN":
        return
    raise ForbiddenError(
        "Esta operación es exclusiva para administradores.",
        step="check_admin_only",
    )


def _get_target_user(cur: psycopg.Cursor, user_uuid: UUID) -> Dict[str, Any]:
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


def _fetch_public_user(cur: psycopg.Cursor, user_id: int) -> Dict[str, Any]:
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


class PostgresUserRepository:
    def list_users(self, requester: AuthenticatedUser) -> List[Dict[str, Any]]:
        _assert_can_manage(requester)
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
        _assert_can_manage(requester)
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
                            manager = _get_target_user(cur, payload.manager_uuid)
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
                                (new_user_id, payload.device_label.strip(), _sha256_hex(raw_key)),
                            )

                        result = _fetch_public_user(cur, new_user_id)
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
        _assert_can_manage(requester)
        is_admin = requester.role.upper() == "ADMIN"

        current_step = "init_transaction"
        try:
            with get_db_connection() as conn:
                with conn.transaction():
                    with conn.cursor() as cur:
                        current_step = "lookup_user"
                        target = _get_target_user(cur, user_uuid)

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
                            manager = _get_target_user(cur, payload.manager_uuid)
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

                        return _fetch_public_user(cur, target["id"])
        except psycopg.Error as exc:
            raise translate_pg_error(exc, step=current_step) from exc

    def deactivate_user(self, user_uuid: UUID, requester: AuthenticatedUser) -> Dict[str, Any]:
        _assert_admin(requester)
        current_step = "init_transaction"
        try:
            with get_db_connection() as conn:
                with conn.transaction():
                    with conn.cursor() as cur:
                        current_step = "lookup_user"
                        target = _get_target_user(cur, user_uuid)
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
                        return _fetch_public_user(cur, target["id"])
        except psycopg.Error as exc:
            raise translate_pg_error(exc, step=current_step) from exc

    def list_user_keys(self, user_uuid: UUID, requester: AuthenticatedUser) -> List[Dict[str, Any]]:
        _assert_can_manage(requester)
        with get_db_connection() as conn, conn.cursor() as cur:
            target = _get_target_user(cur, user_uuid)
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
        _assert_can_manage(requester)
        current_step = "init_transaction"
        try:
            with get_db_connection() as conn:
                with conn.transaction():
                    with conn.cursor() as cur:
                        current_step = "lookup_user"
                        target = _get_target_user(cur, user_uuid)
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
                            (target["id"], payload.device_label.strip(), _sha256_hex(raw_key)),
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
        _assert_can_manage(requester)
        with get_db_connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    target = _get_target_user(cur, user_uuid)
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

    def list_deletion_requests(self, requester: AuthenticatedUser) -> List[Dict[str, Any]]:
        _assert_can_manage(requester)
        is_admin = requester.role.upper() == "ADMIN"
        where_clause = "" if is_admin else "WHERE r.requested_by_user_id = %s"
        params = () if is_admin else (requester.user_id,)
        with get_db_connection() as conn, conn.cursor() as cur:
            cur.execute(
                f"""
                SELECT
                    r.request_uuid,
                    t.user_uuid AS target_user_uuid,
                    t.username AS target_username,
                    t.display_name AS target_display_name,
                    req.username AS requested_by_username,
                    req.display_name AS requested_by_display_name,
                    r.reason,
                    r.status,
                    rev.username AS reviewed_by_username,
                    r.review_notes,
                    r.created_at,
                    r.reviewed_at
                FROM user_deletion_requests r
                JOIN users t ON t.id = r.target_user_id
                JOIN users req ON req.id = r.requested_by_user_id
                LEFT JOIN users rev ON rev.id = r.reviewed_by_user_id
                {where_clause}
                ORDER BY (r.status = 'PENDING') DESC, r.created_at DESC
                """,
                params,
            )
            return cur.fetchall()

    def create_deletion_request(
        self,
        user_uuid: UUID,
        payload: DeletionRequestCreate,
        requester: AuthenticatedUser,
    ) -> Dict[str, Any]:
        _assert_can_manage(requester)
        current_step = "init_transaction"
        try:
            with get_db_connection() as conn:
                with conn.transaction():
                    with conn.cursor() as cur:
                        current_step = "lookup_user"
                        target = _get_target_user(cur, user_uuid)
                        if target["id"] == requester.user_id or target["role"].upper() == "ADMIN":
                            raise ForbiddenError(
                                "No puedes solicitar la baja de tu propia cuenta ni de un administrador.",
                                step="check_deletion_target",
                            )
                        if not target["is_active"]:
                            raise ValidationError(
                                "El usuario ya se encuentra inactivo.",
                                step="check_user_active",
                            )

                        cur.execute(
                            """
                            SELECT 1 FROM user_deletion_requests
                            WHERE target_user_id = %s AND status = 'PENDING'
                            """,
                            (target["id"],),
                        )
                        if cur.fetchone():
                            raise ConflictError(
                                "Ya existe una solicitud de baja pendiente para este usuario.",
                                step="check_duplicate_deletion_request",
                            )

                        current_step = "insert_deletion_request"
                        cur.execute(
                            """
                            INSERT INTO user_deletion_requests (target_user_id, requested_by_user_id, reason)
                            VALUES (%s, %s, %s)
                            RETURNING request_uuid, status, reason, created_at
                            """,
                            (target["id"], requester.user_id, payload.reason.strip()),
                        )
                        row = cur.fetchone()
                        return {
                            **row,
                            "target_user_uuid": target["user_uuid"],
                            "target_username": target["username"],
                            "target_display_name": target["display_name"],
                            "requested_by_username": requester.username,
                        }
        except psycopg.Error as exc:
            raise translate_pg_error(exc, step=current_step) from exc

    def decide_deletion_request(
        self,
        request_uuid: UUID,
        payload: DeletionRequestDecision,
        requester: AuthenticatedUser,
    ) -> Dict[str, Any]:
        _assert_admin(requester)
        current_step = "init_transaction"
        try:
            with get_db_connection() as conn:
                with conn.transaction():
                    with conn.cursor() as cur:
                        current_step = "lock_deletion_request"
                        cur.execute(
                            """
                            SELECT id, target_user_id, status
                            FROM user_deletion_requests
                            WHERE request_uuid = %s
                            FOR UPDATE
                            """,
                            (request_uuid,),
                        )
                        req_row = cur.fetchone()
                        if not req_row:
                            raise NotFoundError(
                                "La solicitud de baja no fue encontrada.",
                                step=current_step,
                            )
                        if req_row["status"] != "PENDING":
                            raise ConflictError(
                                "La solicitud ya fue resuelta previamente.",
                                step="check_request_pending",
                            )
                        if req_row["target_user_id"] == requester.user_id:
                            raise ValidationError(
                                "No puedes aprobar una baja sobre tu propia cuenta.",
                                step="check_self_deactivation",
                            )

                        current_step = "update_deletion_request"
                        clean_notes = payload.review_notes.strip() if payload.review_notes and payload.review_notes.strip() else None
                        cur.execute(
                            """
                            UPDATE user_deletion_requests
                            SET status = %s,
                                reviewed_by_user_id = %s,
                                review_notes = %s,
                                reviewed_at = NOW()
                            WHERE id = %s
                            RETURNING request_uuid, status, review_notes, reviewed_at
                            """,
                            (payload.decision, requester.user_id, clean_notes, req_row["id"]),
                        )
                        updated = cur.fetchone()

                        if payload.decision == "APPROVED":
                            current_step = "deactivate_approved_user"
                            cur.execute("UPDATE users SET is_active = FALSE WHERE id = %s", (req_row["target_user_id"],))
                            cur.execute(
                                "UPDATE user_credentials SET is_revoked = TRUE WHERE user_id = %s AND is_revoked = FALSE",
                                (req_row["target_user_id"],),
                            )

                        return {**updated, "reviewed_by_username": requester.username}
        except psycopg.Error as exc:
            raise translate_pg_error(exc, step=current_step) from exc

    def unlock_user(self, user_uuid: UUID, requester: AuthenticatedUser) -> Dict[str, Any]:
        _assert_admin(requester)
        with get_db_connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    target = _get_target_user(cur, user_uuid)
                    cur.execute(
                        "UPDATE user_passwords SET failed_attempts = 0, locked_until = NULL, is_locked = FALSE WHERE user_id = %s",
                        (target["id"],),
                    )
                    cur.execute(
                        "UPDATE user_nfc_tokens SET failed_attempts = 0, locked_until = NULL, is_locked = FALSE WHERE user_id = %s",
                        (target["id"],),
                    )
                    return _fetch_public_user(cur, target["id"])

    def create_password_reset_token(
        self,
        user_uuid: UUID,
        requester: AuthenticatedUser,
        credential_type: str = "PASSWORD",
    ) -> Dict[str, Any]:
        _assert_can_manage(requester)
        with get_db_connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    target = _get_target_user(cur, user_uuid)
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

    def list_recovery_requests(self, requester: AuthenticatedUser) -> List[Dict[str, Any]]:
        _assert_admin(requester)
        with get_db_connection() as conn, conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    r.request_uuid,
                    r.credential_type,
                    r.requested_first_name,
                    r.requested_last_name,
                    r.requested_username,
                    m.user_uuid AS matched_user_uuid,
                    m.username AS matched_username,
                    m.display_name AS matched_display_name,
                    r.notes,
                    r.status,
                    rev.username AS reviewed_by_username,
                    r.review_notes,
                    r.created_at,
                    r.reviewed_at
                FROM credential_recovery_requests r
                LEFT JOIN users m ON m.id = r.matched_user_id
                LEFT JOIN users rev ON rev.id = r.reviewed_by_user_id
                ORDER BY (r.status = 'PENDING') DESC, r.created_at DESC
                """
            )
            return cur.fetchall()

    def decide_recovery_request(
        self,
        request_uuid: UUID,
        payload: RecoveryAdminDecision,
        requester: AuthenticatedUser,
    ) -> Dict[str, Any]:
        _assert_admin(requester)
        with get_db_connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT id, status FROM credential_recovery_requests WHERE request_uuid = %s FOR UPDATE",
                        (request_uuid,),
                    )
                    row = cur.fetchone()
                    if not row:
                        raise NotFoundError("La solicitud de recuperación no fue encontrada.", step="lookup_recovery_request")
                    if row["status"] != "PENDING":
                        raise ConflictError("La solicitud de recuperación ya fue atendida.", step="check_request_pending")

                    clean_notes = payload.review_notes.strip() if payload.review_notes and payload.review_notes.strip() else None
                    cur.execute(
                        """
                        UPDATE credential_recovery_requests
                        SET status = %s,
                            reviewed_by_user_id = %s,
                            review_notes = %s,
                            reviewed_at = NOW()
                        WHERE id = %s
                        RETURNING request_uuid, status, review_notes, reviewed_at
                        """,
                        (payload.decision, requester.user_id, clean_notes, row["id"]),
                    )
                    return {**cur.fetchone(), "reviewed_by_username": requester.username}

    def list_user_nfc_cards(self, user_uuid: UUID, requester: AuthenticatedUser) -> List[Dict[str, Any]]:
        _assert_can_manage(requester)
        with get_db_connection() as conn, conn.cursor() as cur:
            target = _get_target_user(cur, user_uuid)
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
        _assert_can_manage(requester)
        current_step = "init_transaction"
        try:
            with get_db_connection() as conn:
                with conn.transaction():
                    with conn.cursor() as cur:
                        current_step = "lookup_user"
                        target = _get_target_user(cur, user_uuid)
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
        _assert_can_manage(requester)
        with get_db_connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    target = _get_target_user(cur, user_uuid)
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


def get_user_repository() -> PostgresUserRepository:
    return PostgresUserRepository()
