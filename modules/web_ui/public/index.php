<?php
declare(strict_types=1);

header("Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('Expires: 0');

session_start([
    'cookie_httponly' => true,
    'cookie_samesite' => 'Strict',
    'use_strict_mode' => true,
]);

$apiBase = rtrim(getenv('CORE_API_URL') ?: 'http://core-tickets:8000/api/v1', '/');
$idleTimeoutSeconds = max(60, (int) (getenv('SESSION_IDLE_TIMEOUT') ?: 900));

function destroySessionAndCookie(): void
{
    if (!empty($_SESSION['api_key']) && isset($GLOBALS['apiBase'])) {
        callCoreApi($GLOBALS['apiBase'], 'POST', '/auth/logout', (string) $_SESSION['api_key']);
    }
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(session_name(), '', [
            'expires' => time() - 42000,
            'path' => $params['path'],
            'domain' => $params['domain'],
            'secure' => (bool) $params['secure'],
            'httponly' => (bool) $params['httponly'],
            'samesite' => $params['samesite'] ?: 'Strict',
        ]);
    }
    if (session_status() === PHP_SESSION_ACTIVE) {
        session_destroy();
    }
}

function isSessionExpired(int $idleTimeoutSeconds): bool
{
    if (!isset($_SESSION['last_activity'])) {
        return false;
    }
    return (time() - (int) $_SESSION['last_activity']) > $idleTimeoutSeconds;
}

function requireFetchHeader(): bool
{
    return ($_SERVER['HTTP_X_REQUESTED_WITH'] ?? '') === 'fetch';
}

function callCoreApi(string $apiBase, string $method, string $endpoint, ?string $apiKey = null, ?string $rawBody = null): array
{
    $headers = [
        'Content-Type: application/json',
        'Accept: application/json',
    ];
    if ($apiKey !== null && $apiKey !== '') {
        $headers[] = 'X-API-Key: ' . $apiKey;
    }
    $opts = [
        'http' => [
            'method' => $method,
            'header' => implode("\r\n", $headers) . "\r\n",
            'timeout' => 10,
            'ignore_errors' => true,
        ],
    ];
    if ($rawBody !== null && $rawBody !== '') {
        $opts['http']['content'] = $rawBody;
    }

    $context = stream_context_create($opts);
    $response = @file_get_contents($apiBase . $endpoint, false, $context);
    if ($response === false) {
        return [
            'status' => 502,
            'body' => json_encode([
                'ok' => false,
                'failed_step' => 'core_api_connection',
                'detail' => 'No se pudo contactar con el servicio intermediario de tickets.',
            ]),
        ];
    }

    $statusCode = 200;
    $statusLine = $http_response_header[0] ?? 'HTTP/1.1 200 OK';
    if (preg_match('#HTTP/\S+\s+(\d{3})#', $statusLine, $matches)) {
        $statusCode = (int) $matches[1];
    }

    return ['status' => $statusCode, 'body' => $response];
}

if (isset($_GET['auth'])) {
    header('Content-Type: application/json; charset=utf-8');
    $action = (string) $_GET['auth'];
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    if ($action === 'status') {
        if (!empty($_SESSION['api_key']) && !empty($_SESSION['user'])) {
            if (isSessionExpired($idleTimeoutSeconds)) {
                destroySessionAndCookie();
                echo json_encode([
                    'authenticated' => false,
                    'expired' => true,
                    'idle_timeout_seconds' => $idleTimeoutSeconds,
                ]);
                exit;
            }
            echo json_encode([
                'authenticated' => true,
                'user' => $_SESSION['user'],
                'idle_timeout_seconds' => $idleTimeoutSeconds,
            ]);
        } else {
            echo json_encode([
                'authenticated' => false,
                'idle_timeout_seconds' => $idleTimeoutSeconds,
            ]);
        }
        exit;
    }

    if ($action === 'logout' && $method === 'POST') {
        if (!requireFetchHeader()) {
            http_response_code(403);
            echo json_encode(['ok' => false, 'failed_step' => 'csrf_check', 'detail' => 'Cabecera de solicitud requerida.']);
            exit;
        }
        destroySessionAndCookie();
        echo json_encode(['ok' => true]);
        exit;
    }

    if ($action === 'login' && $method === 'POST') {
        if (!requireFetchHeader()) {
            http_response_code(403);
            echo json_encode(['ok' => false, 'failed_step' => 'csrf_check', 'detail' => 'Cabecera de solicitud requerida.']);
            exit;
        }
        $payload = json_decode((string) file_get_contents('php://input'), true);
        $candidateKey = trim((string) ($payload['api_key'] ?? ''));
        if ($candidateKey === '') {
            http_response_code(400);
            echo json_encode(['ok' => false, 'detail' => 'Ingresa una clave de acceso válida.']);
            exit;
        }

        $res = callCoreApi($apiBase, 'GET', '/auth/me', $candidateKey);
        http_response_code($res['status']);
        if ($res['status'] === 200) {
            $userData = json_decode($res['body'], true);
            session_regenerate_id(true);
            $_SESSION['api_key'] = $candidateKey;
            $_SESSION['user'] = $userData;
            $_SESSION['last_activity'] = time();
            echo json_encode([
                'ok' => true,
                'user' => $userData,
                'idle_timeout_seconds' => $idleTimeoutSeconds,
            ]);
        } else {
            echo $res['body'];
        }
        exit;
    }

    if (in_array($action, ['login-password', 'login-nfc'], true) && $method === 'POST') {
        if (!requireFetchHeader()) {
            http_response_code(403);
            echo json_encode(['ok' => false, 'failed_step' => 'csrf_check', 'detail' => 'Cabecera de solicitud requerida.']);
            exit;
        }
        $rawBody = (string) file_get_contents('php://input');
        $targetEndpoint = $action === 'login-password' ? '/auth/login-password' : '/auth/login-nfc';
        $res = callCoreApi($apiBase, 'POST', $targetEndpoint, null, $rawBody);
        http_response_code($res['status']);
        if ($res['status'] === 200) {
            $bodyData = json_decode($res['body'], true);
            $sessKey = (string) ($bodyData['session_api_key'] ?? '');
            $userData = $bodyData['user'] ?? null;
            if ($sessKey !== '' && is_array($userData)) {
                session_regenerate_id(true);
                $_SESSION['api_key'] = $sessKey;
                $_SESSION['user'] = $userData;
                $_SESSION['last_activity'] = time();
                echo json_encode([
                    'ok' => true,
                    'user' => $userData,
                    'idle_timeout_seconds' => $idleTimeoutSeconds,
                ]);
                exit;
            }
        }
        echo $res['body'];
        exit;
    }

    $publicAuthRoutes = [
        'reset-request' => '/auth/password-reset/request',
        'reset-confirm' => '/auth/password-reset/confirm',
        'recovery-request' => '/auth/recovery/request',
        'recovery-validate' => '/auth/recovery/validate',
        'recovery-confirm' => '/auth/recovery/confirm',
        'recovery-admin-request' => '/auth/recovery/admin-request',
    ];
    if (isset($publicAuthRoutes[$action]) && $method === 'POST') {
        if (!requireFetchHeader()) {
            http_response_code(403);
            echo json_encode(['ok' => false, 'failed_step' => 'csrf_check', 'detail' => 'Cabecera de solicitud requerida.']);
            exit;
        }
        $rawBody = (string) file_get_contents('php://input');
        $res = callCoreApi($apiBase, 'POST', $publicAuthRoutes[$action], null, $rawBody);
        http_response_code($res['status']);
        echo $res['body'];
        exit;
    }

    http_response_code(400);
    echo json_encode(['ok' => false, 'detail' => 'Acción de autenticación no válida.']);
    exit;
}

if (isset($_GET['api'])) {
    header('Content-Type: application/json; charset=utf-8');
    $endpoint = (string) $_GET['api'];

    if (!preg_match('#^/(auth/(?:me|change-password)|catalogs|tickets(?:/[A-Za-z0-9_-]+(?:/(?:status|assign|work-logs|bitacora(?:/sections/(?:investigacion|causa_raiz|solucion))?))?)?|users(?:/(?:deletion-requests|recovery-requests)(?:/[0-9a-fA-F-]+)?|/[0-9a-fA-F-]+(?:/(?:keys(?:/[0-9]+)?|deletion-requests|unlock|password-reset-token|nfc-cards(?:/[0-9]+)?))?)?)$#', $endpoint)) {
        http_response_code(400);
        echo json_encode(['ok' => false, 'failed_step' => 'web_proxy', 'detail' => 'Ruta de API no permitida.']);
        exit;
    }

    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $headerKey = !empty($_SERVER['HTTP_X_API_KEY']) ? trim((string) $_SERVER['HTTP_X_API_KEY']) : '';

    if ($headerKey === '') {
        if (in_array($method, ['POST', 'PATCH', 'PUT', 'DELETE'], true) && !requireFetchHeader()) {
            http_response_code(403);
            echo json_encode([
                'ok' => false,
                'failed_step' => 'csrf_check',
                'detail' => 'Cabecera de solicitud requerida.',
            ]);
            exit;
        }

        if (!empty($_SESSION['api_key']) && isSessionExpired($idleTimeoutSeconds)) {
            destroySessionAndCookie();
            http_response_code(401);
            echo json_encode([
                'ok' => false,
                'failed_step' => 'session_expired',
                'detail' => 'Sesión cerrada por inactividad.',
            ]);
            exit;
        }
    }

    $sessionKey = $_SESSION['api_key'] ?? '';
    $activeKey = $headerKey !== '' ? $headerKey : $sessionKey;

    if ($activeKey === '') {
        http_response_code(401);
        echo json_encode([
            'ok' => false,
            'failed_step' => 'session_auth',
            'detail' => 'Sesión no iniciada. Ingresa tu clave de usuario.',
        ]);
        exit;
    }

    if ($headerKey === '') {
        $_SESSION['last_activity'] = time();
    }

    $queryParams = $_GET;
    unset($queryParams['api']);
    $queryString = !empty($queryParams) ? '?' . http_build_query($queryParams) : '';

    $rawBody = file_get_contents('php://input');
    $res = callCoreApi($apiBase, $method, $endpoint . $queryString, $activeKey, $rawBody !== false ? $rawBody : null);
    http_response_code($res['status']);
    echo $res['body'];
    exit;
}
?>
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>QuestDesk — Sistema de Gestión de Tickets</title>
  <link rel="stylesheet" href="/style.css" />
</head>
<body>
  <div id="loginScreen" class="login-wrapper" style="display:none;">
    <div class="login-card">
      <h2>QuestDesk</h2>
      <p class="subtitle">Control de Tickets, Delegación y Bitácoras Técnicas</p>
      <div id="loginError" class="alert" role="alert"></div>
      <div id="loginNotice" class="notice" role="status"></div>

      <div class="tabs-bar" style="margin-bottom:0.85rem;">
        <button type="button" class="login-tab-btn users-tab-btn active" data-login-tab="tabLoginPassword">Usuario</button>
        <button type="button" class="login-tab-btn users-tab-btn" data-login-tab="tabLoginNfc">NFC + PIN</button>
        <button type="button" class="login-tab-btn users-tab-btn" data-login-tab="tabLoginApiKey">API Key</button>
      </div>

      <div id="tabLoginPassword" class="login-tab-pane">
        <form id="loginPasswordForm">
          <label for="loginUsername">Usuario</label>
          <input type="text" id="loginUsername" required autocomplete="username" placeholder="nombre_usuario" />
          <label for="loginPassword">Contraseña</label>
          <input type="password" id="loginPassword" required autocomplete="current-password" placeholder="Contraseña..." />
          <button type="submit">Iniciar Sesión</button>
        </form>
        <button type="button" id="btnToggleResetPanel" class="secondary" style="margin-top:0.65rem;width:100%;">Recuperar contraseña</button>
        <div id="resetPasswordPanel" class="subcard" style="display:none;margin-top:0.75rem;">
          <form id="formResetRequest" style="margin-bottom:0.85rem;">
            <label for="resetIdentifier">Usuario o correo</label>
            <input type="text" id="resetIdentifier" required placeholder="usuario o correo@empresa.local" />
            <button type="submit" class="secondary" style="width:100%;margin-top:0.5rem;">Solicitar token por correo</button>
          </form>
          <form id="formResetConfirm">
            <label for="resetToken">Token temporal</label>
            <input type="text" id="resetToken" required placeholder="qdrst_..." />
            <label for="resetNewPassword">Nueva contraseña (mín. 8 caracteres)</label>
            <input type="password" id="resetNewPassword" required minlength="8" autocomplete="new-password" />
            <button type="submit" class="btn-primary" style="width:100%;">Restablecer contraseña</button>
          </form>
        </div>
      </div>

      <div id="tabLoginNfc" class="login-tab-pane" style="display:none;">
        <form id="loginNfcForm">
          <label for="loginNfcToken">Token de tarjeta NFC (lector USB o Web NFC)</label>
          <input type="password" id="loginNfcToken" required placeholder="Acerca tu tarjeta o pega el token..." />
          <button type="button" id="btnScanWebNfc" class="secondary" style="display:none;margin-top:0.45rem;width:100%;">Leer tarjeta NFC del dispositivo</button>
          <label for="loginNfcPin">PIN (4 a 8 dígitos)</label>
          <input type="password" id="loginNfcPin" required pattern="[0-9]{4,8}" inputmode="numeric" maxlength="8" placeholder="PIN numérico..." />
          <button type="submit">Acceder con NFC</button>
        </form>
      </div>

      <div id="tabLoginApiKey" class="login-tab-pane" style="display:none;">
        <form id="loginForm">
          <label for="loginApiKey">Clave de Acceso Personal (API Key)</label>
          <input type="password" id="loginApiKey" required autocomplete="current-password" placeholder="Ingresa tu credencial de usuario..." />
          <button type="submit">Iniciar Sesión con API Key</button>
        </form>
      </div>
    </div>
  </div>

  <div id="appScreen" style="display:none;">
    <header class="topbar">
      <div class="brand-block">
        <h1>QuestDesk</h1>
        <span class="subtitle">Consola de Operaciones y Bitácoras</span>
      </div>
      <div class="user-bar">
        <div class="user-info">
          <span id="userDisplayName" class="user-name"></span>
          <span id="userRoleBadge" class="badge"></span>
        </div>
        <button type="button" id="btnOpenNewTicket" class="btn-primary">Nuevo Ticket</button>
        <button type="button" id="btnOpenUsersAdmin" class="secondary" style="display:none;">Usuarios y Llaves</button>
        <button type="button" id="btnOpenChangePassword" class="secondary">Contraseña</button>
        <button type="button" id="btnLogout" class="secondary">Cerrar Sesión</button>
      </div>
    </header>

    <div id="errorBox" class="alert" role="alert"></div>
    <div id="noticeBox" class="notice" role="status"></div>

    <section class="kpi-strip">
      <div class="kpi-card">
        <span class="kpi-label">Pendientes / Nuevos</span>
        <strong id="kpiNew" class="kpi-value">0</strong>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">En Progreso (Foco)</span>
        <strong id="kpiInProgress" class="kpi-value">0</strong>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Bloqueados</span>
        <strong id="kpiBlocked" class="kpi-value">0</strong>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Prioridad Alta / Crítica</span>
        <strong id="kpiHighPrio" class="kpi-value kpi-critical">0</strong>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Resueltos / Cerrados</span>
        <strong id="kpiResolved" class="kpi-value">0</strong>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Tiempo / Esfuerzo Total</span>
        <strong id="kpiEffort" class="kpi-value">0m / 0 pts</strong>
      </div>
    </section>

    <section class="toolbar card">
      <div class="filters-row">
        <div class="filter-item">
          <label for="filterSearch">Buscar por código o título</label>
          <input type="text" id="filterSearch" placeholder="Ej. INF-0001 o firewall..." />
        </div>
        <div class="filter-item">
          <label for="filterQueue">Cola / Área</label>
          <select id="filterQueue">
            <option value="">Todas las áreas</option>
          </select>
        </div>
        <div class="filter-item">
          <label for="filterStatus">Estado</label>
          <select id="filterStatus">
            <option value="">Todos los activos</option>
          </select>
        </div>
        <div class="filter-item filter-check">
          <label class="toggle-label">
            <input type="checkbox" id="showClosed" />
            Incluir resueltos y cerrados
          </label>
        </div>
      </div>
      <div id="queueDistribution" class="queue-dist"></div>
    </section>

    <main class="workspace-grid">
      <section class="card table-panel">
        <div class="panel-header">
          <h3>Bandeja de Tickets Autorizados</h3>
          <span id="ticketsCount" class="subtitle">0 registros</span>
        </div>
        <div class="table-scroll">
          <table class="tickets-table">
            <thead>
              <tr>
                <th>Código</th>
                <th>Título</th>
                <th>Área</th>
                <th>Prioridad</th>
                <th>Estado</th>
                <th>Responsable</th>
                <th>Esfuerzo</th>
                <th>Tiempo</th>
              </tr>
            </thead>
            <tbody id="ticketsTableBody">
              <tr><td colspan="8" class="subtitle">Cargando...</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="card inspector-panel" id="inspectorPanel">
        <div id="inspectorEmpty" class="inspector-empty">
          Selecciona un ticket de la tabla para abrir su expediente, delegarlo o editar su bitácora Markdown.
        </div>

        <div id="inspectorContent" style="display:none;">
          <div class="inspector-header">
            <div>
              <span id="detailCode" class="code"></span>
              <span id="detailStatusBadge" class="badge"></span>
              <span id="detailPrioBadge" class="badge"></span>
              <h3 id="detailTitle" class="detail-title"></h3>
            </div>
            <div class="quick-status-actions" id="quickStatusActions"></div>
          </div>

          <div class="detail-meta-bar" id="detailMetaBar"></div>
          <div class="notice" id="readOnlyNotice" role="status" style="display:none;">
            Solo lectura: este ticket está asignado a otro usuario. Únicamente su responsable puede modificarlo.
          </div>

          <div class="tabs-bar">
            <button type="button" class="tab-btn active" data-tab="tabBitacora">Bitácora Markdown (.md)</button>
            <button type="button" class="tab-btn" data-tab="tabManage">Estado, Delegación y Tiempo</button>
            <button type="button" class="tab-btn" data-tab="tabAudit">Trazabilidad y Auditoría</button>
          </div>

          <div id="tabBitacora" class="tab-pane active">
            <div class="md-toolbar">
              <span id="bitacoraPathLabel" class="code-path"></span>
            </div>
            <div id="bitacoraSections"></div>
          </div>

          <div id="tabManage" class="tab-pane" style="display:none;">
            <div class="manage-grid">
              <form id="formChangeStatus" class="subcard">
                <h4>Cambiar Estado del Ticket</h4>
                <label for="manageStatusSelect">Nuevo Estado</label>
                <select id="manageStatusSelect" required></select>
                <label for="manageStatusNotes">Nota de transición</label>
                <input type="text" id="manageStatusNotes" placeholder="Motivo o avance..." />
                <button type="submit">Actualizar Estado</button>
              </form>

              <form id="formDelegateTicket" class="subcard">
                <h4>Delegar / Reasignar Ticket</h4>
                <label for="delegateUserSelect">Asignar a (Subordinado / Usuario)</label>
                <select id="delegateUserSelect" required></select>
                <label for="delegateNotes">Motivo de delegación</label>
                <input type="text" id="delegateNotes" placeholder="Ej. Corresponde a especialidad de redes..." />
                <button type="submit">Delegar Ticket</button>
              </form>

              <form id="formAddWorkLog" class="subcard">
                <h4>Registrar Sesión de Trabajo</h4>
                <label for="workLogNotes">Actividad realizada</label>
                <input type="text" id="workLogNotes" required placeholder="Descripción breve del bloque trabajado..." />
                <button type="submit">Registrar Sesión</button>
              </form>
            </div>
          </div>

          <div id="tabAudit" class="tab-pane" style="display:none;">
            <h4>Sesiones de Tiempo Registradas</h4>
            <div id="workLogsContainer" class="logs-list"></div>

            <h4>Historial Inmutable de Auditoría</h4>
            <div id="auditLogsContainer" class="logs-list"></div>
          </div>
        </div>
      </section>
    </main>
  </div>

  <div id="modalNewTicket" class="modal-backdrop" style="display:none;">
    <div class="modal-card">
      <div class="panel-header">
        <h3>Crear Nuevo Ticket</h3>
        <button type="button" id="btnCloseNewTicket" class="secondary">Cerrar</button>
      </div>
      <form id="ticketForm">
        <label for="title">Título</label>
        <input type="text" id="title" required maxlength="255" placeholder="Ej. Configurar respaldo de base de datos" />

        <label for="description">Descripción inicial</label>
        <textarea id="description" rows="4" required placeholder="Contexto técnico o requerimiento..."></textarea>

        <div class="form-row-2">
          <div>
            <label for="queue_slug">Cola / Área</label>
            <select id="queue_slug"></select>
          </div>
          <div>
            <label for="priority_name">Prioridad</label>
            <select id="priority_name"></select>
          </div>
        </div>

        <div class="form-row-2">
          <div>
            <label for="estimated_points">Esfuerzo estimado (1 a 10 pts)</label>
            <input type="number" id="estimated_points" min="1" max="10" value="2" />
          </div>
          <div>
            <label for="newTicketAssignee" id="newTicketAssigneeLabel">Responsable</label>
            <select id="newTicketAssignee"></select>
          </div>
        </div>

        <button type="submit">Crear Ticket e Inicializar Bitácora .md</button>
      </form>
    </div>
  </div>

  <div id="modalUsersAdmin" class="modal-backdrop" style="display:none;">
    <div class="modal-card modal-card-wide">
      <div class="card-header-row">
        <h3>Administración de Usuarios y Credenciales</h3>
        <button type="button" id="btnCloseUsersAdmin" class="secondary">Cerrar</button>
      </div>

      <div id="usersAdminError" class="alert" role="alert"></div>
      <div id="usersGeneratedKeyBox" class="notice" role="status"></div>

      <div class="tabs-bar">
        <button type="button" class="users-tab-btn active" data-users-tab="tabUsersList">Usuarios y Llaves</button>
        <button type="button" class="users-tab-btn" data-users-tab="tabDeletionRequests">Solicitudes de Baja</button>
      </div>

      <div id="tabUsersList" class="users-tab-pane">
        <form id="formUserCreateEdit" class="subcard" style="margin-bottom:1rem;">
          <h4 id="userFormTitle">Nuevo Usuario</h4>
          <input type="hidden" id="editUserUuid" />
          <div class="form-row-2">
            <div>
              <label for="userUsername">Usuario (username)</label>
              <input type="text" id="userUsername" required minlength="3" maxlength="50" placeholder="ej. soporte_01" />
            </div>
            <div>
              <label for="userDisplayName">Nombre visible</label>
              <input type="text" id="userDisplayName" required minlength="2" maxlength="100" placeholder="Nombre completo" />
            </div>
          </div>
          <div class="form-row-2">
            <div>
              <label for="userEmail">Correo electrónico (opcional)</label>
              <input type="email" id="userEmail" maxlength="255" placeholder="usuario@empresa.local" />
            </div>
            <div>
              <label for="userRole">Rol</label>
              <select id="userRole">
                <option value="AGENT">AGENT</option>
                <option value="SUPERVISOR">SUPERVISOR</option>
                <option value="ADMIN">ADMIN</option>
              </select>
            </div>
          </div>
          <div class="form-row-2">
            <div>
              <label for="userManagerUuid">Supervisor directo</label>
              <select id="userManagerUuid">
                <option value="">Sin supervisor</option>
              </select>
            </div>
            <div id="userDeviceLabelWrap">
              <label for="userDeviceLabel">Etiqueta de llave inicial</label>
              <input type="text" id="userDeviceLabel" value="pc_principal" maxlength="50" />
            </div>
          </div>
          <div class="form-row-2" style="align-items:center;">
            <label class="toggle-closed" id="userCanManageWrap">
              <input type="checkbox" id="userCanManage" />
              Permitir gestionar usuarios (sin borrar)
            </label>
            <div style="display:flex;gap:0.5rem;justify-content:flex-end;">
              <button type="button" id="btnResetUserForm" class="secondary">Limpiar</button>
              <button type="submit" class="btn-primary" id="btnSubmitUserForm">Guardar Usuario</button>
            </div>
          </div>
        </form>

        <div class="table-wrap" style="max-height:240px;overflow-y:auto;">
          <table>
            <thead>
              <tr>
                <th>Usuario</th>
                <th>Nombre</th>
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

        <div id="userKeysPanel" class="subcard" style="display:none;margin-top:1rem;">
          <div class="card-header-row">
            <h4 id="userKeysTitle">Credenciales del usuario</h4>
            <button type="button" id="btnCloseKeysPanel" class="secondary">Ocultar</button>
          </div>
          <form id="formCreateApiKey" class="form-row-2" style="align-items:end;margin-bottom:0.75rem;">
            <div>
              <label for="newKeyDeviceLabel">Etiqueta de dispositivo</label>
              <input type="text" id="newKeyDeviceLabel" required maxlength="50" placeholder="ej. laptop_soporte" />
            </div>
            <button type="submit" class="btn-primary">Generar Nueva API Key</button>
          </form>
          <div id="userKeysList" class="logs-list"></div>
        </div>

        <div id="userNfcPanel" class="subcard" style="display:none;margin-top:1rem;">
          <div class="card-header-row">
            <h4 id="userNfcTitle">Tarjetas NFC del usuario</h4>
            <button type="button" id="btnCloseNfcPanel" class="secondary">Ocultar</button>
          </div>
          <form id="formCreateNfcCard" class="form-row-2" style="align-items:end;margin-bottom:0.75rem;">
            <div>
              <label for="newNfcCardLabel">Etiqueta de tarjeta</label>
              <input type="text" id="newNfcCardLabel" required maxlength="50" value="tarjeta_principal" />
            </div>
            <div>
              <label for="newNfcCardPin">PIN (4 a 8 dígitos)</label>
              <input type="password" id="newNfcCardPin" required pattern="[0-9]{4,8}" inputmode="numeric" maxlength="8" placeholder="Ej. 4829" />
            </div>
            <button type="submit" class="btn-primary">Emitir Tarjeta NFC</button>
          </form>
          <div id="userNfcList" class="logs-list"></div>
        </div>
      </div>

      <div id="tabDeletionRequests" class="users-tab-pane" style="display:none;">
        <div id="deletionRequestsList" class="logs-list"></div>
      </div>
    </div>
  </div>

  <div id="modalChangePassword" class="modal-backdrop" style="display:none;">
    <div class="modal-card">
      <div class="card-header-row">
        <h3>Definir / Cambiar Contraseña</h3>
        <button type="button" id="btnCloseChangePassword" class="secondary">Cancelar</button>
      </div>
      <div id="changePasswordError" class="alert" role="alert"></div>
      <form id="formChangePassword">
        <label for="currentPasswordInput">Contraseña actual (deja vacío si es tu primera contraseña)</label>
        <input type="password" id="currentPasswordInput" autocomplete="current-password" />
        <label for="newPasswordInput">Nueva contraseña (mínimo 8 caracteres)</label>
        <input type="password" id="newPasswordInput" required minlength="8" autocomplete="new-password" />
        <button type="submit" class="btn-primary">Guardar Contraseña</button>
      </form>
    </div>
  </div>

  <script src="/app.js"></script>
  <script src="/auth_ui.js"></script>
  <script src="/users_admin.js"></script>
</body>
</html>
