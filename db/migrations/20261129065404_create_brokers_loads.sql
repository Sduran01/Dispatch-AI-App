-- migrate:up

-- Brokers: global (shared across organizations), matched by MC or DOT number.
-- At least one identifier is required. Not deleted through normal application operations.
CREATE TABLE brokers (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name        text NOT NULL,
    mc_number   text UNIQUE,
    dot_number  text UNIQUE,
    phone       text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT brokers_identifier_check CHECK (num_nonnulls(mc_number, dot_number) >= 1),
    CONSTRAINT brokers_name_check       CHECK (btrim(name) <> ''),
    CONSTRAINT brokers_mc_number_check  CHECK (mc_number ~ '^[0-9]+$'),
    CONSTRAINT brokers_dot_number_check CHECK (dot_number ~ '^[0-9]+$')
);

CREATE TRIGGER brokers_set_updated_at
    BEFORE UPDATE ON brokers
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Loads: normally cancelled via status, hard-deleted only for mistaken entries.
CREATE TABLE loads (
    id                     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organization_id        bigint NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
    broker_id              bigint REFERENCES brokers (id) ON DELETE RESTRICT,
    broker_contact_name    text,
    broker_contact_phone   text,
    broker_contact_email   text,
    load_number            text NOT NULL,
    rate                   numeric(10, 2),
    commodity              text,
    weight_lbs             integer,
    equipment_type         text,
    status                 text NOT NULL DEFAULT 'booked',
    driver_id              bigint,
    truck_id               bigint,
    notes                  text,
    created_by             bigint NOT NULL,
    created_at             timestamptz NOT NULL DEFAULT now(),
    updated_at             timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id),
    FOREIGN KEY (organization_id, driver_id)
        REFERENCES drivers (organization_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (organization_id, truck_id)
        REFERENCES trucks (organization_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (organization_id, created_by)
        REFERENCES users (organization_id, id) ON DELETE RESTRICT,
    CONSTRAINT loads_load_number_check CHECK (btrim(load_number) <> ''),
    CONSTRAINT loads_rate_check        CHECK (rate >= 0),
    CONSTRAINT loads_weight_lbs_check  CHECK (weight_lbs > 0),
    CONSTRAINT loads_status_check      CHECK (status IN (
        'booked', 'dispatched', 'in_transit', 'delivered', 'invoiced', 'paid', 'cancelled'
    ))
);

CREATE INDEX loads_organization_id_status_idx      ON loads (organization_id, status);
CREATE INDEX loads_organization_id_driver_id_idx   ON loads (organization_id, driver_id);
CREATE INDEX loads_organization_id_truck_id_idx    ON loads (organization_id, truck_id);
CREATE INDEX loads_organization_id_load_number_idx ON loads (organization_id, load_number);
CREATE INDEX loads_organization_id_created_by_idx  ON loads (organization_id, created_by);
CREATE INDEX loads_broker_id_idx                   ON loads (broker_id);

CREATE TRIGGER loads_set_updated_at
    BEFORE UPDATE ON loads
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Load stops: dependent records, deleted with their load.
-- Organization ownership is inherited through the parent load.
CREATE TABLE load_stops (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    load_id        bigint NOT NULL REFERENCES loads (id) ON DELETE CASCADE,
    stop_order     smallint NOT NULL,
    stop_type      text NOT NULL,
    facility_name  text,
    address        text NOT NULL,
    city           text NOT NULL,
    state          text NOT NULL,
    zip            text,
    -- IANA time zone of the facility (e.g. 'America/Chicago'), for local display.
    timezone       text,
    window_start   timestamptz,
    window_end     timestamptz,
    reference      text,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    -- Deferrable so stops can be reordered within a single transaction.
    UNIQUE (load_id, stop_order) DEFERRABLE INITIALLY IMMEDIATE,
    CONSTRAINT load_stops_stop_order_check CHECK (stop_order > 0),
    CONSTRAINT load_stops_stop_type_check  CHECK (stop_type IN ('pickup', 'delivery')),
    CONSTRAINT load_stops_window_check     CHECK (window_end >= window_start)
);

CREATE TRIGGER load_stops_set_updated_at
    BEFORE UPDATE ON load_stops
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- migrate:down

DROP TABLE load_stops;
DROP TABLE loads;
DROP TABLE brokers;
