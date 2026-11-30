// Appointment times are shown and entered in the facility's local time, as on rate
// confirmations and dock schedules. The API stores UTC timestamps plus the
// facility's IANA zone (load_stops.timezone).

export const US_TIME_ZONES = [
  { value: "America/New_York", label: "Eastern" },
  { value: "America/Chicago", label: "Central" },
  { value: "America/Denver", label: "Mountain" },
  { value: "America/Phoenix", label: "Arizona (no DST)" },
  { value: "America/Los_Angeles", label: "Pacific" },
  { value: "America/Anchorage", label: "Alaska" },
  { value: "Pacific/Honolulu", label: "Hawaii" },
] as const;

const ET = "America/New_York";
const CT = "America/Chicago";
const MT = "America/Denver";
const PT = "America/Los_Angeles";

/**
 * Default zone per state: the zone most of the state uses. States split between
 * zones (e.g. TX, FL, TN, KY, IN, ID, OR) can be corrected on the stop.
 */
export const STATE_TIME_ZONES: Record<string, string> = {
  AL: CT, AK: "America/Anchorage", AZ: "America/Phoenix", AR: CT, CA: PT, CO: MT, CT: ET,
  DC: ET, DE: ET, FL: ET, GA: ET, HI: "Pacific/Honolulu", IA: CT, ID: MT, IL: CT, IN: ET,
  KS: CT, KY: ET, LA: CT, MA: ET, MD: ET, ME: ET, MI: ET, MN: CT, MO: CT, MS: CT, MT: MT,
  NC: ET, ND: CT, NE: CT, NH: ET, NJ: ET, NM: MT, NV: PT, NY: ET, OH: ET, OK: CT, OR: PT,
  PA: ET, RI: ET, SC: ET, SD: CT, TN: CT, TX: CT, UT: MT, VA: ET, VT: ET, WA: PT, WI: CT,
  WV: ET, WY: MT,
};

function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)!.value);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

/** Milliseconds the zone is ahead of UTC at `date`. */
function offsetMs(date: Date, timeZone: string): number {
  const p = zonedParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** "2026-12-01T08:00" (wall-clock time in `timeZone`) → "2026-12-01T16:00:00.000Z". */
export function localToUtc(local: string, timeZone: string): string {
  const [date, time] = local.split("T");
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const wallClock = Date.UTC(year, month - 1, day, hour, minute);
  // Two passes settle the offset around daylight-saving changes.
  let utc = wallClock - offsetMs(new Date(wallClock), timeZone);
  utc = wallClock - offsetMs(new Date(utc), timeZone);
  return new Date(utc).toISOString();
}

const pad = (value: number) => String(value).padStart(2, "0");

/** "2026-12-01T16:00:00Z" → "2026-12-01T08:00" in `timeZone` (for datetime-local inputs). */
export function utcToLocal(iso: string, timeZone: string): string {
  const p = zonedParts(new Date(iso), timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** "Tue, Dec 1, 08:00 PST", in the facility's zone (or the viewer's if unknown). */
export function formatInZone(iso: string, timeZone: string | null): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: timeZone ?? undefined,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
  }).format(new Date(iso));
}

/** "08:00 PST" — for the end of a window on the same day. */
export function formatTimeInZone(iso: string, timeZone: string | null): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: timeZone ?? undefined,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
  }).format(new Date(iso));
}

export function sameDayInZone(a: string, b: string, timeZone: string | null): boolean {
  const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  return utcToLocal(a, zone).slice(0, 10) === utcToLocal(b, zone).slice(0, 10);
}
