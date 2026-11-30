from typing import Literal

# List filter for records that are deactivated rather than deleted.
ActiveStatus = Literal["active", "inactive", "all"]

# Shared by trucks and loads (trucks_equipment_type_check, loads_equipment_type_check).
EquipmentType = Literal[
    "dry_van", "reefer", "flatbed", "step_deck", "power_only", "box_truck", "hotshot", "other"
]
