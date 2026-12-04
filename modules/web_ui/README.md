# Contrato: modules/web_ui

## Descripción General
Interfaz web aislada en PHP 8.5 sobre Apache y JavaScript puro (`frontend_net`), con estética técnica sobria en temas Claro, Oscuro y Sistema. Actúa como BFF/proxy autenticado por sesión hacia `core-tickets`, sin drivers ni acceso de red hacia PostgreSQL.

## Interfaz
- Proxy PHP aislado en [public/proxy_handler.php](./public/proxy_handler.php): protegido contra acceso directo mediante `QUESTDESK_ENTRYPOINT`, expone `destroySessionAndCookie`, `isSessionExpired`, `requireFetchHeader`, `callCoreApi`, endpoints `/?auth=*` (`status`, `login`, `login-password`, `login-nfc`, `recovery-request`, `recovery-validate`, `recovery-confirm`, `recovery-admin-request`, `reset-request`, `reset-confirm`, `logout`) y proxy `/?api=*`.
- Maquetado limpio en [public/index.php](./public/index.php) y diálogos modales en [public/modals.php](./public/modals.php): barra superior con logo clicable hacia Resumen, navegación rápida, nombre y rol del usuario, menú hamburguesa con correo y cambio de tema, Resumen interactivo, tabla/detalle de tickets, vista completa de Usuarios y pantallas de recuperación contextual.
- Internacionalización completa (`Español` / `Inglés`) en [public/i18n.js](./public/i18n.js): diccionarios `I18N_DICT`, traducción de catálogos de BD (`formatStatusLabel`, `formatPriorityLabel`, `formatRoleLabel`, `formatRequestStatusLabel`) y sincronización en vivo (`applyUiLang`).
- Tema, utilidades DOM, `apiJson` y navegación en [public/theme_ui.js](./public/theme_ui.js): persistencia de tema (`system` / `light` / `dark`) en `localStorage`, control de `#userMenuDrawer`, `escapeHtml`, `renderMarkdownPreview`, `showAppView` y `navigateToTicketsWithFilter`.
- Núcleo operativo en [public/app.js](./public/app.js): `clearClientState`, cierre silencioso por inactividad, `checkSession`, `loadCatalogs`, `updateDashboardKPIs`, `loadTickets`, `selectTicket`, `renderBitacoraSections` y modal de edición de bitácora.
- Acceso y recuperación contextual en [public/auth_ui.js](./public/auth_ui.js): login (`Usuario`, `NFC + PIN` con Web NFC, `API Key`), `openRecoveryRequestScreen`, flujo `?recover_token=` (`initRecoveryConfirmView`, `handleRecoveryConfirmSubmit`), `handleRecoveryAdminSubmit` y `handleChangePassword`.
- Administración de cuentas en [public/users_admin.js](./public/users_admin.js): alta/edición con `first_name`/`last_name` separados, emisión de llaves, tarjetas NFC, enlaces de recuperación contextuales, cola de bajas y cola de recuperación sin correo (`ADMIN`).
- Hoja de estilos en [public/style.css](./public/style.css).

## Invariantes
- Ningún secreto (`session_api_key` o API key de sesión) se devuelve al navegador en respuestas JSON; queda confinado en `$_SESSION['api_key']`.
- Ninguna ruta interna de API, ruta de archivos ni temporizador de inactividad se muestra en la interfaz de usuario.
- Todas las respuestas envían CSP restrictiva (`default-src 'self'`, `script-src 'self'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` y `Cache-Control: no-store`.
- Toda ruta en `/?api=*` pasa obligatoriamente por la expresión regular de lista blanca y las mutaciones por sesión exigen la cabecera `X-Requested-With: fetch`.
- Al vencer `SESSION_IDLE_TIMEOUT` (900 s por defecto) o hacer logout, se revoca la `web_session` en backend, se expira `PHPSESSID` con `SameSite=Strict` y se limpia el DOM/memoria del cliente.
- Toda cadena dinámica insertada en HTML pasa por `escapeHtml()` o `textContent`.

## Efectos Secundarios
- Mantiene cookies de sesión PHP (`HttpOnly`, `SameSite=Strict`), preferencia visual `questdesk_theme` en `localStorage` y estado operativo en memoria.
- Realiza peticiones HTTP síncronas desde PHP hacia `CORE_API_URL` dentro de `frontend_net`.

## Verificación
- Sintaxis PHP y JS: `docker exec tickets_web_ui php -l /var/www/html/index.php`, `docker exec tickets_web_ui php -l /var/www/html/proxy_handler.php` y `node --check modules/web_ui/public/*.js`.
- Pruebas de proxy y acceso vía web: `docker exec tickets_core_api pytest -v tests/test_web_proxy.py tests/test_auth_methods.py tests/test_recovery_and_names.py`.
