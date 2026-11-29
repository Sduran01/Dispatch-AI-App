-- migrate:up

-- Shared trigger function that keeps updated_at current on every UPDATE.
-- Attached with a BEFORE UPDATE trigger to each table that has updated_at.
CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

-- migrate:down

DROP FUNCTION set_updated_at();
