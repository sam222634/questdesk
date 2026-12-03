# Especificación de Arquitectura: Sistema Modular de Tickets Ciberfísico, Documental y Gamificado (QuestDesk)

> **Estado del documento:** Módulo 1 completado a nivel funcional y de eventos (sincronizado con código real)  
> **Fecha de actualización:** 2026-12-03  
> **Filosofía:** Modularidad estricta, privacidad local (*Local-First*), desacoplamiento por eventos y trazabilidad ACID.

---

## 1. Visión General del Proyecto

QuestDesk integra seis capacidades modulares sobre un núcleo transaccional agnóstico:

1. **Módulo 1 — Core Transaccional (`core_tickets` + PostgreSQL 17):** Gestión formal de tickets, catálogos, tiempos, auditoría inmutable, usuarios/jerarquía, credenciales múltiples y reglas de negocio empresariales.
2. **Bitácora Documental en Markdown (integrada en `core_tickets`):** Generación automática y edición restringida por bloques de archivos `bitacoras/<CODIGO>.md` dentro de la misma transacción ACID del ticket.
3. **Panel Web Aislado (`web_ui` en PHP 8.5):** Interfaz sin acceso directo a PostgreSQL que opera como proxy HTTP con sesión efímera y lista blanca estricta de rutas.
4. **Módulo 2 — Ingestor de Correo (`email_ingestor`, pendiente):** Conector local (Thunderbird webhook o IMAP con token en keyring) hacia `POST /api/v1/tickets/email-webhook`.
5. **Módulo 3/4 — Hardware NFC e-Paper y Orquestador de Enfoque (pendientes):** Suscriptores al canal `pg_notify('ticket_events', ...)` para actualizar tarjetas pasivas Waveshare NFC y preparar el entorno de trabajo al pasar un ticket a `IN_PROGRESS`.
6. **Módulo 5/6 — IA Local Auditora (Ollama) y Motor RPG (pendientes):** Suscriptores a `ticket.status_changed` (`RESOLVED`) para evaluar la bitácora Markdown y calcular experiencia/misiones en un esquema desacoplado.

---

## 2. Decisiones de Diseño Consolidadas

### A. PostgreSQL para Estado Transaccional + Markdown para Bitácora
* **PostgreSQL 17** almacena identidad, credenciales, estados, asignaciones, sesiones de tiempo (`ticket_work_logs`), auditoría inmutable (`ticket_audit_log`) y emisión de eventos (`pg_notify`).
* **Markdown** (`bitacoras/<CODIGO>.md`) almacena la bitácora cualitativa con escritura atómica (`write_bitacora_atomic`), frontmatter sincronizado y edición restringida a tres bloques (`investigacion`, `causa_raiz`, `solucion`). La sección 1 (`descripcion`) y la estructura de encabezados son de solo lectura; el servidor rechaza HTML, esquemas `javascript:`/`vbscript:`/`data:` y encabezados `#`/`##`.
* **Nota sobre `modules/markdown_logger`:** La generación y sincronización básica ya se ejecuta de forma síncrona dentro de `core_tickets` para garantizar atomicidad Todo-o-Nada junto con PostgreSQL. La carpeta `markdown_logger/` queda reservada para una sincronización secundaria asíncrona (por ejemplo, exportación o espejo en Obsidian escuchando `ticket_events`).

### B. Modelo de Seguridad, Acceso y Reglas Empresariales
* **Separación de redes (`docker-compose.yml`):** `db` solo escucha en `backend_db_net`; `core-tickets` conecta `backend_db_net` y `frontend_net`; `web-ui` solo vive en `frontend_net` sin drivers ni credenciales de BD.
* **Autenticación múltiple (`auth_crypto.py` + `auth_repo.py`):**
  * **API Key (`X-API-Key`):** tokens `qd_...` almacenados como SHA-256 en `user_credentials`.
  * **Usuario y Contraseña:** hash **Argon2id** en `user_passwords` + sesiones web efímeras (`web_session`) revocables al salir o expirar.
  * **Tarjeta NFC + PIN:** token opaco `qdnfc_...` (SHA-256) + PIN numérico de 4–8 dígitos (**Argon2id**) en `user_nfc_tokens`.
  * **Política anti fuerza bruta (3 + 5 min + 3):** 3 fallos activan espera de 5 minutos (`429`), los intentos 4 y 5 notifican los restantes (`401`) y el fallo 6 bloquea la cuenta (`423`) antes de invocar Argon2id; solo `ADMIN` puede desbloquear (`POST /api/v1/users/{uuid}/unlock`).
  * **Recuperación temporal:** tokens `qdrst_...` de un solo uso (SHA-256, 30 min) en `password_reset_tokens`, enviables por SMTP opcional o emitidos por `ADMIN`/gestor.
* **Control de acceso y ciclo del ticket:**
  * `QUESTDESK_MODE=enterprise` (por defecto) prohíbe la autoasignación; todo ticket nace en `ASSIGNED`.
  * Solo el responsable actual (o `ADMIN`) puede modificar estado, tiempo, bitácora o delegación (`fn_assert_ticket_write`). Quien delega conserva lectura únicamente, y el responsable actual puede devolver el ticket a quien se lo asignó (`fn_get_last_delegator`).
  * Solo `ADMIN` tiene CRUD completo y puede desactivar usuarios o aprobar solicitudes de baja (`user_deletion_requests`); los usuarios con `can_manage_users=true` crean/editan cuentas no administradores, emiten/revocan llaves y envían solicitudes de baja.

---

## 3. Diagrama de Arquitectura

```mermaid
flowchart TD
    subgraph INGRESS["Capa de Entrada"]
        WEB["Panel Web PHP :8080 (127.0.0.3)"] -->|"frontend_net + X-API-Key"| API["Core API FastAPI :8000"]
        CLI["CLI / Thunderbird Webhook"] -->|"127.0.0.1:8000 + X-API-Key"| API
    end

    subgraph CORE["Módulo 1: Core de Tickets"]
        API -->|"psycopg_pool (backend_db_net)"| DB[("PostgreSQL 17 :5433")]
        API -->|"Transacción ACID"| MD["bitacoras/CODIGO.md"]
        DB -->|"LISTEN/NOTIFY ticket_events"| BUS["Bus de Eventos JSON"]
    end

    subgraph NEXT["Módulos 2–6 (Consumidores Desacoplados)"]
        BUS -->|"ticket.status_changed (IN_PROGRESS)"| NFC["Grabador Waveshare NFC e-Paper / Focus"]
        BUS -->|"ticket.status_changed (RESOLVED)"| AI["Ollama Auditor + Motor RPG"]
        BUS -->|"ticket.created / updated"| SYNC["Espejo Asíncrono Obsidian (opcional)"]
    end
```

---

## 4. Esquema de Base de Datos Implementado (15 Tablas)

Las definiciones exactas residen en [database/01_schema.sql](./database/01_schema.sql) y [database/02_functions_and_views.sql](./database/02_functions_and_views.sql), más las migraciones incrementales `03_` a `05_`:

1. **Identidad, Credenciales y Seguridad (7 tablas):**
   * `users`: identidad pública (`id`, `user_uuid`, `username`, `display_name`, `email`, `is_active`).
   * `user_credentials`: llaves API por dispositivo y sesiones efímeras (`device_label`, `api_key_hash`, `is_revoked`).
   * `user_hierarchy`: rol (`ADMIN`, `SUPERVISOR`, `AGENT`), `manager_id` y `can_manage_users`.
   * `user_deletion_requests`: solicitudes de baja (`request_uuid`, `target_user_id`, `requested_by_user_id`, `status`, `reviewed_by_user_id`).
   * `user_passwords`: hash Argon2id y estado de bloqueo (`failed_attempts`, `locked_until`, `is_locked`).
   * `password_reset_tokens`: tokens temporales de un solo uso (`token_hash`, `expires_at`, `used_at`).
   * `user_nfc_tokens`: credenciales NFC opacas + PIN Argon2id (`card_label`, `token_hash`, `pin_hash`, `is_locked`, `is_revoked`).
2. **Catálogos (3 tablas):**
   * `ticket_queues` (con contador secuencial `next_seq` y `prefix`), `ticket_statuses` (`NEW`, `ASSIGNED`, `IN_PROGRESS`, `BLOCKED`, `RESOLVED`, `CLOSED`) y `ticket_priorities` (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`).
3. **Núcleo de Tickets y Trazabilidad (5 tablas):**
   * `tickets`: entidad central (`ticket_code`, `title`, `description`, `queue_id`, `status_id`, `priority_id`, `assigned_user_id`, `estimated_points`).
   * `ticket_sources`: canal de origen y detección de duplicados (`channel`, `sender_email`, `message_id`, `raw_headers`).
   * `ticket_work_logs`: bloques de tiempo por usuario con `duration_minutes` calculado en PostgreSQL.
   * `ticket_documents`: referencia a documentos asociados (`MARKDOWN_BITACORA`, `uri`).
   * `ticket_audit_log`: registro inmutable (`CREATED`, `STATUS_CHANGED`, `ASSIGNED`, `TIME_LOGGED`, `BITACORA_UPDATED`).

---

## 5. Contrato de Eventos `pg_notify` (`ticket_events`)

El trigger `trg_ticket_events` ejecuta `notify_ticket_event()` tras cada `INSERT` o `UPDATE` en `tickets` y emite un JSON semántico **sin exponer llaves primarias internas**:

```json
{
  "event": "ticket.status_changed",
  "ticket_code": "DEV-0001",
  "status_name": "IN_PROGRESS",
  "is_closed": false,
  "queue_slug": "dev",
  "queue_name": "Desarrollo",
  "priority_name": "HIGH",
  "priority_weight": 3,
  "assignee_uuid": "7cce667b-02a3-4a4a-9e79-36865e6cdd46",
  "assignee_username": "agente_a",
  "estimated_points": 3,
  "timestamp": "2026-12-03T09:50:00Z"
}
```

Eventos emitidos: `ticket.created`, `ticket.status_changed`, `ticket.assigned`, `ticket.updated`.

---

## 6. Hoja de Ruta Vigente

1. **Módulo 1 (Core + Web UI + Seguridad):** Completado funcionalmente. Pendiente **Fase 4B** (rediseño visual de alineación, proporciones de modales y espaciado en `web_ui`).
2. **Módulo 2 (`email_ingestor`):** Filtro de Thunderbird o conector IMAP seguro hacia `/api/v1/tickets/email-webhook`.
3. **Módulo 3/4 (NFC e-Paper y Focus Engine):** Consumidor Python de `ticket_events` para grabar pantalla Waveshare y activar entorno de concentración.
4. **Módulo 5/6 (Ollama + RPG):** Consumidor de `ticket.status_changed` (`RESOLVED`) para auditoría de bitácoras y progresión gamificada.
