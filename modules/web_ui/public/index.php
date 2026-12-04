<?php
declare(strict_types=1);

define('QUESTDESK_ENTRYPOINT', true);
require __DIR__ . '/proxy_handler.php';
?>
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>QuestDesk — Consola Operativa</title>
  <link rel="stylesheet" href="/style.css" />
</head>
<body>
  <div id="loginScreen" class="auth-screen" style="display:none;">
    <div class="card auth-card">
      <div class="auth-head">
        <div>
          <h1>QuestDesk</h1>
          <div class="mut sm" data-i18n="app.tagline">Consola operativa de tickets</div>
        </div>
        <div class="row" style="gap:6px;flex-wrap:nowrap;">
          <select id="langSelectAuth" class="theme-select" style="min-width:96px;" aria-label="Idioma">
            <option value="es" data-i18n="lang.es">Español</option>
            <option value="en" data-i18n="lang.en">Inglés</option>
          </select>
          <select id="themeSelectAuth" class="theme-select" style="min-width:96px;" aria-label="Tema de la interfaz">
            <option value="system" data-i18n="theme.system">Sistema</option>
            <option value="light" data-i18n="theme.light">Claro</option>
            <option value="dark" data-i18n="theme.dark">Oscuro</option>
          </select>
        </div>
      </div>

      <div id="loginError" class="alert" role="alert" style="display:none;margin-top:12px;"></div>
      <div id="loginNotice" class="alert info" role="status" style="display:none;margin-top:12px;"></div>

      <div class="tabs">
        <button type="button" class="login-tab-btn on" data-login-tab="tabLoginPassword" data-i18n="auth.tab.password">Usuario</button>
        <button type="button" class="login-tab-btn" data-login-tab="tabLoginNfc" data-i18n="auth.tab.nfc">NFC + PIN</button>
        <button type="button" class="login-tab-btn" data-login-tab="tabLoginApiKey" data-i18n="auth.tab.apikey">API Key</button>
      </div>

      <div id="tabLoginPassword" class="login-tab-pane">
        <form id="loginPasswordForm">
          <div class="f">
            <label for="loginUsername" data-i18n="auth.userOrEmail">Usuario o correo</label>
            <input type="text" id="loginUsername" required autocomplete="username" data-i18n-placeholder="auth.userPlaceholder" placeholder="usuario" />
          </div>
          <div class="f">
            <label for="loginPassword" data-i18n="auth.password">Contraseña</label>
            <input type="password" id="loginPassword" required autocomplete="current-password" data-i18n-placeholder="auth.passwordPlaceholder" placeholder="Contraseña" />
          </div>
          <button type="submit" class="pri" style="width:100%;" data-i18n="auth.signIn">Iniciar sesión</button>
        </form>
        <div class="row" style="margin-top:12px;">
          <button type="button" class="lnk" data-open-recovery="PASSWORD" data-i18n="auth.recoverPassword">Recuperar contraseña</button>
        </div>
      </div>

      <div id="tabLoginNfc" class="login-tab-pane" style="display:none;">
        <form id="loginNfcForm">
          <div class="f">
            <label for="loginNfcToken" data-i18n="auth.nfcToken">Token de tarjeta NFC</label>
            <input type="password" id="loginNfcToken" class="mono" required autocomplete="off" placeholder="qdnfc_..." />
          </div>
          <button type="button" id="btnScanWebNfc" style="display:none;width:100%;margin-bottom:12px;" data-i18n="auth.scanNfc">Leer tarjeta con dispositivo</button>
          <div class="f">
            <label for="loginNfcPin" data-i18n="auth.nfcPin">PIN numérico</label>
            <input type="password" id="loginNfcPin" required inputmode="numeric" maxlength="8" autocomplete="off" data-i18n-placeholder="auth.nfcPinPlaceholder" placeholder="4 a 8 dígitos" />
          </div>
          <button type="submit" class="pri" style="width:100%;" data-i18n="auth.signInNfc">Acceder con NFC</button>
        </form>
        <div class="row" style="margin-top:12px;">
          <button type="button" class="lnk" data-open-recovery="NFC_PIN" data-i18n="auth.recoverPin">Recuperar PIN NFC</button>
        </div>
      </div>

      <div id="tabLoginApiKey" class="login-tab-pane" style="display:none;">
        <form id="loginForm">
          <div class="f">
            <label for="loginApiKey" data-i18n="auth.apiKeyLabel">Clave de acceso (API Key)</label>
            <input type="password" id="loginApiKey" class="mono" required autocomplete="off" placeholder="qd_..." />
          </div>
          <button type="submit" class="pri" style="width:100%;" data-i18n="auth.signInApiKey">Acceder con API Key</button>
        </form>
        <div class="row" style="margin-top:12px;">
          <button type="button" class="lnk" data-open-recovery="API_KEY" data-i18n="auth.recoverApiKey">Recuperar API Key</button>
        </div>
      </div>
    </div>
  </div>

  <div id="recoveryRequestScreen" class="auth-screen" style="display:none;">
    <div class="card auth-card">
      <h1 id="recoveryRequestTitle" data-i18n="rec.titleDefault">Recuperar credencial</h1>
      <p id="recoveryRequestSubtitle" class="mut sm" style="margin:4px 0 16px;"></p>
      <div id="recoveryRequestError" class="alert" role="alert" style="display:none;"></div>
      <div id="recoveryRequestNotice" class="alert info" role="status" style="display:none;"></div>

      <form id="formRecoveryEmail">
        <div class="f">
          <label for="recoveryEmailInput" data-i18n="rec.emailLabel">Correo electrónico registrado</label>
          <input type="email" id="recoveryEmailInput" required placeholder="nombre@empresa.local" />
        </div>
        <button type="submit" class="pri" style="width:100%;" data-i18n="rec.sendLink">Enviar enlace de verificación</button>
      </form>

      <details id="recoveryAdminDetails" class="sec">
        <summary class="mut sm" style="cursor:pointer;" data-i18n="rec.noEmailSummary">No recuerdo mi correo — solicitar asistencia al administrador</summary>
        <form id="formRecoveryAdmin" style="margin-top:12px;">
          <div class="grid2">
            <div class="f">
              <label for="recAdminFirstName" data-i18n="rec.firstName">Nombre</label>
              <input type="text" id="recAdminFirstName" required placeholder="Laura" />
            </div>
            <div class="f">
              <label for="recAdminLastName" data-i18n="rec.lastName">Apellido</label>
              <input type="text" id="recAdminLastName" required placeholder="Castro" />
            </div>
          </div>
          <div class="f">
            <label for="recAdminUsername" data-i18n="rec.approxUser">Usuario aproximado (opcional)</label>
            <input type="text" id="recAdminUsername" placeholder="lcastro" />
          </div>
          <div class="f">
            <label for="recAdminNotes" data-i18n="rec.notes">Motivo o comentario (opcional)</label>
            <input type="text" id="recAdminNotes" data-i18n-placeholder="rec.notesPlaceholder" placeholder="Detalles para identificar tu cuenta" />
          </div>
          <button type="submit" style="width:100%;" data-i18n="rec.sendAdmin">Enviar solicitud al administrador</button>
        </form>
      </details>

      <div class="sec">
        <button type="button" id="btnBackToLogin" class="lnk" data-i18n="rec.backLogin">Volver al inicio de sesión</button>
      </div>
    </div>
  </div>

  <div id="recoveryConfirmScreen" class="auth-screen" style="display:none;">
    <div class="card auth-card">
      <h1 id="recoveryConfirmTitle" data-i18n="rec.confirmTitle">Validar recuperación</h1>
      <p id="recoveryValidateStatus" class="mut sm" style="margin:4px 0 16px;" data-i18n="rec.validating">Validando enlace de seguridad...</p>
      <div id="recoveryConfirmError" class="alert" role="alert" style="display:none;"></div>
      <div id="recoveryConfirmNotice" class="alert ok" role="status" style="display:none;"></div>

      <form id="formRecoveryConfirm" style="display:none;">
        <div id="recPwdFields" style="display:none;">
          <div class="f">
            <label for="recConfirmNewPassword" data-i18n="rec.newPwd">Nueva contraseña (mín. 8 caracteres)</label>
            <input type="password" id="recConfirmNewPassword" minlength="8" autocomplete="new-password" />
          </div>
          <div class="f">
            <label for="recConfirmRepeatPassword" data-i18n="rec.repeatPwd">Confirmar nueva contraseña</label>
            <input type="password" id="recConfirmRepeatPassword" minlength="8" autocomplete="new-password" />
          </div>
        </div>

        <div id="recPinFields" style="display:none;">
          <div class="f">
            <label for="recConfirmNewPin" data-i18n="rec.newPin">Nuevo PIN numérico (4 a 8 dígitos)</label>
            <input type="password" id="recConfirmNewPin" inputmode="numeric" maxlength="8" autocomplete="off" />
          </div>
          <div class="f">
            <label for="recConfirmRepeatPin" data-i18n="rec.repeatPin">Confirmar nuevo PIN</label>
            <input type="password" id="recConfirmRepeatPin" inputmode="numeric" maxlength="8" autocomplete="off" />
          </div>
        </div>

        <div id="recKeyFields" style="display:none;">
          <div class="f">
            <label for="recConfirmDeviceLabel" data-i18n="rec.deviceLabel">Etiqueta de dispositivo</label>
            <input type="text" id="recConfirmDeviceLabel" value="web_recuperada" />
          </div>
        </div>

        <button type="submit" id="btnRecoveryConfirmSubmit" class="pri" style="width:100%;" data-i18n="rec.confirmBtn">Confirmar cambio</button>
      </form>

      <div id="recConfirmApiKeyBox" class="alert info" style="display:none;margin-top:12px;">
        <div class="sm" style="margin-bottom:6px;" data-i18n="rec.newKeyHint">Tu nueva API Key (cópiala ahora, no volverá a mostrarse):</div>
        <div id="recConfirmApiKeyValue" class="mono" style="word-break:break-all;font-weight:600;"></div>
        <button type="button" id="btnCopyRecoveredKey" style="margin-top:8px;" data-i18n="rec.copyKey">Copiar clave</button>
      </div>

      <div class="sec">
        <button type="button" id="btnReturnToLoginAfterRecovery" class="lnk" data-i18n="rec.goLogin">Ir a iniciar sesión</button>
      </div>
    </div>
  </div>

  <div id="appScreen" style="display:none;">
    <header class="top">
      <button type="button" id="btnBrandHome" class="brand-btn">QuestDesk</button>
      <nav class="top-nav" aria-label="Navegación principal">
        <button type="button" data-nav-view="summary" class="on" data-i18n="nav.summary">Resumen</button>
        <button type="button" data-nav-view="tickets" data-i18n="nav.tickets">Tickets</button>
        <button type="button" id="btnNavUsersTop" data-nav-view="users" style="display:none;">
          <span data-i18n="nav.users">Usuarios</span><span id="navUsersPendingTop" class="count-badge zero">0</span>
        </button>
      </nav>
      <span class="sp"></span>
      <button type="button" id="btnOpenNewTicket" class="pri" style="display:none;" data-i18n="nav.newTicket">+ Nuevo ticket</button>
      <div class="user-chip">
        <span id="userDisplayName" class="user-chip-name"></span>
        <span id="userRoleBadge" class="badge"></span>
      </div>
      <button type="button" id="btnUserMenu" class="burger-btn" aria-label="Menú de cuenta" aria-expanded="false">
        <svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
      </button>
    </header>

    <aside id="userMenuDrawer" class="card user-drawer" style="display:none;" aria-label="Menú de usuario">
      <div>
        <div id="drawerDisplayName" style="font-weight:600;"></div>
        <div class="mut sm"><span id="drawerUsername"></span> · <span id="drawerRole"></span></div>
        <div id="drawerEmail" class="mut sm" style="margin-top:4px;word-break:break-word;"></div>
      </div>

      <div class="drawer-nav sec">
        <button type="button" data-nav-view="summary" class="on" data-i18n="nav.summary">Resumen</button>
        <button type="button" data-nav-view="tickets" data-i18n="nav.tickets">Tickets</button>
        <button type="button" id="btnNavUsersDrawer" data-nav-view="users" style="display:none;">
          <span data-i18n="nav.users">Usuarios</span><span id="navUsersPendingDrawer" class="count-badge zero">0</span>
        </button>
      </div>

      <div class="sec">
        <label for="themeSelectDrawer" data-i18n="menu.theme">Tema de pantalla</label>
        <select id="themeSelectDrawer">
          <option value="system" data-i18n="theme.system">Sistema</option>
          <option value="light" data-i18n="theme.light">Claro</option>
          <option value="dark" data-i18n="theme.dark">Oscuro</option>
        </select>
      </div>

      <div class="sec">
        <label for="langSelectDrawer" data-i18n="menu.language">Idioma</label>
        <select id="langSelectDrawer">
          <option value="es" data-i18n="lang.es">Español</option>
          <option value="en" data-i18n="lang.en">Inglés</option>
        </select>
      </div>

      <div class="sec stack" style="gap:8px;">
        <button type="button" id="btnOpenChangePassword" style="width:100%;" data-i18n="menu.changePassword">Cambiar contraseña</button>
        <button type="button" id="btnLogout" class="dng" style="width:100%;" data-i18n="menu.logout">Cerrar sesión</button>
      </div>
    </aside>

    <main class="app-main">
      <div id="errorBox" class="alert" role="alert" style="display:none;margin:0;"></div>

      <section id="viewSummary" class="stack">
        <div class="row">
          <div>
            <h1 data-i18n="summary.title">Resumen operativo</h1>
            <div class="mut sm" data-i18n="summary.sub">Haz clic en cualquier indicador o barra para abrir los tickets filtrados</div>
          </div>
        </div>

        <div class="kpis">
          <button type="button" class="kpi-card clickable" data-kpi-filter="new">
            <span class="mut sm" data-i18n="summary.kpiNew">Nuevos / Asignados</span>
            <b id="kpiNew">0</b>
          </button>
          <button type="button" class="kpi-card clickable" data-kpi-filter="in_progress">
            <span class="mut sm" data-i18n="summary.kpiInProgress">En progreso</span>
            <b id="kpiInProgress">0</b>
          </button>
          <button type="button" class="kpi-card clickable" data-kpi-filter="blocked">
            <span class="mut sm" data-i18n="summary.kpiBlocked">Bloqueados</span>
            <b id="kpiBlocked">0</b>
          </button>
          <button type="button" class="kpi-card clickable" data-kpi-filter="high_prio">
            <span class="mut sm" data-i18n="summary.kpiHighPrio">Alta prioridad</span>
            <b id="kpiHighPrio">0</b>
          </button>
          <button type="button" class="kpi-card clickable" data-kpi-filter="resolved">
            <span class="mut sm" data-i18n="summary.kpiResolved">Resueltos / Cerrados</span>
            <b id="kpiResolved">0</b>
          </button>
          <div class="kpi-card">
            <span class="mut sm" data-i18n="summary.kpiEffort">Esfuerzo acumulado</span>
            <b id="kpiEffort" style="font-size:18px;">0m / 0 pts</b>
          </div>
        </div>

        <div class="card pad">
          <h2 style="margin-bottom:12px;" data-i18n="summary.byPriority">Distribución por prioridad</h2>
          <div id="priorityDistribution" class="stack" style="gap:4px;"></div>
        </div>

        <div class="card pad">
          <h2 style="margin-bottom:12px;" data-i18n="summary.byQueue">Distribución por área</h2>
          <div id="queueDistribution" class="stack" style="gap:4px;"></div>
        </div>

        <div id="summaryPendingSection" class="stack" style="display:none;">
          <h2 data-i18n="summary.pendingTitle">Solicitudes pendientes de atención</h2>
          <div class="kpis">
            <button type="button" id="kpiCardPendingDeletions" class="kpi-card clickable" data-open-users-tab="tabUsersDeletions">
              <span class="mut sm" data-i18n="summary.pendingDeletions">Solicitudes de baja pendientes</span>
              <b id="kpiPendingDeletions">0</b>
            </button>
            <button type="button" id="kpiCardPendingRecoveries" class="kpi-card clickable" data-open-users-tab="tabUsersRecovery" style="display:none;">
              <span class="mut sm" data-i18n="summary.pendingRecoveries">Solicitudes de recuperación pendientes</span>
              <b id="kpiPendingRecoveries">0</b>
            </button>
          </div>
        </div>
      </section>

      <section id="viewTickets" class="stack" style="display:none;">
        <div class="row">
          <div>
            <h1 data-i18n="tickets.title">Tickets</h1>
            <div id="ticketsCount" class="mut sm">0</div>
          </div>
          <span class="sp"></span>
          <div class="view-toggle" role="group">
            <button type="button" class="on" data-tickets-view="cards" data-i18n="view.cards">Tarjetas</button>
            <button type="button" data-tickets-view="table" data-i18n="view.table">Tabla</button>
          </div>
        </div>

        <div class="card filters">
          <div>
            <label for="filterSearch" data-i18n="tickets.search">Buscar por código, título o responsable</label>
            <input type="text" id="filterSearch" data-i18n-placeholder="tickets.searchPlaceholder" placeholder="DEV-0001, fallo, nombre..." />
          </div>
          <div>
            <label for="filterStatus" data-i18n="tickets.status">Estado</label>
            <select id="filterStatus"></select>
          </div>
          <div>
            <label for="filterPriority" data-i18n="tickets.priority">Prioridad</label>
            <div class="prio-select-wrap">
              <span id="filterPriorityDot" class="prio-dot prio-NONE" aria-hidden="true"></span>
              <select id="filterPriority"></select>
            </div>
          </div>
          <div>
            <label for="filterQueue" data-i18n="tickets.queue">Área</label>
            <select id="filterQueue"></select>
          </div>
          <label class="check-inline">
            <input type="checkbox" id="showClosed" />
            <span data-i18n="tickets.includeClosed">Incluir resueltos y cerrados</span>
          </label>
        </div>

        <div id="ticketsCardsGrid" class="cards-grid"></div>

        <div id="ticketsTableWrap" class="card tw" style="display:none;">
          <table>
            <thead>
              <tr>
                <th data-i18n="tickets.col.code">Código</th>
                <th data-i18n="tickets.col.title">Título</th>
                <th data-i18n="tickets.col.queue">Área</th>
                <th data-i18n="tickets.col.priority">Prioridad</th>
                <th data-i18n="tickets.col.status">Estado</th>
                <th data-i18n="tickets.col.assignee">Responsable</th>
                <th data-i18n="tickets.col.points">Puntos</th>
                <th data-i18n="tickets.col.time">Tiempo</th>
              </tr>
            </thead>
            <tbody id="ticketsTableBody"></tbody>
          </table>
        </div>
      </section>

      <section id="viewTicketDetail" class="stack" style="display:none;">
        <div class="row">
          <button type="button" id="btnBackToTickets" data-i18n="detail.back">← Tickets</button>
          <span id="detailCode" class="mono mut"></span>
          <span id="detailStatusBadge" class="badge"></span>
          <span id="detailPrioBadgeWrap"></span>
        </div>

        <div id="readOnlyNotice" class="alert info" style="display:none;margin:0;" data-i18n="detail.readOnly">
          Modo solo lectura: este ticket ya no está asignado a ti o se encuentra cerrado.
        </div>

        <div class="detail-grid">
          <div class="stack">
            <div id="detailMainCard" class="card pad">
              <h1 id="detailTitle"></h1>
              <div id="detailMetaBar" class="mut sm" style="margin-top:6px;"></div>
            </div>

            <div class="card pad">
              <h2 style="margin-bottom:12px;" data-i18n="detail.bitacora">Bitácora técnica</h2>
              <div id="bitacoraSections" class="stack"></div>
            </div>

            <div class="card pad">
              <h2 style="margin-bottom:12px;" data-i18n="detail.workLogs">Registro de tiempos</h2>
              <div id="workLogsContainer"></div>
              <form id="formAddWorkLog" class="sec">
                <div class="f">
                  <label for="workLogNotes" data-i18n="detail.workNoteLabel">Nueva nota de tiempo trabajado</label>
                  <input type="text" id="workLogNotes" required data-i18n-placeholder="detail.workNotePlaceholder" placeholder="Ej. Revisión de logs y pruebas" />
                </div>
                <button type="submit" data-i18n="detail.addWorkLog">Registrar sesión rápida (15m)</button>
              </form>
            </div>

            <div class="card pad">
              <h2 style="margin-bottom:12px;" data-i18n="detail.audit">Historial de auditoría</h2>
              <div id="auditLogsContainer"></div>
            </div>
          </div>

          <aside class="card pad stack">
            <div>
              <h2 style="margin-bottom:8px;" data-i18n="detail.quickActions">Acciones rápidas</h2>
              <div id="quickStatusActions" class="row"></div>
            </div>

            <form id="formChangeStatus" class="sec">
              <div class="f">
                <label for="manageStatusSelect" data-i18n="detail.changeStatus">Cambiar estado</label>
                <select id="manageStatusSelect"></select>
              </div>
              <div class="f">
                <label for="manageStatusNotes" data-i18n="detail.statusNotes">Nota de transición (opcional)</label>
                <input type="text" id="manageStatusNotes" data-i18n-placeholder="detail.statusNotesPlaceholder" placeholder="Motivo del cambio" />
              </div>
              <button type="submit" class="pri" style="width:100%;" data-i18n="detail.applyStatus">Aplicar estado</button>
            </form>

            <form id="formChangePriority" class="sec">
              <div class="f">
                <label for="managePrioritySelect" data-i18n="detail.changePriority">Cambiar prioridad</label>
                <div class="prio-select-wrap">
                  <span id="managePriorityDot" class="prio-dot prio-MEDIUM" aria-hidden="true"></span>
                  <select id="managePrioritySelect"></select>
                </div>
              </div>
              <button type="submit" style="width:100%;" data-i18n="detail.applyPriority">Aplicar prioridad</button>
            </form>

            <form id="formDelegateTicket" class="sec">
              <div class="f">
                <label for="delegateUserSelect" data-i18n="detail.assignTo">Asignar / delegar a</label>
                <select id="delegateUserSelect"></select>
              </div>
              <div class="f">
                <label for="delegateNotes" data-i18n="detail.assignNotes">Instrucciones de delegación</label>
                <input type="text" id="delegateNotes" required data-i18n-placeholder="detail.assignNotesPlaceholder" placeholder="Contexto para quien recibe" />
              </div>
              <button type="submit" style="width:100%;" data-i18n="detail.delegateBtn">Delegar ticket</button>
              <button type="button" id="btnReturnDelegator" style="display:none;width:100%;margin-top:8px;"></button>
            </form>
          </aside>
        </div>
      </section>

      <section id="viewUsers" class="stack" style="display:none;">
        <div class="row">
          <div>
            <h1 data-i18n="users.title">Usuarios y credenciales</h1>
            <div class="mut sm" data-i18n="users.sub">Gestión de cuentas, llaves de acceso, tarjetas NFC y solicitudes</div>
          </div>
          <span class="sp"></span>
          <div class="view-toggle" role="group">
            <button type="button" class="on" data-users-view="cards" data-i18n="view.cards">Tarjetas</button>
            <button type="button" data-users-view="table" data-i18n="view.table">Tabla</button>
          </div>
          <button type="button" id="btnOpenNewUser" class="pri" data-i18n="users.newBtn">+ Nuevo usuario</button>
        </div>

        <div id="usersAdminError" class="alert" role="alert" style="display:none;margin:0;"></div>
        <div id="usersGeneratedKeyBox" class="alert info" style="display:none;margin:0;">
          <div id="usersGeneratedKeyText" class="mono" style="word-break:break-all;"></div>
          <button type="button" id="btnCopyGeneratedSecret" style="margin-top:8px;" data-i18n="users.copySecret">Copiar valor generado</button>
        </div>

        <div class="tabs" style="margin:0;">
          <button type="button" class="users-tab-btn on" data-users-tab="tabUsersList" data-i18n="users.tab.directory">Directorio de usuarios</button>
          <button type="button" class="users-tab-btn" data-users-tab="tabUsersDeletions">
            <span data-i18n="users.tab.deletions">Solicitudes de baja</span><span id="badgePendingDeletions" class="count-badge zero">0</span>
          </button>
          <button type="button" id="btnTabUsersRecovery" class="users-tab-btn" data-users-tab="tabUsersRecovery" style="display:none;">
            <span data-i18n="users.tab.recoveries">Solicitudes de recuperación</span><span id="badgePendingRecoveries" class="count-badge zero">0</span>
          </button>
        </div>

        <div id="tabUsersList" class="users-tab-pane stack">
          <div class="card pad" style="padding:10px 16px;">
            <div class="row sm">
              <span class="mut" data-i18n="users.resetTypeLabel">Tipo de credencial para botón "Enlace":</span>
              <select id="directoryResetType" style="width:auto;height:30px;font-size:12.5px;">
                <option value="PASSWORD" data-i18n="auth.password">Contraseña</option>
                <option value="NFC_PIN">PIN NFC</option>
                <option value="API_KEY">API Key</option>
              </select>
            </div>
          </div>

          <div id="usersCardsGrid" class="cards-grid"></div>

          <div id="usersTableWrap" class="card tw" style="display:none;">
            <table>
              <thead>
                <tr>
                  <th data-i18n="users.col.user">Usuario</th>
                  <th data-i18n="users.col.fullName">Nombre completo</th>
                  <th data-i18n="users.col.role">Rol</th>
                  <th data-i18n="users.col.manager">Supervisor</th>
                  <th data-i18n="users.col.keys">Llaves</th>
                  <th data-i18n="users.col.status">Estado</th>
                  <th data-i18n="users.col.actions">Acciones</th>
                </tr>
              </thead>
              <tbody id="usersAdminTableBody"></tbody>
            </table>
          </div>
        </div>

        <div id="tabUsersDeletions" class="users-tab-pane card pad" style="display:none;">
          <h2 style="margin-bottom:12px;" data-i18n="users.deletionsTitle">Solicitudes de baja de cuentas</h2>
          <div id="deletionRequestsList"></div>
        </div>

        <div id="tabUsersRecovery" class="users-tab-pane card pad" style="display:none;">
          <h2 style="margin-bottom:12px;" data-i18n="users.recoveriesTitle">Solicitudes de recuperación sin correo</h2>
          <div id="recoveryRequestsList"></div>
        </div>
      </section>
    </main>
  </div>

<?php require __DIR__ . '/modals.php'; ?>

  <div id="noticeBox" class="toast sm" role="status" style="display:none;"></div>

  <script src="/i18n.js"></script>
  <script src="/theme_ui.js"></script>
  <script src="/app.js"></script>
  <script src="/auth_ui.js"></script>
  <script src="/users_admin.js"></script>
</body>
</html>
