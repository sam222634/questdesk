from datetime import datetime
from typing import Literal, Any, Dict, Optional
from uuid import UUID
from pydantic import BaseModel, Field


class AuthenticatedUser(BaseModel):
    user_id: int
    user_uuid: UUID
    username: str
    display_name: str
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


class TicketAssignUpdate(BaseModel):
    target_user_uuid: UUID = Field(..., description="UUID opaco del compañero o subordinado al que se delega")
    notes: Optional[str] = None


class WorkLogCreate(BaseModel):
    started_at: Optional[datetime] = None
    ended_at: Optional[datetime] = None
    notes: Optional[str] = None


class BitacoraSectionUpdate(BaseModel):
    content: str = Field(..., max_length=20000, description="Texto Markdown del bloque (sin HTML ni encabezados nivel 1-2)")
    mode: Literal["replace", "append"] = Field(default="replace", description="Reemplazar el bloque o agregar al final")


class UserCreate(BaseModel):
    username: str = Field(..., min_length=3, max_length=50, pattern=r"^[a-zA-Z0-9._-]+$")
    display_name: str = Field(..., min_length=2, max_length=100)
    email: Optional[str] = Field(default=None, max_length=255)
    role: Literal["ADMIN", "SUPERVISOR", "AGENT"] = "AGENT"
    manager_uuid: Optional[UUID] = None
    can_manage_users: bool = False
    device_label: str = Field(default="default", min_length=1, max_length=50)
    generate_initial_key: bool = True


class UserUpdate(BaseModel):
    display_name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    email: Optional[str] = Field(default=None, max_length=255)
    role: Optional[Literal["ADMIN", "SUPERVISOR", "AGENT"]] = None
    manager_uuid: Optional[UUID] = None
    clear_manager: bool = False
    can_manage_users: Optional[bool] = None
    is_active: Optional[bool] = None


class ApiKeyCreate(BaseModel):
    device_label: str = Field(default="default", min_length=1, max_length=50)


class DeletionRequestCreate(BaseModel):
    reason: str = Field(..., min_length=5, max_length=500)


class DeletionRequestDecision(BaseModel):
    decision: Literal["APPROVED", "REJECTED"]
    review_notes: Optional[str] = Field(default=None, max_length=500)
