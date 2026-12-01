-- Migración idempotente Fase 3A: permisos de gestión de usuarios y solicitudes de baja
ALTER TABLE user_hierarchy
    ADD COLUMN IF NOT EXISTS can_manage_users BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE user_hierarchy
SET can_manage_users = TRUE
WHERE UPPER(role) = 'ADMIN';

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

CREATE INDEX IF NOT EXISTS idx_user_del_req_status ON user_deletion_requests(status);
