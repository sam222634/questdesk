-- Migración idempotente Fase 4B.1: nombres separados, tipos de recuperación y solicitudes al administrador
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS first_name VARCHAR(60) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS last_name VARCHAR(60) NOT NULL DEFAULT '';

UPDATE users
SET first_name = split_part(BTRIM(display_name), ' ', 1),
    last_name = BTRIM(SUBSTRING(BTRIM(display_name) FROM LENGTH(split_part(BTRIM(display_name), ' ', 1)) + 1))
WHERE first_name = '' AND display_name IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_users_first_name ON users(first_name);
CREATE INDEX IF NOT EXISTS idx_users_last_name ON users(last_name);

ALTER TABLE password_reset_tokens
    ADD COLUMN IF NOT EXISTS credential_type VARCHAR(20) NOT NULL DEFAULT 'PASSWORD';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_password_reset_tokens_cred_type'
    ) THEN
        ALTER TABLE password_reset_tokens
            ADD CONSTRAINT chk_password_reset_tokens_cred_type
            CHECK (credential_type IN ('PASSWORD', 'NFC_PIN', 'API_KEY'));
    END IF;
END $$;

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

CREATE INDEX IF NOT EXISTS idx_cred_rec_req_status ON credential_recovery_requests(status);
