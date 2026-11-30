// Client-side rules mirroring the backend's Pydantic models, so most mistakes
// are caught before a request. The backend remains the source of truth.
import { z } from "zod";

const trimmed = (max: number) => z.string().trim().max(max, `At most ${max} characters.`);

export const required = (label: string, max = 200) =>
  trimmed(max).min(1, `${label} is required.`);

/** Optional text: an empty input is sent as null. */
export const optionalText = (max: number) =>
  trimmed(max).transform((value) => (value === "" ? null : value));

export const email = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, "Enter a valid email address.");

export const newPassword = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(128, "At most 128 characters.");

export const digitsId = (label: string) =>
  z.string().trim().regex(/^[0-9]{1,10}$/, `${label} must be 1–10 digits.`);

export const optionalDigitsId = (label: string) =>
  z
    .string()
    .trim()
    .regex(/^[0-9]{0,10}$/, `${label} must be up to 10 digits.`)
    .transform((value) => (value === "" ? null : value));

/** 17 characters, no I, O, or Q; uppercased like the backend. Empty means none. */
export const optionalVin = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^([A-HJ-NPR-Z0-9]{17})?$/, "A VIN is 17 letters and digits, without I, O, or Q.")
  .transform((value) => (value === "" ? null : value));
