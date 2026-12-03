from typing import Optional
from fastapi import APIRouter, Depends, Header
from app.repositories import PostgresAuthRepository, get_auth_repository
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
from app.security import get_current_user

router = APIRouter(prefix="/api/v1/auth", tags=["Autenticación"])


@router.post("/login-password")
def login_password(
    payload: PasswordLoginRequest,
    repo: PostgresAuthRepository = Depends(get_auth_repository),
):
    return repo.login_with_password(payload)


@router.post("/login-nfc")
def login_nfc(
    payload: NfcLoginRequest,
    repo: PostgresAuthRepository = Depends(get_auth_repository),
):
    return repo.login_with_nfc(payload)


@router.post("/logout")
def logout_session(
    x_api_key: Optional[str] = Header(default=None, alias="X-API-Key"),
    repo: PostgresAuthRepository = Depends(get_auth_repository),
):
    return repo.logout_session(x_api_key or "")


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    repo: PostgresAuthRepository = Depends(get_auth_repository),
):
    return repo.change_password(current_user, payload)


@router.post("/password-reset/request")
def password_reset_request(
    payload: PasswordResetRequest,
    repo: PostgresAuthRepository = Depends(get_auth_repository),
):
    return repo.request_password_reset(payload)


@router.post("/password-reset/confirm")
def password_reset_confirm(
    payload: PasswordResetConfirm,
    repo: PostgresAuthRepository = Depends(get_auth_repository),
):
    return repo.confirm_password_reset(payload)


@router.post("/recovery/request")
def recovery_request(
    payload: RecoveryRequest,
    repo: PostgresAuthRepository = Depends(get_auth_repository),
):
    return repo.request_recovery(payload)


@router.post("/recovery/validate")
def recovery_validate(
    payload: RecoveryValidateRequest,
    repo: PostgresAuthRepository = Depends(get_auth_repository),
):
    return repo.validate_recovery_token(payload)


@router.post("/recovery/confirm")
def recovery_confirm(
    payload: RecoveryConfirmRequest,
    repo: PostgresAuthRepository = Depends(get_auth_repository),
):
    return repo.confirm_recovery(payload)


@router.post("/recovery/admin-request", status_code=201)
def recovery_admin_request(
    payload: RecoveryAdminRequestCreate,
    repo: PostgresAuthRepository = Depends(get_auth_repository),
):
    return repo.create_admin_recovery_request(payload)
