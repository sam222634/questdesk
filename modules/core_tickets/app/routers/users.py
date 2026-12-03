from typing import Optional
from uuid import UUID
from fastapi import APIRouter, Body, Depends
from app.repositories import PostgresUserRepository, get_user_repository
from app.schemas import (
    AdminResetTokenCreate,
    ApiKeyCreate,
    AuthenticatedUser,
    DeletionRequestCreate,
    DeletionRequestDecision,
    NfcCardCreate,
    RecoveryAdminDecision,
    UserCreate,
    UserUpdate,
)
from app.security import get_current_user

router = APIRouter(prefix="/api/v1/users", tags=["Usuarios"])


@router.get("")
def list_users(
    current_user: AuthenticatedUser = Depends(get_current_user),
    repo: PostgresUserRepository = Depends(get_user_repository),
):
    return repo.list_users(requester=current_user)


@router.post("", status_code=201)
def create_user(
    payload: UserCreate,
    current_user: AuthenticatedUser = Depends(get_current_user),
    repo: PostgresUserRepository = Depends(get_user_repository),
):
    return repo.create_user(payload, requester=current_user)


@router.get("/deletion-requests")
def list_deletion_requests(
    current_user: AuthenticatedUser = Depends(get_current_user),
    repo: PostgresUserRepository = Depends(get_user_repository),
):
    return repo.list_deletion_requests(requester=current_user)


@router.patch("/deletion-requests/{request_uuid}")
def decide_deletion_request(
    request_uuid: UUID,
    payload: DeletionRequestDecision,
    current_user: AuthenticatedUser = Depends(get_current_user),
    repo: PostgresUserRepository = Depends(get_user_repository),
):
    return repo.decide_deletion_request(request_uuid, payload, requester=current_user)


@router.get("/recovery-requests")
def list_recovery_requests(
    current_user: AuthenticatedUser = Depends(get_current_user),
    repo: PostgresUserRepository = Depends(get_user_repository),
):
    return repo.list_recovery_requests(requester=current_user)


@router.patch("/recovery-requests/{request_uuid}")
def decide_recovery_request(
    request_uuid: UUID,
    payload: RecoveryAdminDecision,
    current_user: AuthenticatedUser = Depends(get_current_user),
    repo: PostgresUserRepository = Depends(get_user_repository),
):
    return repo.decide_recovery_request(request_uuid, payload, requester=current_user)


@router.patch("/{user_uuid}")
def update_user(
    user_uuid: UUID,
    payload: UserUpdate,
    current_user: AuthenticatedUser = Depends(get_current_user),
    repo: PostgresUserRepository = Depends(get_user_repository),
):
    return repo.update_user(user_uuid, payload, requester=current_user)


@router.delete("/{user_uuid}")
def deactivate_user(
    user_uuid: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
    repo: PostgresUserRepository = Depends(get_user_repository),
):
    return repo.deactivate_user(user_uuid, requester=current_user)


@router.get("/{user_uuid}/keys")
def list_user_keys(
    user_uuid: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
    repo: PostgresUserRepository = Depends(get_user_repository),
):
    return repo.list_user_keys(user_uuid, requester=current_user)


@router.post("/{user_uuid}/keys", status_code=201)
def create_user_key(
    user_uuid: UUID,
    payload: ApiKeyCreate,
    current_user: AuthenticatedUser = Depends(get_current_user),
    repo: PostgresUserRepository = Depends(get_user_repository),
):
    return repo.create_user_key(user_uuid, payload, requester=current_user)


@router.delete("/{user_uuid}/keys/{key_id}")
def revoke_user_key(
    user_uuid: UUID,
    key_id: int,
    current_user: AuthenticatedUser = Depends(get_current_user),
    repo: PostgresUserRepository = Depends(get_user_repository),
):
    return repo.revoke_user_key(user_uuid, key_id, requester=current_user)


@router.post("/{user_uuid}/deletion-requests", status_code=201)
def create_deletion_request(
    user_uuid: UUID,
    payload: DeletionRequestCreate,
    current_user: AuthenticatedUser = Depends(get_current_user),
    repo: PostgresUserRepository = Depends(get_user_repository),
):
    return repo.create_deletion_request(user_uuid, payload, requester=current_user)


@router.post("/{user_uuid}/unlock")
def unlock_user(
    user_uuid: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
    repo: PostgresUserRepository = Depends(get_user_repository),
):
    return repo.unlock_user(user_uuid, requester=current_user)


@router.post("/{user_uuid}/password-reset-token", status_code=201)
def create_password_reset_token(
    user_uuid: UUID,
    payload: Optional[AdminResetTokenCreate] = Body(default=None),
    current_user: AuthenticatedUser = Depends(get_current_user),
    repo: PostgresUserRepository = Depends(get_user_repository),
):
    ctype = payload.credential_type if payload else "PASSWORD"
    return repo.create_password_reset_token(user_uuid, requester=current_user, credential_type=ctype)


@router.get("/{user_uuid}/nfc-cards")
def list_user_nfc_cards(
    user_uuid: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
    repo: PostgresUserRepository = Depends(get_user_repository),
):
    return repo.list_user_nfc_cards(user_uuid, requester=current_user)


@router.post("/{user_uuid}/nfc-cards", status_code=201)
def create_user_nfc_card(
    user_uuid: UUID,
    payload: NfcCardCreate,
    current_user: AuthenticatedUser = Depends(get_current_user),
    repo: PostgresUserRepository = Depends(get_user_repository),
):
    return repo.create_user_nfc_card(user_uuid, payload, requester=current_user)


@router.delete("/{user_uuid}/nfc-cards/{card_id}")
def revoke_user_nfc_card(
    user_uuid: UUID,
    card_id: int,
    current_user: AuthenticatedUser = Depends(get_current_user),
    repo: PostgresUserRepository = Depends(get_user_repository),
):
    return repo.revoke_user_nfc_card(user_uuid, card_id, requester=current_user)
