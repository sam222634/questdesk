# Sistema Modular de Tickets Ciberfísico y Gamificado

Sistema de código abierto diseñado bajo una arquitectura modular orientada a eventos. Combina un núcleo empresarial de gestión de tickets (PostgreSQL + API REST) con generación automática de bitácoras en Markdown, integración de tarjetas de tinta electrónica pasivas (Waveshare NFC e-Paper), automatización de enfoque y un motor de progresión RPG asistido por IA local.

## Estructura del Proyecto

```text
.
├── ARQUITECTURA_PROYECTO.md   # Especificación detallada de arquitectura y módulos
├── LICENSE                    # Licencia Apache 2.0
├── docker-compose.yml         # Orquestación aislada de contenedores
├── database/                  # Scripts DDL, funciones SQL y migraciones PostgreSQL
├── bitacoras/                 # Archivos Markdown generados por cada ticket
└── modules/
    ├── core_tickets/          # Módulo 1: API REST FastAPI, bitácoras MD y CLI
    ├── web_ui/                # Panel Web PHP 8.5 sin acceso directo a BD
    ├── email_ingestor/        # Módulo 2 (pendiente): Ingesta de correo
    └── markdown_logger/       # Módulo opcional (pendiente): Espejo asíncrono
```

## Contratos por Componente

| Componente | Contrato | Alcance |
| :--- | :--- | :--- |
| Base de datos | [database/README.md](./database/README.md) | Esquema de 15 tablas, funciones PL/pgSQL, migraciones y evento `pg_notify` |
| Núcleo API y CLI | [modules/core_tickets/README.md](./modules/core_tickets/README.md) | Endpoints REST, autenticación Argon2id/NFC/API Key, bitácoras y pruebas `pytest` |
| Panel Web PHP | [modules/web_ui/README.md](./modules/web_ui/README.md) | Proxy con lista blanca, sesión efímera con inactividad y clientes JS |

## Principios Clave

1. **Aislamiento por Contenedores (Docker):** Cada servicio se ejecuta con sus propias dependencias sin contaminar el sistema operativo anfitrión.
2. **Separación de Datos:** PostgreSQL gestiona los datos cuantitativos, estados y auditoría transaccional; Markdown almacena la bitácora cualitativa de resolución.
3. **Privacidad Local (*Local-First*):** Sin dependencia de servicios en la nube. Integración con modelos locales vía Ollama y webhooks locales.

## Licencia

Distribuido bajo la licencia **Apache 2.0**. Consulta el archivo [LICENSE](./LICENSE) para más detalles.

## Reglas de negocio de tickets

- `QUESTDESK_MODE=enterprise` (por defecto): todo ticket se crea asignado a otro usuario; no existe autoasignación. Un usuario sin subordinados (AGENT) no puede crear tickets.
- `QUESTDESK_MODE=personal`: el usuario puede crearse tickets a sí mismo.
- Al asignar o reasignar, el ticket pasa de `NEW` a `ASSIGNED` y se cierran las sesiones de tiempo abiertas del responsable anterior. No se pueden asignar tickets resueltos o cerrados.
- Solo el responsable actual (o ADMIN) modifica estado, tiempo, bitácora y delegación. Quien delegó conserva acceso de solo lectura (`can_edit: false`).
- Los KPIs del dashboard se calculan en PostgreSQL mediante `GET /api/v1/tickets/summary` sobre todos los tickets autorizados; los filtros de área, estado y "Incluir resueltos y cerrados" solo afectan la tabla.
- Devolución: el responsable actual puede devolver el ticket a quien se lo asignó (último `CREATED`/`ASSIGNED` activo y distinto al responsable actual en auditoría), además de delegar a sus subordinados. Un ADMIN puede reasignarlo a cualquiera.
- Bitácora: la estructura (frontmatter, título y encabezados) es fija. Solo se modifican o agregan bloques de texto en las secciones 2, 3 y 4 mediante `PUT /api/v1/tickets/{codigo}/bitacora/sections/{seccion}` (`investigacion`, `causa_raiz`, `solucion`; `mode`: `replace` o `append`). La sección 1 es de solo lectura. El servidor rechaza HTML, enlaces `javascript:`/`vbscript:`/`data:`, encabezados nivel 1-2, bloques de código sin cerrar y textos de más de 20000 caracteres. La interfaz escapa todo el contenido y `index.php` envía una Content-Security-Policy restrictiva.
- Sesión web: el panel PHP (`web-ui`) envía cabeceras `Cache-Control: no-store`, valida `X-Requested-With: fetch` en mutaciones, expira explícitamente la cookie al cerrar sesión y cierra automáticamente la sesión tras `SESSION_IDLE_TIMEOUT` segundos de inactividad (900 s / 15 min por defecto), limpiando el estado en memoria del cliente.
- Usuarios, API keys y solicitudes de baja: solo `ADMIN` tiene CRUD completo y puede desactivar usuarios o aprobar bajas (`DELETE /api/v1/users/{uuid}`, `PATCH /api/v1/users/deletion-requests/{request_uuid}`). Los usuarios con `can_manage_users=true` pueden crear/editar usuarios no administradores, emitir/revocar sus API keys (mostradas una única vez y guardadas como SHA-256) y enviar solicitudes de baja al administrador (`POST /api/v1/users/{uuid}/deletion-requests`).
- Autenticación, bloqueo y protección anti-script: la web soporta acceso con **Usuario y Contraseña** (`Argon2id`), **Tarjeta NFC + PIN** (token opaco SHA-256 + PIN `Argon2id`) y **API Key**, además de recuperación con token temporal de 30 minutos (`SMTP` opcional o generado por `ADMIN`/gestor). Tres intentos fallidos activan una espera de 5 minutos (`429`); tres fallos más bloquean el acceso (`423`) hasta que un `ADMIN` desbloquee (`POST /api/v1/users/{uuid}/unlock`). Todos los campos de texto validan contra HTML/scripts y todas las consultas SQL usan parámetros enlazados.
- Pruebas automatizadas: ejecutar `docker exec tickets_core_api pytest -v` (requiere definir `QUESTDESK_API_KEY` si se usa la CLI `./modules/core_tickets/cli.py`).
