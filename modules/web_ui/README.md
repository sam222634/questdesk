# Contrato: modules/web_ui

## Descripción General
Interfaz web aislada en PHP 8.5 sobre Apache y JavaScript puro (`frontend_net`). Actúa como BFF/proxy autenticado por sesión hacia `core-tickets`, sin drivers ni acceso de red hacia PostgreSQL.

## Interfaz
- Proxy PHP y maquetado en [public/index.php](./public/index.php): `destroySessionAndCookie`, `isSessionExpired`, `requireFetchHeader`, `callCoreApi`, endpoints `/?auth=*` (`status`, `login`, `login-password`, `login-nfc`, `reset-request`, `reset-confirm`, `logout`) y proxy `/?api=*`.
- Núcleo de tablero e inspector en [public/app.js](./public/app.js): `clearClientState`, `resetIdleTimer`, `handleExpiredSession`, `checkSession`, `loadCatalogs`, `updateDashboardKPIs`, `loadTickets`, `selectTicket`, `renderBitacoraSections`, `saveBitacoraSection`.
- Flujos de acceso y recuperación en [public/auth_ui.js](./public/auth_ui.js): `handleLogin`, `handlePasswordLogin`, `handleNfcLogin`, `readWebNfcToken`, `handleResetRequest`, `handleResetConfirm`, `handleChangePassword`.
- Panel de administración de cuentas en [public/users_admin.js](./public/users_admin.js): `loadUsersAdminData`, `submitUserForm`, `openUserKeys`, `openUserNfcCards`, `renderDeletionRequests`.
- Hoja de estilos en [public/style.css](./public/style.css).

## Invariantes
- Ningún secreto (`session_api_key` o API key de sesión) se devuelve al navegador en respuestas JSON; queda confinado en `$_SESSION['api_key']`.
- Todas las respuestas envían CSP restrictiva (`script-src 'self'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` y `Cache-Control: no-store`.
- Toda ruta en `/?api=*` pasa obligatoriamente por la expresión regular de lista blanca y las mutaciones por sesión exigen la cabecera `X-Requested-With: fetch`.
- Al vencer `SESSION_IDLE_TIMEOUT` (900 s por defecto) o hacer logout, se revoca la `web_session` en backend, se expira `PHPSESSID` con `SameSite=Strict` y se limpia el DOM/memoria del cliente.
- Toda cadena dinámica insertada en HTML pasa por `escapeHtml()` o `textContent`.

## Efectos Secundarios
- Mantiene cookies de sesión PHP (`HttpOnly`, `SameSite=Strict`) y estado en memoria en el navegador (limpiado al cerrar sesión o expirar).
- Realiza peticiones HTTP síncronas desde PHP hacia `CORE_API_URL` dentro de `frontend_net`.

## Verificación
- Sintaxis PHP y JS: `docker exec tickets_web_ui php -l /var/www/html/index.php` y `node --check modules/web_ui/public/*.js`.
- Pruebas de proxy y acceso vía web: `docker exec tickets_core_api pytest -v tests/test_web_proxy.py tests/test_auth_methods.py`.
