import type { EquipmentType } from "@/lib/api/types";

export const EQUIPMENT_LABELS: Record<EquipmentType, string> = {
  dry_van: "Dry van",
  reefer: "Reefer",
  flatbed: "Flatbed",
  step_deck: "Step deck",
  power_only: "Power only",
  box_truck: "Box truck",
  hotshot: "Hotshot",
  other: "Other",
};

export const EQUIPMENT_OPTIONS = Object.entries(EQUIPMENT_LABELS).map(([value, label]) => ({
  value,
  label,
}));

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
