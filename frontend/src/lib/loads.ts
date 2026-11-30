// Load status flow, mirrored from backend/app/services/loads.py (TRANSITIONS) so
// the UI only offers allowed moves. The backend still enforces the rules.
import type { LoadStatus } from "@/lib/api/types";

export const STATUS_LABELS: Record<LoadStatus, string> = {
  booked: "Booked",
  dispatched: "Dispatched",
  in_transit: "In transit",
  delivered: "Delivered",
  invoiced: "Invoiced",
  paid: "Paid",
  cancelled: "Cancelled",
};

const FLOW: LoadStatus[] = ["booked", "dispatched", "in_transit", "delivered", "invoiced", "paid"];

/** The next step in the flow, if any. */
export function nextStatus(status: LoadStatus): LoadStatus | null {
  const index = FLOW.indexOf(status);
  return index >= 0 && index < FLOW.length - 1 ? FLOW[index + 1] : null;
}

/** One step back (to fix a mistake), if any. */
export function previousStatus(status: LoadStatus): LoadStatus | null {
  const index = FLOW.indexOf(status);
  return index > 0 ? FLOW[index - 1] : null;
}

export const CANCELLABLE: ReadonlySet<LoadStatus> = new Set(["booked", "dispatched", "in_transit"]);
export const NOT_DELETABLE: ReadonlySet<LoadStatus> = new Set(["invoiced", "paid"]);
/** dispatched, in_transit, and delivered need a driver and a truck. */
export const REQUIRES_ASSIGNMENT: ReadonlySet<LoadStatus> = new Set([
  "dispatched",
  "in_transit",
  "delivered",
]);
export const ACTIVE_STATUSES: LoadStatus[] = ["booked", "dispatched", "in_transit"];

export const LOAD_TABS = {
  active: { label: "Active", statuses: ACTIVE_STATUSES },
  completed: { label: "Completed", statuses: ["delivered", "invoiced", "paid"] as LoadStatus[] },
  cancelled: { label: "Cancelled", statuses: ["cancelled"] as LoadStatus[] },
  all: { label: "All", statuses: undefined },
} as const;

export type LoadTab = keyof typeof LOAD_TABS;

/** "$2,450.50" from the API's decimal string. */
export function formatRate(rate: string | null | undefined): string {
  if (rate === null || rate === undefined) return "—";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(rate));
}
