import { Badge } from "@/components/ui/badge";
import type { LoadStatus } from "@/lib/api/types";
import { STATUS_LABELS } from "@/lib/loads";
import { cn } from "@/lib/utils";

const STYLES: Record<LoadStatus, string> = {
  booked: "bg-sky-100 text-sky-900",
  dispatched: "bg-indigo-100 text-indigo-900",
  in_transit: "bg-amber-100 text-amber-900",
  delivered: "bg-emerald-100 text-emerald-900",
  invoiced: "bg-violet-100 text-violet-900",
  paid: "bg-green-200 text-green-950",
  cancelled: "bg-muted text-muted-foreground line-through",
};

export function StatusBadge({ status }: { status: LoadStatus }) {
  return (
    <Badge variant="secondary" className={cn("border-transparent", STYLES[status])}>
      {STATUS_LABELS[status]}
    </Badge>
  );
}
