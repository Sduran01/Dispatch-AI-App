// Form values for a load (strings, as typed) and their conversion to the API's
// LoadCreate body. Rules mirror backend/app/schemas/loads.py.
import { z } from "zod";

import { NONE } from "@/components/management";
import type { EquipmentType, Load, LoadCreate, LoadStatus } from "@/lib/api/types";
import { localToUtc, STATE_TIME_ZONES, utcToLocal } from "@/lib/timezones";
import { optionalText, required } from "@/lib/validation";

const orNull = (value: string) => (value === NONE ? null : value);
const idOrNull = (value: string) => (value === NONE ? null : Number(value));
const longText = z
  .string()
  .trim()
  .max(5000, "At most 5000 characters.")
  .transform((value) => value || null);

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
    notes: longText,
    driver_instructions: longText,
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
  // The broker is optional and linked only by MC or DOT number (shared broker records
  // always have one). A name alone is not enough to identify it, so the load is saved
  // without a broker; it can be added later.
  .transform(({ broker_name, broker_mc, broker_dot, ...load }): LoadCreate => ({
    ...load,
    broker:
      broker_mc || broker_dot
        ? { name: broker_name || null, mc_number: broker_mc || null, dot_number: broker_dot || null }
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
      driver_instructions: "",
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
    driver_instructions: load.driver_instructions ?? "",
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

/** The `fields` of a processed extraction (backend app/extraction/normalize.py). */
export type ExtractedFields = {
  load_number: string | null;
  rate: string | null;
  broker_name: string | null;
  broker_mc: string | null;
  broker_dot: string | null;
  broker_contact_name: string | null;
  broker_contact_phone: string | null;
  broker_contact_email: string | null;
  commodity: string | null;
  weight_lbs: number | null;
  equipment_type: EquipmentType | null;
  stops: {
    stop_type: "pickup" | "delivery";
    facility_name: string | null;
    address: string | null;
    city: string | null;
    state: string | null;
    zip: string | null;
    window_start: string | null;
    window_end: string | null;
    reference: string | null;
  }[];
};

/** Form values pre-filled from a rate confirmation. Times are already facility-local;
 * the time zone comes from the stop's state, as when typing. */
export function extractionDefaults(fields: ExtractedFields): LoadFormValues {
  const empty = loadDefaults();
  return {
    ...empty,
    load_number: fields.load_number ?? "",
    rate: fields.rate ?? "",
    broker_name: fields.broker_name ?? "",
    broker_mc: fields.broker_mc ?? "",
    broker_dot: fields.broker_dot ?? "",
    broker_contact_name: fields.broker_contact_name ?? "",
    broker_contact_phone: fields.broker_contact_phone ?? "",
    broker_contact_email: fields.broker_contact_email ?? "",
    commodity: fields.commodity ?? "",
    weight_lbs: fields.weight_lbs?.toString() ?? "",
    equipment_type: fields.equipment_type ?? NONE,
    stops: fields.stops.length
      ? fields.stops.map((stop) => ({
          stop_type: stop.stop_type,
          facility_name: stop.facility_name ?? "",
          address: stop.address ?? "",
          city: stop.city ?? "",
          state: stop.state ?? "",
          zip: stop.zip ?? "",
          timezone: (stop.state && STATE_TIME_ZONES[stop.state]) || NONE,
          window_start: stop.window_start ?? "",
          window_end: stop.window_end ?? "",
          reference: stop.reference ?? "",
        }))
      : empty.stops,
  };
}

export const FLAG_MESSAGES = {
  missing: "Not found on the rate confirmation.",
  uncertain: "Unclear on the document. Check this value.",
  invalid: "Couldn't read this value. Enter it from the document.",
} as const;
