-- migrate:up

-- Same fixed equipment types as trucks (trucks_equipment_type_check), so loads
-- and trucks can be matched and filtered consistently. Nullable.
ALTER TABLE loads
    ADD CONSTRAINT loads_equipment_type_check CHECK (
        equipment_type IN (
            'dry_van', 'reefer', 'flatbed', 'step_deck',
            'power_only', 'box_truck', 'hotshot', 'other'
        )
    );

-- migrate:down

ALTER TABLE loads
    DROP CONSTRAINT loads_equipment_type_check;
