<?php
declare(strict_types=1);

if (!defined('QUESTDESK_ENTRYPOINT')) {
    http_response_code(403);
    exit;
}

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

    if (!preg_match('#^/(auth/(?:me|change-password)|catalogs|tickets(?:/[A-Za-z0-9_-]+(?:/(?:status|priority|assign|work-logs|bitacora(?:/sections/(?:investigacion|causa_raiz|solucion))?))?)?|users(?:/(?:deletion-requests|recovery-requests)(?:/[0-9a-fA-F-]+)?|/[0-9a-fA-F-]+(?:/(?:keys(?:/[0-9]+)?|deletion-requests|unlock|password-reset-token|nfc-cards(?:/[0-9]+)?))?)?)$#', $endpoint)) {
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
