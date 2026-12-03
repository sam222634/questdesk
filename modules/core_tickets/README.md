# Contrato: modules/core_tickets

## Descripción General
Servicio API REST (FastAPI + Python 3.13) y cliente CLI de QuestDesk. Orquesta transacciones ACID sobre PostgreSQL mediante `psycopg_pool`, aplica reglas de negocio empresariales, gestiona usuarios y credenciales Argon2id/NFC, y mantiene sincronizadas las bitácoras Markdown.

## Interfaz
- Aplicación FastAPI y ciclo de vida en [app/main.py](./app/main.py): `app`, `lifespan`, `get_authenticated_profile` (`GET /api/v1/auth/me`), `healthcheck` (`GET /health`).
- Pool de conexiones en [app/database.py](./app/database.py): `init_db_pool`, `close_db_pool`, `get_db_connection`.
- Criptografía y autenticación en [app/auth_crypto.py](./app/auth_crypto.py) y [app/security.py](./app/security.py): `hash_secret`, `verify_secret`, `sha256_hex`, `get_current_user`.
- Routers HTTP:
  - [app/routers/auth.py](./app/routers/auth.py): `/api/v1/auth/*` (`login-password`, `login-nfc`, `logout`, `change-password`, `password-reset/request`, `password-reset/confirm`).
  - [app/routers/catalogs.py](./app/routers/catalogs.py): `GET /api/v1/catalogs`.
  - [app/routers/tickets.py](./app/routers/tickets.py): `/api/v1/tickets/*` (`summary`, `email-webhook`, CRUD de estado, delegación, sesiones de trabajo y bitácora por secciones).
  - [app/routers/users.py](./app/routers/users.py): `/api/v1/users/*` (CRUD, llaves API, solicitudes de baja, desbloqueo, token de recuperación y tarjetas NFC).
- Repositorios en [app/repositories/](./app/repositories/__init__.py): `PostgresTicketRepository`, `PostgresUserRepository`, `PostgresAuthRepository` y `translate_pg_error`.
- Bitácoras en [app/markdown_gen.py](./app/markdown_gen.py): `generate_bitacora_markdown`, `update_bitacora_status`, `parse_bitacora_sections`, `apply_section_update`, `write_bitacora_atomic`.
- Validación de entrada en [app/schemas.py](./app/schemas.py): `_validate_safe_text` y modelos Pydantic.
- Cliente CLI en [cli.py](./cli.py): subcomandos `list`, `new`, `start`, `done`, `delegate`, `users`, `bitacora`.

## Invariantes
- Toda escritura sobre tickets, usuarios o credenciales se ejecuta dentro de transacciones ACID y traduce errores PostgreSQL con `translate_pg_error`.
- En modo `QUESTDESK_MODE=enterprise` se rechaza la autoasignación en creación y delegación; al asignar, el ticket pasa a `ASSIGNED` y se cierran sesiones abiertas previas.
- Solo el responsable actual o `ADMIN` puede mutar un ticket; un gestor (`can_manage_users`) no puede escalar privilegios ni desactivar usuarios directamente.
- Contraseñas y PINs se almacenan únicamente con Argon2id y respetan el bloqueo `3 intentos -> 5 min (429) -> 3 intentos -> bloqueo (423)` evaluado antes de verificar el hash.
- `_validate_safe_text` y `sanitize_section_content` rechazan HTML, caracteres de control y esquemas peligrosos en entradas de usuario; la bitácora solo permite editar las secciones `investigacion`, `causa_raiz` y `solucion`.

## Efectos Secundarios
- Crea y actualiza archivos `.md` atómicamente en `settings.bitacoras_dir` (`bitacoras/<CODIGO>.md`).
- Emite y revoca credenciales opacas en `user_credentials` (incluyendo sesiones `web_session`) y tarjetas NFC en `user_nfc_tokens`.
- Envía correos SMTP en recuperación de contraseña únicamente cuando `SMTP_HOST` está configurado.

## Verificación
- Ejecutar suite completa dentro del contenedor: `docker exec tickets_core_api pytest -v`.
