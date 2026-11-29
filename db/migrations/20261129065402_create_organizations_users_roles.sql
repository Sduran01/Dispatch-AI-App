-- migrate:up

-- Organizations: tenant root. Not deleted in the MVP.
CREATE TABLE organizations (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name          text NOT NULL,
    usdot_number  text NOT NULL UNIQUE,
    mc_number     text,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT organizations_name_check         CHECK (btrim(name) <> ''),
    CONSTRAINT organizations_usdot_number_check CHECK (usdot_number ~ '^[0-9]+$'),
    CONSTRAINT organizations_mc_number_check    CHECK (mc_number ~ '^[0-9]+$')
);

CREATE TRIGGER organizations_set_updated_at
    BEFORE UPDATE ON organizations
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Roles: global reference data. Permissions are defined in application code.
CREATE TABLE roles (
    id    smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name  text NOT NULL UNIQUE,
    CONSTRAINT roles_name_check CHECK (name IN ('dispatcher', 'driver'))
);

INSERT INTO roles (name) VALUES ('dispatcher'), ('driver');

-- Users: deactivated (is_active = false), never hard-deleted.
CREATE TABLE users (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organization_id     bigint NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
    email               text NOT NULL UNIQUE,
    password_hash       text NOT NULL,
    full_name           text NOT NULL,
    phone               text,
    preferred_language  text NOT NULL DEFAULT 'en',
    is_active           boolean NOT NULL DEFAULT true,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now(),
    -- Target for tenant-consistent composite foreign keys.
    UNIQUE (organization_id, id),
    CONSTRAINT users_email_check              CHECK (email = lower(email) AND btrim(email) <> ''),
    CONSTRAINT users_full_name_check          CHECK (btrim(full_name) <> ''),
    CONSTRAINT users_preferred_language_check CHECK (preferred_language ~ '^[a-z]{2,3}(-[A-Z]{2})?$')
);

CREATE TRIGGER users_set_updated_at
    BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- User-role assignments (association rows).
CREATE TABLE user_roles (
    user_id  bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role_id  smallint NOT NULL REFERENCES roles (id) ON DELETE RESTRICT,
    PRIMARY KEY (user_id, role_id)
);

-- Refresh tokens for JWT authentication. Only a hash of the token is stored.
CREATE TABLE refresh_tokens (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash  text NOT NULL UNIQUE,
    expires_at  timestamptz NOT NULL,
    revoked_at  timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX refresh_tokens_user_id_idx ON refresh_tokens (user_id);

-- migrate:down

DROP TABLE refresh_tokens;
DROP TABLE user_roles;
DROP TABLE users;
DROP TABLE roles;
DROP TABLE organizations;
