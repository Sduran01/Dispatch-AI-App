import { Badge } from "@/components/ui/badge";
import type { LoadStatus } from "@/lib/api/types";
import { STATUS_LABELS } from "@/lib/loads";
import { cn } from "@/lib/utils";

const STYLES: Record<LoadStatus, string> = {
  booked: "bg-sky-100 dark:bg-sky-900/40 text-sky-900 dark:text-sky-200",
  dispatched: "bg-indigo-100 dark:bg-indigo-900/40 text-indigo-900 dark:text-indigo-200",
  in_transit: "bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-200",
  delivered: "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-900 dark:text-emerald-200",
  invoiced: "bg-violet-100 dark:bg-violet-900/40 text-violet-900 dark:text-violet-200",
  paid: "bg-green-200 dark:bg-green-900/60 text-green-950 dark:text-green-200",
  cancelled: "bg-muted text-muted-foreground line-through",
};

export function StatusBadge({ status }: { status: LoadStatus }) {
  return (
    <Badge variant="secondary" className={cn("border-transparent", STYLES[status])}>
      {STATUS_LABELS[status]}
    </Badge>
  );
}
