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
          <div class="mut sm">Consola operativa de tickets</div>
        </div>
        <select id="themeSelectAuth" class="theme-select" aria-label="Tema de la interfaz">
          <option value="system">Sistema</option>
          <option value="light">Claro</option>
          <option value="dark">Oscuro</option>
        </select>
      </div>

      <div id="loginError" class="alert" role="alert" style="display:none;margin-top:12px;"></div>
      <div id="loginNotice" class="alert info" role="status" style="display:none;margin-top:12px;"></div>

      <div class="tabs">
        <button type="button" class="login-tab-btn on" data-login-tab="tabLoginPassword">Usuario</button>
        <button type="button" class="login-tab-btn" data-login-tab="tabLoginNfc">NFC + PIN</button>
        <button type="button" class="login-tab-btn" data-login-tab="tabLoginApiKey">API Key</button>
      </div>

      <div id="tabLoginPassword" class="login-tab-pane">
        <form id="loginPasswordForm">
          <div class="f">
            <label for="loginUsername">Usuario o correo</label>
            <input type="text" id="loginUsername" required autocomplete="username" placeholder="usuario" />
          </div>
          <div class="f">
            <label for="loginPassword">Contraseña</label>
            <input type="password" id="loginPassword" required autocomplete="current-password" placeholder="Contraseña" />
          </div>
          <button type="submit" class="pri" style="width:100%;">Iniciar sesión</button>
        </form>
        <div class="row" style="margin-top:12px;">
          <button type="button" class="lnk" data-open-recovery="PASSWORD">Recuperar contraseña</button>
        </div>
      </div>

      <div id="tabLoginNfc" class="login-tab-pane" style="display:none;">
        <form id="loginNfcForm">
          <div class="f">
            <label for="loginNfcToken">Token de tarjeta NFC</label>
            <input type="password" id="loginNfcToken" class="mono" required autocomplete="off" placeholder="qdnfc_..." />
          </div>
          <button type="button" id="btnScanWebNfc" style="display:none;width:100%;margin-bottom:12px;">Leer tarjeta con dispositivo</button>
          <div class="f">
            <label for="loginNfcPin">PIN numérico</label>
            <input type="password" id="loginNfcPin" required inputmode="numeric" maxlength="8" autocomplete="off" placeholder="4 a 8 dígitos" />
          </div>
          <button type="submit" class="pri" style="width:100%;">Acceder con NFC</button>
        </form>
        <div class="row" style="margin-top:12px;">
          <button type="button" class="lnk" data-open-recovery="NFC_PIN">Recuperar PIN NFC</button>
        </div>
      </div>

      <div id="tabLoginApiKey" class="login-tab-pane" style="display:none;">
        <form id="loginForm">
          <div class="f">
            <label for="loginApiKey">Clave de acceso (API Key)</label>
            <input type="password" id="loginApiKey" class="mono" required autocomplete="off" placeholder="qd_..." />
          </div>
          <button type="submit" class="pri" style="width:100%;">Acceder con API Key</button>
        </form>
        <div class="row" style="margin-top:12px;">
          <button type="button" class="lnk" data-open-recovery="API_KEY">Recuperar API Key</button>
        </div>
      </div>
    </div>
  </div>

  <div id="recoveryRequestScreen" class="auth-screen" style="display:none;">
    <div class="card auth-card">
      <h1 id="recoveryRequestTitle">Recuperar credencial</h1>
      <p id="recoveryRequestSubtitle" class="mut sm" style="margin:4px 0 16px;"></p>
      <div id="recoveryRequestError" class="alert" role="alert" style="display:none;"></div>
      <div id="recoveryRequestNotice" class="alert info" role="status" style="display:none;"></div>

      <form id="formRecoveryEmail">
        <div class="f">
          <label for="recoveryEmailInput">Correo electrónico registrado</label>
          <input type="email" id="recoveryEmailInput" required placeholder="nombre@empresa.local" />
        </div>
        <button type="submit" class="pri" style="width:100%;">Enviar enlace de verificación</button>
      </form>

      <details id="recoveryAdminDetails" class="sec">
        <summary class="mut sm" style="cursor:pointer;">No recuerdo mi correo — solicitar asistencia al administrador</summary>
        <form id="formRecoveryAdmin" style="margin-top:12px;">
          <div class="grid2">
            <div class="f">
              <label for="recAdminFirstName">Nombre</label>
              <input type="text" id="recAdminFirstName" required placeholder="Ej. Laura" />
            </div>
            <div class="f">
              <label for="recAdminLastName">Apellido</label>
              <input type="text" id="recAdminLastName" required placeholder="Ej. Castro" />
            </div>
          </div>
          <div class="f">
            <label for="recAdminUsername">Usuario aproximado (opcional)</label>
            <input type="text" id="recAdminUsername" placeholder="Ej. lcastro" />
          </div>
          <div class="f">
            <label for="recAdminNotes">Motivo o comentario (opcional)</label>
            <input type="text" id="recAdminNotes" placeholder="Detalles para identificar tu cuenta" />
          </div>
          <button type="submit" style="width:100%;">Enviar solicitud al administrador</button>
        </form>
      </details>

      <div class="sec">
        <button type="button" id="btnBackToLogin" class="lnk">Volver al inicio de sesión</button>
      </div>
    </div>
  </div>

  <div id="recoveryConfirmScreen" class="auth-screen" style="display:none;">
    <div class="card auth-card">
      <h1 id="recoveryConfirmTitle">Validar recuperación</h1>
      <p id="recoveryValidateStatus" class="mut sm" style="margin:4px 0 16px;">Validando enlace de seguridad...</p>
      <div id="recoveryConfirmError" class="alert" role="alert" style="display:none;"></div>
      <div id="recoveryConfirmNotice" class="alert ok" role="status" style="display:none;"></div>

      <form id="formRecoveryConfirm" style="display:none;">
        <div id="recPwdFields" style="display:none;">
          <div class="f">
            <label for="recConfirmNewPassword">Nueva contraseña (mín. 8 caracteres)</label>
            <input type="password" id="recConfirmNewPassword" minlength="8" autocomplete="new-password" />
          </div>
          <div class="f">
            <label for="recConfirmRepeatPassword">Confirmar nueva contraseña</label>
            <input type="password" id="recConfirmRepeatPassword" minlength="8" autocomplete="new-password" />
          </div>
        </div>

        <div id="recPinFields" style="display:none;">
          <div class="f">
            <label for="recConfirmNewPin">Nuevo PIN numérico (4 a 8 dígitos)</label>
            <input type="password" id="recConfirmNewPin" inputmode="numeric" maxlength="8" autocomplete="off" />
          </div>
          <div class="f">
            <label for="recConfirmRepeatPin">Confirmar nuevo PIN</label>
            <input type="password" id="recConfirmRepeatPin" inputmode="numeric" maxlength="8" autocomplete="off" />
          </div>
        </div>

        <div id="recKeyFields" style="display:none;">
          <div class="f">
            <label for="recConfirmDeviceLabel">Etiqueta de dispositivo</label>
            <input type="text" id="recConfirmDeviceLabel" value="web_recuperada" />
          </div>
        </div>

        <button type="submit" id="btnRecoveryConfirmSubmit" class="pri" style="width:100%;">Confirmar cambio</button>
      </form>

      <div id="recConfirmApiKeyBox" class="alert info" style="display:none;margin-top:12px;">
        <div class="sm" style="margin-bottom:6px;">Tu nueva API Key (cópiala ahora, no volverá a mostrarse):</div>
        <div id="recConfirmApiKeyValue" class="mono" style="word-break:break-all;font-weight:600;"></div>
        <button type="button" id="btnCopyRecoveredKey" style="margin-top:8px;">Copiar clave</button>
      </div>

      <div class="sec">
        <button type="button" id="btnReturnToLoginAfterRecovery" class="lnk">Ir a iniciar sesión</button>
      </div>
    </div>
  </div>

  <div id="appScreen" style="display:none;">
    <header class="top">
      <button type="button" id="btnBrandHome" class="brand-btn" title="Ir al Resumen">QuestDesk</button>
      <nav class="top-nav" aria-label="Navegación principal">
        <button type="button" data-nav-view="summary" class="on">Resumen</button>
        <button type="button" data-nav-view="tickets">Tickets</button>
        <button type="button" id="btnNavUsersTop" data-nav-view="users" style="display:none;">Usuarios</button>
      </nav>
      <span class="sp"></span>
      <button type="button" id="btnOpenNewTicket" class="pri" style="display:none;">+ Nuevo ticket</button>
      <select id="themeSelectTop" class="theme-select theme-select-top" aria-label="Tema de la interfaz">
        <option value="system">Sistema</option>
        <option value="light">Claro</option>
        <option value="dark">Oscuro</option>
      </select>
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
        <button type="button" data-nav-view="summary" class="on">Resumen</button>
        <button type="button" data-nav-view="tickets">Tickets</button>
        <button type="button" id="btnNavUsersDrawer" data-nav-view="users" style="display:none;">Usuarios</button>
      </div>

      <div class="sec">
        <label for="themeSelectDrawer">Tema de pantalla</label>
        <select id="themeSelectDrawer">
          <option value="system">Sistema</option>
          <option value="light">Claro</option>
          <option value="dark">Oscuro</option>
        </select>
      </div>

      <div class="sec stack" style="gap:8px;">
        <button type="button" id="btnOpenChangePassword" style="width:100%;">Cambiar contraseña</button>
        <button type="button" id="btnLogout" class="dng" style="width:100%;">Cerrar sesión</button>
      </div>
    </aside>

    <main class="app-main">
      <div id="errorBox" class="alert" role="alert" style="display:none;margin:0;"></div>

      <section id="viewSummary" class="stack">
        <div class="row">
          <div>
            <h1>Resumen operativo</h1>
            <div class="mut sm">Haz clic en cualquier indicador o barra para abrir los tickets filtrados</div>
          </div>
        </div>

        <div class="kpis">
          <button type="button" class="kpi-card clickable" data-kpi-filter="new">
            <span class="mut sm">Nuevos / Asignados</span>
            <b id="kpiNew">0</b>
          </button>
          <button type="button" class="kpi-card clickable" data-kpi-filter="in_progress">
            <span class="mut sm">En progreso</span>
            <b id="kpiInProgress">0</b>
          </button>
          <button type="button" class="kpi-card clickable" data-kpi-filter="blocked">
            <span class="mut sm">Bloqueados</span>
            <b id="kpiBlocked">0</b>
          </button>
          <button type="button" class="kpi-card clickable" data-kpi-filter="high_prio">
            <span class="mut sm">Alta prioridad</span>
            <b id="kpiHighPrio">0</b>
          </button>
          <button type="button" class="kpi-card clickable" data-kpi-filter="resolved">
            <span class="mut sm">Resueltos / Cerrados</span>
            <b id="kpiResolved">0</b>
          </button>
          <div class="kpi-card">
            <span class="mut sm">Esfuerzo acumulado</span>
            <b id="kpiEffort" style="font-size:18px;">0m / 0 pts</b>
          </div>
        </div>

        <div class="card pad">
          <h2 style="margin-bottom:12px;">Distribución por área</h2>
          <div id="queueDistribution" class="stack" style="gap:4px;"></div>
        </div>
      </section>

      <section id="viewTickets" class="stack" style="display:none;">
        <div class="row">
          <div>
            <h1>Tickets</h1>
            <div id="ticketsCount" class="mut sm">0 registros</div>
          </div>
        </div>

        <div class="card filters">
          <div>
            <label for="filterSearch">Buscar por código, título o responsable</label>
            <input type="text" id="filterSearch" placeholder="DEV-0001, fallo, nombre..." />
          </div>
          <div>
            <label for="filterStatus">Estado</label>
            <select id="filterStatus"></select>
          </div>
          <div>
            <label for="filterPriority">Prioridad</label>
            <select id="filterPriority">
              <option value="">Todas las prioridades</option>
              <option value="HIGH_OR_CRITICAL">Alta y Crítica</option>
            </select>
          </div>
          <div>
            <label for="filterQueue">Área</label>
            <select id="filterQueue"></select>
          </div>
          <label class="check-inline">
            <input type="checkbox" id="showClosed" />
            <span>Incluir resueltos y cerrados</span>
          </label>
        </div>

        <div class="card tw">
          <table>
            <thead>
              <tr>
                <th>Código</th>
                <th>Título</th>
                <th>Área</th>
                <th>Prioridad</th>
                <th>Estado</th>
                <th>Responsable</th>
                <th>Puntos</th>
                <th>Tiempo</th>
              </tr>
            </thead>
            <tbody id="ticketsTableBody"></tbody>
          </table>
        </div>
      </section>

      <section id="viewTicketDetail" class="stack" style="display:none;">
        <div class="row">
          <button type="button" id="btnBackToTickets">← Tickets</button>
          <span id="detailCode" class="mono mut"></span>
          <span id="detailStatusBadge" class="badge"></span>
          <span id="detailPrioBadge" class="badge"></span>
        </div>

        <div id="readOnlyNotice" class="alert info" style="display:none;margin:0;">
          Modo solo lectura: este ticket ya no está asignado a ti o se encuentra cerrado.
        </div>

        <div class="detail-grid">
          <div class="stack">
            <div class="card pad">
              <h1 id="detailTitle"></h1>
              <div id="detailMetaBar" class="mut sm" style="margin-top:6px;"></div>
            </div>

            <div class="card pad">
              <h2 style="margin-bottom:12px;">Bitácora técnica</h2>
              <div id="bitacoraSections" class="stack"></div>
            </div>

            <div class="card pad">
              <h2 style="margin-bottom:12px;">Registro de tiempos</h2>
              <div id="workLogsContainer"></div>
              <form id="formAddWorkLog" class="sec">
                <div class="f">
                  <label for="workLogNotes">Nueva nota de tiempo trabajado</label>
                  <input type="text" id="workLogNotes" required placeholder="Ej. Revisión de logs y pruebas" />
                </div>
                <button type="submit">Registrar sesión rápida (15m)</button>
              </form>
            </div>

            <div class="card pad">
              <h2 style="margin-bottom:12px;">Historial de auditoría</h2>
              <div id="auditLogsContainer"></div>
            </div>
          </div>

          <aside class="card pad stack">
            <div>
              <h2 style="margin-bottom:8px;">Acciones rápidas</h2>
              <div id="quickStatusActions" class="row"></div>
            </div>

            <form id="formChangeStatus" class="sec">
              <div class="f">
                <label for="manageStatusSelect">Cambiar estado</label>
                <select id="manageStatusSelect"></select>
              </div>
              <div class="f">
                <label for="manageStatusNotes">Nota de transición (opcional)</label>
                <input type="text" id="manageStatusNotes" placeholder="Motivo del cambio" />
              </div>
              <button type="submit" class="pri" style="width:100%;">Aplicar estado</button>
            </form>

            <form id="formDelegateTicket" class="sec">
              <div class="f">
                <label for="delegateUserSelect">Asignar / delegar a</label>
                <select id="delegateUserSelect"></select>
              </div>
              <div class="f">
                <label for="delegateNotes">Instrucciones de delegación</label>
                <input type="text" id="delegateNotes" required placeholder="Contexto para quien recibe" />
              </div>
              <button type="submit" style="width:100%;">Delegar ticket</button>
              <button type="button" id="btnReturnDelegator" style="display:none;width:100%;margin-top:8px;"></button>
            </form>
          </aside>
        </div>
      </section>

      <section id="viewUsers" class="stack" style="display:none;">
        <div>
          <h1>Usuarios y credenciales</h1>
          <div class="mut sm">Gestión de cuentas, llaves de acceso, tarjetas NFC y solicitudes</div>
        </div>

        <div id="usersAdminError" class="alert" role="alert" style="display:none;margin:0;"></div>
        <div id="usersGeneratedKeyBox" class="alert info" style="display:none;margin:0;">
          <div id="usersGeneratedKeyText" class="mono" style="word-break:break-all;"></div>
          <button type="button" id="btnCopyGeneratedSecret" style="margin-top:8px;">Copiar valor generado</button>
        </div>

        <div class="tabs" style="margin:0;">
          <button type="button" class="users-tab-btn on" data-users-tab="tabUsersList">Directorio de usuarios</button>
          <button type="button" class="users-tab-btn" data-users-tab="tabUsersDeletions">Solicitudes de baja</button>
          <button type="button" id="btnTabUsersRecovery" class="users-tab-btn" data-users-tab="tabUsersRecovery" style="display:none;">Solicitudes de recuperación</button>
        </div>

        <div id="tabUsersList" class="users-tab-pane stack">
          <form id="formUserCreateEdit" class="card pad">
            <input type="hidden" id="editUserUuid" />
            <div class="row" style="margin-bottom:12px;">
              <h2 id="userFormTitle">Nuevo usuario</h2>
              <span class="sp"></span>
              <button type="button" id="btnResetUserForm">Limpiar formulario</button>
            </div>
            <div class="grid2">
              <div class="f">
                <label for="userFirstName">Nombre</label>
                <input type="text" id="userFirstName" required placeholder="Ej. Carlos" />
              </div>
              <div class="f">
                <label for="userLastName">Apellido</label>
                <input type="text" id="userLastName" required placeholder="Ej. Pérez" />
              </div>
              <div class="f">
                <label for="userUsername">Usuario (slug único)</label>
                <input type="text" id="userUsername" required placeholder="ej. carlos_perez" />
              </div>
              <div class="f">
                <label for="userEmail">Correo electrónico</label>
                <input type="email" id="userEmail" placeholder="carlos@empresa.local" />
              </div>
              <div class="f">
                <label for="userRole">Rol operativo</label>
                <select id="userRole">
                  <option value="AGENT">AGENT</option>
                  <option value="SUPERVISOR">SUPERVISOR</option>
                  <option value="ADMIN">ADMIN</option>
                </select>
              </div>
              <div class="f">
                <label for="userManagerUuid">Supervisor directo</label>
                <select id="userManagerUuid"></select>
              </div>
              <div class="f" id="userDeviceLabelWrap">
                <label for="userDeviceLabel">Etiqueta de llave inicial</label>
                <input type="text" id="userDeviceLabel" value="pc_principal" />
              </div>
              <div class="f" id="userCanManageWrap" style="display:flex;align-items:flex-end;">
                <label class="check-inline">
                  <input type="checkbox" id="userCanManage" />
                  <span>Puede gestionar usuarios no-ADMIN</span>
                </label>
              </div>
            </div>
            <button type="submit" class="pri">Guardar usuario</button>
          </form>

          <div class="card tw">
            <div class="row sm" style="padding:10px 16px;border-bottom:1px solid var(--line);">
              <span class="mut">Tipo de credencial para botón "Enlace":</span>
              <select id="directoryResetType" style="width:auto;height:30px;font-size:12.5px;">
                <option value="PASSWORD">Contraseña</option>
                <option value="NFC_PIN">PIN NFC</option>
                <option value="API_KEY">API Key</option>
              </select>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Usuario</th>
                  <th>Nombre completo</th>
                  <th>Rol</th>
                  <th>Supervisor</th>
                  <th>Llaves</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody id="usersAdminTableBody"></tbody>
            </table>
          </div>
        </div>

        <div id="tabUsersDeletions" class="users-tab-pane card pad" style="display:none;">
          <h2 style="margin-bottom:12px;">Solicitudes de baja de cuentas</h2>
          <div id="deletionRequestsList"></div>
        </div>

        <div id="tabUsersRecovery" class="users-tab-pane card pad" style="display:none;">
          <h2 style="margin-bottom:12px;">Solicitudes de recuperación sin correo</h2>
          <div id="recoveryRequestsList"></div>
        </div>
      </section>
    </main>
  </div>

<?php require __DIR__ . '/modals.php'; ?>

  <div id="noticeBox" class="toast sm" role="status" style="display:none;"></div>

  <script src="/theme_ui.js"></script>
  <script src="/app.js"></script>
  <script src="/auth_ui.js"></script>
  <script src="/users_admin.js"></script>
</body>
</html>
