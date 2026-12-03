-- ============================================================================
-- QuestDesk - Módulo 1: Esquema Relacional Normalizado (PostgreSQL 17)
-- ============================================================================

-- 1. Identidad de Usuarios (Solo datos de identidad, sin credenciales ni roles)
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    user_uuid UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
    username VARCHAR(50) UNIQUE NOT NULL,
    first_name VARCHAR(60) NOT NULL DEFAULT '',
    last_name VARCHAR(60) NOT NULL DEFAULT '',
    display_name VARCHAR(100) NOT NULL,
    email VARCHAR(255) UNIQUE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 2. Credenciales de Usuario (Aisladas de la tabla de identidad; permite múltiples dispositivos)
CREATE TABLE IF NOT EXISTS user_credentials (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_label VARCHAR(50) NOT NULL DEFAULT 'default', -- 'pc_local', 'celular_nfc', 'cli'
    api_key_hash CHAR(64) UNIQUE NOT NULL,               -- SHA-256 en hexadecimal
    is_revoked BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 3. Jerarquía y Roles de Usuario (Control de acceso y delegación a subordinados)
CREATE TABLE IF NOT EXISTS user_hierarchy (
    user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    role VARCHAR(20) NOT NULL DEFAULT 'AGENT'
        CHECK (role IN ('ADMIN', 'SUPERVISOR', 'AGENT')),
    manager_id INT REFERENCES users(id) ON DELETE SET NULL,
    can_manage_users BOOLEAN NOT NULL DEFAULT FALSE
);

-- 3.1 Solicitudes de baja de usuarios (requieren aprobación del ADMIN)
CREATE TABLE IF NOT EXISTS user_deletion_requests (
    id BIGSERIAL PRIMARY KEY,
    request_uuid UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
    target_user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    requested_by_user_id INT NOT NULL REFERENCES users(id),
    reason TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    reviewed_by_user_id INT REFERENCES users(id),
    review_notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    reviewed_at TIMESTAMP WITH TIME ZONE
);

-- 3.2 Contraseñas con hash Argon2id y política de bloqueo (3 + 5 min + 3)
CREATE TABLE IF NOT EXISTS user_passwords (
    user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    password_hash TEXT NOT NULL,
    failed_attempts INT NOT NULL DEFAULT 0,
    locked_until TIMESTAMP WITH TIME ZONE,
    is_locked BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 3.3 Tokens temporales de recuperación de credenciales (SHA-256, un solo uso)
CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id BIGSERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    credential_type VARCHAR(20) NOT NULL DEFAULT 'PASSWORD'
        CHECK (credential_type IN ('PASSWORD', 'NFC_PIN', 'API_KEY')),
    token_hash CHAR(64) UNIQUE NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE,
    created_by_user_id INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 3.5 Solicitudes de recuperación al administrador (cuando el usuario no recuerda su correo)
CREATE TABLE IF NOT EXISTS credential_recovery_requests (
    id BIGSERIAL PRIMARY KEY,
    request_uuid UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
    credential_type VARCHAR(20) NOT NULL
        CHECK (credential_type IN ('PASSWORD', 'NFC_PIN', 'API_KEY')),
    requested_first_name VARCHAR(60) NOT NULL,
    requested_last_name VARCHAR(60) NOT NULL,
    requested_username VARCHAR(50),
    matched_user_id INT REFERENCES users(id) ON DELETE SET NULL,
    notes TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'RESOLVED', 'REJECTED')),
    reviewed_by_user_id INT REFERENCES users(id) ON DELETE SET NULL,
    review_notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    reviewed_at TIMESTAMP WITH TIME ZONE
);

-- 3.4 Credenciales NFC + PIN (token opaco SHA-256 + PIN Argon2id + bloqueo 3 + 5 min + 3)
CREATE TABLE IF NOT EXISTS user_nfc_tokens (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    card_label VARCHAR(50) NOT NULL DEFAULT 'tarjeta_principal',
    token_hash CHAR(64) UNIQUE NOT NULL,
    pin_hash TEXT NOT NULL,
    failed_attempts INT NOT NULL DEFAULT 0,
    locked_until TIMESTAMP WITH TIME ZONE,
    is_locked BOOLEAN NOT NULL DEFAULT FALSE,
    is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 4. Catálogo de Colas / Áreas
CREATE TABLE IF NOT EXISTS ticket_queues (
    id SERIAL PRIMARY KEY,
    slug VARCHAR(50) UNIQUE NOT NULL,      -- 'general', 'infra', 'dev', 'personal'
    prefix VARCHAR(10) UNIQUE NOT NULL,    -- 'GEN', 'INF', 'DEV', 'PER'
    name VARCHAR(100) NOT NULL,
    description TEXT,
    next_seq INT NOT NULL DEFAULT 1,       -- Contador secuencial por cola
    is_active BOOLEAN DEFAULT TRUE
);

-- 5. Catálogo de Estados
CREATE TABLE IF NOT EXISTS ticket_statuses (
    id SERIAL PRIMARY KEY,
    name VARCHAR(50) UNIQUE NOT NULL,      -- 'NEW', 'ASSIGNED', 'IN_PROGRESS', 'BLOCKED', 'RESOLVED', 'CLOSED'
    is_closed BOOLEAN DEFAULT FALSE,
    sort_order INT DEFAULT 0
);

-- 6. Catálogo de Prioridades
CREATE TABLE IF NOT EXISTS ticket_priorities (
    id SERIAL PRIMARY KEY,
    name VARCHAR(30) UNIQUE NOT NULL,      -- 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'
    weight INT NOT NULL DEFAULT 1
);

-- 7. Entidad Central: Tickets
CREATE TABLE IF NOT EXISTS tickets (
    id BIGSERIAL PRIMARY KEY,
    ticket_code VARCHAR(30) UNIQUE NOT NULL, -- ej: "DEV-0001"
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    queue_id INT NOT NULL REFERENCES ticket_queues(id),
    status_id INT NOT NULL REFERENCES ticket_statuses(id),
    priority_id INT NOT NULL REFERENCES ticket_priorities(id),
    assigned_user_id INT NOT NULL DEFAULT 1 REFERENCES users(id),
    estimated_points INT DEFAULT 1 CHECK (estimated_points >= 1 AND estimated_points <= 10),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 8. Submódulo de Origen (Aislamiento de procedencia / Correo / CLI / Web)
CREATE TABLE IF NOT EXISTS ticket_sources (
    id BIGSERIAL PRIMARY KEY,
    ticket_id BIGINT UNIQUE NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    channel VARCHAR(30) NOT NULL,          -- 'EMAIL', 'CLI', 'WEB_UI', 'API'
    sender_email VARCHAR(255),
    message_id VARCHAR(255) UNIQUE,        -- RFC Message-ID para evitar duplicar correos
    raw_headers JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 9. Submódulo de Tiempos y Cuantificación (Registra también qué usuario trabajó la sesión)
CREATE TABLE IF NOT EXISTS ticket_work_logs (
    id BIGSERIAL PRIMARY KEY,
    ticket_id BIGINT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    user_id INT NOT NULL DEFAULT 1 REFERENCES users(id),
    started_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMP WITH TIME ZONE,
    duration_minutes INT GENERATED ALWAYS AS (
        CASE
            WHEN ended_at IS NOT NULL THEN GREATEST(1, EXTRACT(EPOCH FROM (ended_at - started_at))::INT / 60)
            ELSE NULL
        END
    ) STORED,
    notes TEXT
);

-- 10. Submódulo de Documentos y Bitácora Markdown
CREATE TABLE IF NOT EXISTS ticket_documents (
    id BIGSERIAL PRIMARY KEY,
    ticket_id BIGINT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    doc_type VARCHAR(50) NOT NULL,         -- 'MARKDOWN_BITACORA', 'LOG_FILE', 'EXTERNAL_URL'
    uri VARCHAR(1000) NOT NULL,            -- ej: "bitacoras/DEV-0001.md"
    sync_status VARCHAR(30) DEFAULT 'SYNCED',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE (ticket_id, uri)
);

-- 11. Trazabilidad e Historial Inmutable (Auditoría)
CREATE TABLE IF NOT EXISTS ticket_audit_log (
    id BIGSERIAL PRIMARY KEY,
    ticket_id BIGINT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    action VARCHAR(50) NOT NULL,           -- 'CREATED', 'STATUS_CHANGED', 'ASSIGNED', 'TIME_LOGGED'
    old_value JSONB,
    new_value JSONB,
    actor VARCHAR(100) DEFAULT 'system',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Índices
CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status_id);
CREATE INDEX IF NOT EXISTS idx_tickets_queue ON tickets(queue_id);
CREATE INDEX IF NOT EXISTS idx_tickets_assigned_user ON tickets(assigned_user_id);
CREATE INDEX IF NOT EXISTS idx_tickets_code ON tickets(ticket_code);
CREATE INDEX IF NOT EXISTS idx_work_logs_ticket ON ticket_work_logs(ticket_id);
CREATE INDEX IF NOT EXISTS idx_user_hierarchy_manager ON user_hierarchy(manager_id);
CREATE INDEX IF NOT EXISTS idx_user_del_req_status ON user_deletion_requests(status);
CREATE INDEX IF NOT EXISTS idx_users_first_name ON users(first_name);
CREATE INDEX IF NOT EXISTS idx_users_last_name ON users(last_name);
CREATE INDEX IF NOT EXISTS idx_pwd_reset_user ON password_reset_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_user_nfc_user ON user_nfc_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_cred_rec_req_status ON credential_recovery_requests(status);

-- ============================================================================
-- Triggers: Actualización de timestamps y Bus de Eventos nativo (pg_notify)
-- ============================================================================
CREATE OR REPLACE FUNCTION set_ticket_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_tickets_updated_at ON tickets;
CREATE TRIGGER trg_tickets_updated_at
BEFORE UPDATE ON tickets
FOR EACH ROW EXECUTE FUNCTION set_ticket_updated_at();

CREATE OR REPLACE FUNCTION notify_ticket_event()
RETURNS TRIGGER AS $$
DECLARE
    payload JSON;
    event_name TEXT;
    v_status_name VARCHAR(50);
    v_is_closed BOOLEAN;
    v_queue_slug VARCHAR(50);
    v_queue_name VARCHAR(100);
    v_priority_name VARCHAR(30);
    v_priority_weight INT;
    v_assignee_uuid UUID;
    v_assignee_username VARCHAR(50);
BEGIN
    IF TG_OP = 'INSERT' THEN
        event_name := 'ticket.created';
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.status_id IS DISTINCT FROM NEW.status_id THEN
            event_name := 'ticket.status_changed';
        ELSIF OLD.assigned_user_id IS DISTINCT FROM NEW.assigned_user_id THEN
            event_name := 'ticket.assigned';
        ELSE
            event_name := 'ticket.updated';
        END IF;
    END IF;

    SELECT name, is_closed INTO v_status_name, v_is_closed FROM ticket_statuses WHERE id = NEW.status_id;
    SELECT slug, name INTO v_queue_slug, v_queue_name FROM ticket_queues WHERE id = NEW.queue_id;
    SELECT name, weight INTO v_priority_name, v_priority_weight FROM ticket_priorities WHERE id = NEW.priority_id;
    SELECT user_uuid, username INTO v_assignee_uuid, v_assignee_username FROM users WHERE id = NEW.assigned_user_id;

    payload := json_build_object(
        'event', event_name,
        'ticket_code', NEW.ticket_code,
        'status_name', v_status_name,
        'is_closed', v_is_closed,
        'queue_slug', v_queue_slug,
        'queue_name', v_queue_name,
        'priority_name', v_priority_name,
        'priority_weight', v_priority_weight,
        'assignee_uuid', v_assignee_uuid,
        'assignee_username', v_assignee_username,
        'estimated_points', NEW.estimated_points,
        'timestamp', NOW()
    );

    PERFORM pg_notify('ticket_events', payload::text);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ticket_events ON tickets;
CREATE TRIGGER trg_ticket_events
AFTER INSERT OR UPDATE ON tickets
FOR EACH ROW EXECUTE FUNCTION notify_ticket_event();

-- ============================================================================
-- Datos Semilla Iniciales (Usuario Local por defecto y Catálogos Base)
-- ============================================================================
INSERT INTO users (id, username, first_name, last_name, display_name, email) VALUES
    (1, 'local', 'Usuario', 'Principal', 'Usuario Principal', 'local@questdesk.internal')
ON CONFLICT (username) DO NOTHING;

SELECT setval(pg_get_serial_sequence('users', 'id'), COALESCE((SELECT MAX(id) FROM users), 1));

INSERT INTO user_hierarchy (user_id, role, manager_id, can_manage_users) VALUES
    (1, 'ADMIN', NULL, TRUE)
ON CONFLICT (user_id) DO NOTHING;

-- Hash SHA-256 de la llave local por defecto: 'questdesk-local-dev-key'
INSERT INTO user_credentials (user_id, device_label, api_key_hash) VALUES
    (1, 'default_local', encode(sha256('questdesk-local-dev-key'::bytea), 'hex'))
ON CONFLICT (api_key_hash) DO NOTHING;

INSERT INTO ticket_queues (slug, prefix, name, description) VALUES
    ('general', 'GEN', 'General', 'Cola general de tareas y pendientes'),
    ('infra', 'INF', 'Infraestructura y Sistemas', 'Servidores, redes, despliegues y soporte'),
    ('dev', 'DEV', 'Desarrollo', 'Código, corrección de bugs y arquitectura'),
    ('personal', 'PER', 'Personal', 'Responsabilidades y objetivos personales')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO ticket_statuses (name, is_closed, sort_order) VALUES
    ('NEW', FALSE, 10),
    ('ASSIGNED', FALSE, 20),
    ('IN_PROGRESS', FALSE, 30),
    ('BLOCKED', FALSE, 40),
    ('RESOLVED', TRUE, 50),
    ('CLOSED', TRUE, 60)
ON CONFLICT (name) DO NOTHING;

INSERT INTO ticket_priorities (name, weight) VALUES
    ('LOW', 1),
    ('MEDIUM', 2),
    ('HIGH', 3),
    ('CRITICAL', 5)
ON CONFLICT (name) DO NOTHING;
