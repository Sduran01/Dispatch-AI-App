-- migrate:up

-- Trucks: deactivated (is_active = false), not hard-deleted in normal operation.
CREATE TABLE trucks (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organization_id  bigint NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
    unit_number      text NOT NULL,
    vin              text,
    plate            text,
    equipment_type   text,
    is_active        boolean NOT NULL DEFAULT true,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id),
    UNIQUE (organization_id, unit_number),
    CONSTRAINT trucks_unit_number_check CHECK (btrim(unit_number) <> '')
);

CREATE TRIGGER trucks_set_updated_at
    BEFORE UPDATE ON trucks
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Drivers: optionally linked 1:1 to a user account in the same organization.
-- current_truck_id is intentionally not unique (team drivers may share a truck).
CREATE TABLE drivers (
    id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organization_id   bigint NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
    user_id           bigint UNIQUE,
    full_name         text NOT NULL,
    phone             text,
    cdl_number        text,
    current_truck_id  bigint,
    is_active         boolean NOT NULL DEFAULT true,
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id),
    FOREIGN KEY (organization_id, user_id)
        REFERENCES users (organization_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (organization_id, current_truck_id)
        REFERENCES trucks (organization_id, id) ON DELETE RESTRICT,
    CONSTRAINT drivers_full_name_check CHECK (btrim(full_name) <> '')
);

CREATE INDEX drivers_organization_id_current_truck_id_idx
    ON drivers (organization_id, current_truck_id);

CREATE TRIGGER drivers_set_updated_at
    BEFORE UPDATE ON drivers
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- migrate:down

DROP TABLE drivers;
DROP TABLE trucks;
