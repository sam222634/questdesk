from typing import Any, Dict, List
from uuid import UUID
import psycopg
from app.database import get_db_connection
from app.repositories.base import ConflictError, ForbiddenError, NotFoundError, ValidationError
from app.repositories.pg_errors import translate_pg_error
from app.repositories.user_repo_helpers import assert_admin, assert_can_manage, get_target_user
from app.schemas import (
    AuthenticatedUser,
    DeletionRequestCreate,
    DeletionRequestDecision,
    RecoveryAdminDecision,
)


class UserRequestsMixin:
    """Colas de solicitudes de baja y recuperación administrativa de credenciales."""

    def list_deletion_requests(self, requester: AuthenticatedUser) -> List[Dict[str, Any]]:
        assert_can_manage(requester)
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
        assert_can_manage(requester)
        current_step = "init_transaction"
        try:
            with get_db_connection() as conn:
                with conn.transaction():
                    with conn.cursor() as cur:
                        current_step = "lookup_user"
                        target = get_target_user(cur, user_uuid)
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
        assert_admin(requester)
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

    def list_recovery_requests(self, requester: AuthenticatedUser) -> List[Dict[str, Any]]:
        assert_admin(requester)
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
        assert_admin(requester)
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
