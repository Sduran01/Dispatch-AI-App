import { Loader2Icon } from "lucide-react";
import type { ReactNode } from "react";

export function FullPageSpinner() {
  return (
    <div className="flex flex-1 items-center justify-center p-8" role="status" aria-label="Loading">
      <Loader2Icon className="size-6 animate-spin text-muted-foreground" />
    </div>
  );
}

export function FullPageMessage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <h1 className="text-lg font-semibold">{title}</h1>
      <div className="flex flex-col items-center gap-3 text-sm text-muted-foreground">
        {children}
      </div>
    </div>
  );
}
