-- migrate:up

-- Load notes by audience (requirements §6, Loads):
--   notes                internal: dispatchers read and write; never shown to drivers.
--   driver_instructions  written by dispatchers for the assigned driver (read-only for them).
--   driver_notes         written by the assigned driver; dispatchers read them.
ALTER TABLE loads
    ADD COLUMN driver_instructions text,
    ADD COLUMN driver_notes text;

-- migrate:down

ALTER TABLE loads
    DROP COLUMN driver_notes,
    DROP COLUMN driver_instructions;
