from datetime import datetime
from typing import Literal, Any, Dict, Optional
from uuid import UUID
import re
from pydantic import BaseModel, Field, field_validator, model_validator

_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_HTML_TAG_RE = re.compile(r"<\s*/?\s*[a-zA-Z!?]")
_DANGEROUS_URI_RE = re.compile(r"(?i)\b(?:javascript|vbscript|data)\s*:")


def _validate_safe_text(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    if _CONTROL_CHARS_RE.search(value):
        raise ValueError("El texto contiene caracteres de control no permitidos.")
    if _HTML_TAG_RE.search(value):
        raise ValueError("No se permiten etiquetas HTML ni scripts en este campo.")
    if _DANGEROUS_URI_RE.search(value):
        raise ValueError("No se permiten esquemas javascript:, vbscript: o data:.")
    return value


class AuthenticatedUser(BaseModel):
    user_id: int
    user_uuid: UUID
    username: str
    first_name: str = ""
    last_name: str = ""
    display_name: str
    email: Optional[str] = None
    role: str
    can_manage_users: bool = False


class TicketCreate(BaseModel):
    title: str = Field(..., min_length=3, max_length=255)
    description: str = Field(..., min_length=1)
    queue_slug: str = Field(default="general")
    priority_name: str = Field(default="MEDIUM")
    estimated_points: int = Field(default=1, ge=1, le=10)
    assignee_uuid: Optional[UUID] = Field(
        default=None,
        description="UUID opaco del usuario responsable (si se omite, se asigna al solicitante actual)",
    )
    channel: str = Field(default="API")
    sender_email: Optional[str] = None
    message_id: Optional[str] = None
    raw_headers: Optional[Dict[str, Any]] = None

    @field_validator("title", "description")
    @classmethod
    def check_safe_ticket_text(cls, v: str) -> str:
        return _validate_safe_text(v)


class EmailWebhookPayload(BaseModel):
    subject: str = Field(..., min_length=1, max_length=255)
    body: str = Field(default="Sin contenido en el cuerpo del correo.")
    sender: str = Field(..., min_length=3, max_length=255)
    message_id: Optional[str] = None
    queue_slug: str = Field(default="general")
    priority_name: str = Field(default="MEDIUM")
    estimated_points: int = Field(default=1, ge=1, le=10)
    assignee_uuid: Optional[UUID] = None
    headers: Optional[Dict[str, Any]] = None


class TicketStatusUpdate(BaseModel):
    status_name: str = Field(..., description="NEW, ASSIGNED, IN_PROGRESS, BLOCKED, RESOLVED, CLOSED")
    notes: Optional[str] = None

    @field_validator("notes")
    @classmethod
    def check_safe_notes(cls, v: Optional[str]) -> Optional[str]:
        return _validate_safe_text(v)


class TicketPriorityUpdate(BaseModel):
    priority_name: str = Field(..., min_length=2, max_length=32, description="LOW, MEDIUM, HIGH, CRITICAL")
    notes: Optional[str] = Field(default=None, max_length=500)

    @field_validator("notes")
    @classmethod
    def check_safe_notes(cls, v: Optional[str]) -> Optional[str]:
        return _validate_safe_text(v)


class TicketAssignUpdate(BaseModel):
    target_user_uuid: UUID = Field(..., description="UUID opaco del compañero o subordinado al que se delega")
    notes: Optional[str] = None

    @field_validator("notes")
    @classmethod
    def check_safe_notes(cls, v: Optional[str]) -> Optional[str]:
        return _validate_safe_text(v)


class WorkLogCreate(BaseModel):
    started_at: Optional[datetime] = None
    ended_at: Optional[datetime] = None
    notes: Optional[str] = None

    @field_validator("notes")
    @classmethod
    def check_safe_notes(cls, v: Optional[str]) -> Optional[str]:
        return _validate_safe_text(v)


class BitacoraSectionUpdate(BaseModel):
    content: str = Field(..., max_length=20000, description="Texto Markdown del bloque (sin HTML ni encabezados nivel 1-2)")
    mode: Literal["replace", "append"] = Field(default="replace", description="Reemplazar el bloque o agregar al final")


class UserCreate(BaseModel):
    username: str = Field(..., min_length=3, max_length=50, pattern=r"^[a-zA-Z0-9._-]+$")
    first_name: Optional[str] = Field(default=None, min_length=1, max_length=60)
    last_name: Optional[str] = Field(default=None, max_length=60)
    display_name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    email: Optional[str] = Field(default=None, max_length=255)
    role: Literal["ADMIN", "SUPERVISOR", "AGENT"] = "AGENT"
    manager_uuid: Optional[UUID] = None
    can_manage_users: bool = False
    device_label: str = Field(default="default", min_length=1, max_length=50)
    generate_initial_key: bool = True

    @field_validator("first_name", "last_name", "display_name", "device_label")
    @classmethod
    def check_safe_user_fields(cls, v: Optional[str]) -> Optional[str]:
        return _validate_safe_text(v)

    @model_validator(mode="after")
    def sync_name_fields(self) -> "UserCreate":
        fn = (self.first_name or "").strip()
        ln = (self.last_name or "").strip()
        dn = (self.display_name or "").strip()
        if not fn and not dn:
            raise ValueError("Debes indicar el nombre del usuario.")
        if not fn and dn:
            parts = dn.split(None, 1)
            fn = parts[0]
            ln = parts[1] if len(parts) > 1 else ""
        if not dn:
            dn = f"{fn} {ln}".strip()
        self.first_name = fn
        self.last_name = ln
        self.display_name = dn
        return self


class UserUpdate(BaseModel):
    first_name: Optional[str] = Field(default=None, min_length=1, max_length=60)
    last_name: Optional[str] = Field(default=None, max_length=60)
    display_name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    email: Optional[str] = Field(default=None, max_length=255)
    role: Optional[Literal["ADMIN", "SUPERVISOR", "AGENT"]] = None
    manager_uuid: Optional[UUID] = None
    clear_manager: bool = False
    can_manage_users: Optional[bool] = None
    is_active: Optional[bool] = None

    @field_validator("first_name", "last_name", "display_name")
    @classmethod
    def check_safe_display_name(cls, v: Optional[str]) -> Optional[str]:
        return _validate_safe_text(v)


class ApiKeyCreate(BaseModel):
    device_label: str = Field(default="default", min_length=1, max_length=50)

    @field_validator("device_label")
    @classmethod
    def check_safe_device_label(cls, v: str) -> str:
        return _validate_safe_text(v)


class DeletionRequestCreate(BaseModel):
    reason: str = Field(..., min_length=5, max_length=500)

    @field_validator("reason")
    @classmethod
    def check_safe_reason(cls, v: str) -> str:
        return _validate_safe_text(v)


class DeletionRequestDecision(BaseModel):
    decision: Literal["APPROVED", "REJECTED"]
    review_notes: Optional[str] = Field(default=None, max_length=500)

    @field_validator("review_notes")
    @classmethod
    def check_safe_review_notes(cls, v: Optional[str]) -> Optional[str]:
        return _validate_safe_text(v)


class PasswordLoginRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=50, pattern=r"^[a-zA-Z0-9._-]+$")
    password: str = Field(..., min_length=1, max_length=128)


class NfcLoginRequest(BaseModel):
    nfc_token: str = Field(..., min_length=8, max_length=256)
    pin: str = Field(..., pattern=r"^[0-9]{4,8}$")


class ChangePasswordRequest(BaseModel):
    current_password: Optional[str] = Field(default=None, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)


class PasswordResetRequest(BaseModel):
    identifier: str = Field(..., min_length=3, max_length=255)

    @field_validator("identifier")
    @classmethod
    def check_safe_identifier(cls, v: str) -> str:
        return _validate_safe_text(v)


class PasswordResetConfirm(BaseModel):
    token: str = Field(..., min_length=16, max_length=256)
    new_password: str = Field(..., min_length=8, max_length=128)


class NfcCardCreate(BaseModel):
    card_label: str = Field(default="tarjeta_principal", min_length=1, max_length=50)
    pin: str = Field(..., pattern=r"^[0-9]{4,8}$")

    @field_validator("card_label")
    @classmethod
    def check_safe_card_label(cls, v: str) -> str:
        return _validate_safe_text(v)


class RecoveryRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=255, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    credential_type: Literal["PASSWORD", "NFC_PIN", "API_KEY"] = "PASSWORD"


class RecoveryValidateRequest(BaseModel):
    token: str = Field(..., min_length=16, max_length=256)


class RecoveryConfirmRequest(BaseModel):
    token: str = Field(..., min_length=16, max_length=256)
    new_value: Optional[str] = Field(default=None, max_length=128)
    confirm_value: Optional[str] = Field(default=None, max_length=128)
    device_label: str = Field(default="recuperada", min_length=1, max_length=50)

    @field_validator("device_label")
    @classmethod
    def check_safe_device_label(cls, v: str) -> str:
        return _validate_safe_text(v)


class RecoveryAdminRequestCreate(BaseModel):
    first_name: str = Field(..., min_length=2, max_length=60)
    last_name: str = Field(..., min_length=2, max_length=60)
    username: Optional[str] = Field(default=None, max_length=50)
    credential_type: Literal["PASSWORD", "NFC_PIN", "API_KEY"]
    notes: Optional[str] = Field(default=None, max_length=500)

    @field_validator("first_name", "last_name", "username", "notes")
    @classmethod
    def check_safe_recovery_req(cls, v: Optional[str]) -> Optional[str]:
        return _validate_safe_text(v)


class RecoveryAdminDecision(BaseModel):
    decision: Literal["RESOLVED", "REJECTED"]
    review_notes: Optional[str] = Field(default=None, max_length=500)

    @field_validator("review_notes")
    @classmethod
    def check_safe_notes(cls, v: Optional[str]) -> Optional[str]:
        return _validate_safe_text(v)


class AdminResetTokenCreate(BaseModel):
    credential_type: Literal["PASSWORD", "NFC_PIN", "API_KEY"] = "PASSWORD"
