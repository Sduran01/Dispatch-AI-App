-- migrate:up

-- Fixed equipment types, so search and the agent can filter trucks reliably.
-- Nullable: the equipment type may be unknown when a truck is first added.
ALTER TABLE trucks
    ADD CONSTRAINT trucks_equipment_type_check CHECK (
        equipment_type IN (
            'dry_van', 'reefer', 'flatbed', 'step_deck',
            'power_only', 'box_truck', 'hotshot', 'other'
        )
    );

-- migrate:down

ALTER TABLE trucks
    DROP CONSTRAINT trucks_equipment_type_check;
