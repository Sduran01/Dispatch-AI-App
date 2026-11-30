// Form values for a load (strings, as typed) and their conversion to the API's
// LoadCreate body. Rules mirror backend/app/schemas/loads.py.
import { z } from "zod";

import { NONE } from "@/components/management";
import type { EquipmentType, Load, LoadCreate, LoadStatus } from "@/lib/api/types";
import { localToUtc, utcToLocal } from "@/lib/timezones";
import { optionalText, required } from "@/lib/validation";

const orNull = (value: string) => (value === NONE ? null : value);
const idOrNull = (value: string) => (value === NONE ? null : Number(value));

const stopSchema = z
  .object({
    stop_type: z.enum(["pickup", "delivery"]),
    facility_name: optionalText(200),
    address: required("Address", 300),
    city: required("City", 100),
    state: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/, "Use the 2-letter state code."),
    zip: optionalText(10),
    timezone: z.string(),
    // datetime-local values ("2026-12-01T08:00") in the facility's time zone.
    window_start: z.string(),
    window_end: z.string(),
    reference: optionalText(100),
  })
  .superRefine((stop, ctx) => {
    if (stop.window_end && !stop.window_start) {
      ctx.addIssue({ code: "custom", path: ["window_start"], message: "Enter when the window starts." });
    }
    if (stop.window_start && stop.timezone === NONE) {
      ctx.addIssue({ code: "custom", path: ["timezone"], message: "Choose the facility's time zone." });
    }
    if (stop.window_start && stop.window_end && stop.window_end < stop.window_start) {
      ctx.addIssue({ code: "custom", path: ["window_end"], message: "The window can't end before it starts." });
    }
  })
  .transform((stop) => {
    const timezone = orNull(stop.timezone);
    const toUtc = (local: string) => (local && timezone ? localToUtc(local, timezone) : null);
    return {
      ...stop,
      timezone,
      window_start: toUtc(stop.window_start),
      window_end: toUtc(stop.window_end),
    };
  });

const digits = z
  .string()
  .trim()
  .regex(/^[0-9]{0,10}$/, "Digits only.");

export const loadSchema = z
  .object({
    load_number: required("Load number", 50),
    broker_name: z.string().trim().max(200),
    broker_mc: digits,
    broker_dot: digits,
    broker_contact_name: optionalText(200),
    broker_contact_phone: optionalText(40),
    broker_contact_email: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^([^@\s]+@[^@\s]+\.[^@\s]+)?$/, "Enter a valid email address.")
      .transform((value) => value || null),
    rate: z
      .string()
      .trim()
      .regex(/^([0-9]{1,8}(\.[0-9]{1,2})?)?$/, "Enter an amount like 2450.50.")
      .transform((value) => value || null),
    commodity: optionalText(200),
    weight_lbs: z
      .string()
      .trim()
      .regex(/^([1-9][0-9]{0,6})?$/, "Enter whole pounds, e.g. 42000.")
      .transform((value) => (value ? Number(value) : null))
      .refine((value) => value === null || value <= 1_000_000, "At most 1,000,000 lbs."),
    equipment_type: z.string().transform((value) => orNull(value) as EquipmentType | null),
    notes: z
      .string()
      .trim()
      .max(5000, "At most 5000 characters.")
      .transform((value) => value || null),
    driver_id: z.string().transform(idOrNull),
    truck_id: z.string().transform(idOrNull),
    stops: z
      .array(stopSchema)
      .min(2, "Add at least a pickup and a delivery.")
      .max(20, "At most 20 stops.")
      .superRefine((stops, ctx) => {
        const types = new Set(stops.map((stop) => stop.stop_type));
        if (!types.has("pickup") || !types.has("delivery")) {
          ctx.addIssue({ code: "custom", message: "A load needs at least one pickup and one delivery." });
        }
      }),
  })
  .superRefine((load, ctx) => {
    const hasNumber = Boolean(load.broker_mc || load.broker_dot);
    if (hasNumber && !load.broker_name) {
      ctx.addIssue({ code: "custom", path: ["broker_name"], message: "Enter the broker's name." });
    }
    if (load.broker_name && !hasNumber) {
      ctx.addIssue({ code: "custom", path: ["broker_mc"], message: "Enter an MC or DOT number." });
    }
  })
  .transform(({ broker_name, broker_mc, broker_dot, ...load }): LoadCreate => ({
    ...load,
    broker: broker_name
      ? { name: broker_name, mc_number: broker_mc || null, dot_number: broker_dot || null }
      : null,
    document_ids: [],
  }));

export type LoadFormValues = z.input<typeof loadSchema>;
export type StopFormValues = LoadFormValues["stops"][number];

export function emptyStop(stop_type: "pickup" | "delivery"): StopFormValues {
  return {
    stop_type,
    facility_name: "",
    address: "",
    city: "",
    state: "",
    zip: "",
    timezone: NONE,
    window_start: "",
    window_end: "",
    reference: "",
  };
}

/** Form values for a new load, or for editing `load`. */
export function loadDefaults(load?: Load): LoadFormValues {
  if (!load) {
    return {
      load_number: "",
      broker_name: "",
      broker_mc: "",
      broker_dot: "",
      broker_contact_name: "",
      broker_contact_phone: "",
      broker_contact_email: "",
      rate: "",
      commodity: "",
      weight_lbs: "",
      equipment_type: NONE,
      notes: "",
      driver_id: NONE,
      truck_id: NONE,
      stops: [emptyStop("pickup"), emptyStop("delivery")],
    };
  }
  return {
    load_number: load.load_number,
    broker_name: load.broker?.name ?? "",
    broker_mc: load.broker?.mc_number ?? "",
    broker_dot: load.broker?.dot_number ?? "",
    broker_contact_name: load.broker_contact_name ?? "",
    broker_contact_phone: load.broker_contact_phone ?? "",
    broker_contact_email: load.broker_contact_email ?? "",
    rate: load.rate ?? "",
    commodity: load.commodity ?? "",
    weight_lbs: load.weight_lbs?.toString() ?? "",
    equipment_type: load.equipment_type ?? NONE,
    notes: load.notes ?? "",
    driver_id: load.driver ? String(load.driver.id) : NONE,
    truck_id: load.truck ? String(load.truck.id) : NONE,
    stops: load.stops.map((stop) => ({
      stop_type: stop.stop_type,
      facility_name: stop.facility_name ?? "",
      address: stop.address,
      city: stop.city,
      state: stop.state,
      zip: stop.zip ?? "",
      timezone: stop.timezone ?? NONE,
      window_start: stop.window_start && stop.timezone ? utcToLocal(stop.window_start, stop.timezone) : "",
      window_end: stop.window_end && stop.timezone ? utcToLocal(stop.window_end, stop.timezone) : "",
      reference: stop.reference ?? "",
    })),
  };
}

export type { LoadStatus };
