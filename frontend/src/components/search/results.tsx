"use client";

// Search results (FR-5), shared by the header search panel and the /search page.

import { FileTextIcon, PackageIcon, SparklesIcon, TruckIcon, UserIcon, type LucideIcon } from "lucide-react";
import { Fragment, useEffect, useState, type ReactNode } from "react";

import { DocTypeTag, LinkTag } from "@/components/documents/tags";
import { StatusBadge } from "@/components/loads/status-badge";
import type { DocumentHit, DriverHit, LoadHit, SearchResults, TruckHit } from "@/lib/api/types";
import { EQUIPMENT_LABELS } from "@/lib/labels";
import { cn } from "@/lib/utils";

export type ResultKind = "load" | "driver" | "truck" | "document";

/** One selectable result, flattened across groups for keyboard navigation. */
export type Entry =
  | { kind: "load"; hit: LoadHit }
  | { kind: "driver"; hit: DriverHit }
  | { kind: "truck"; hit: TruckHit }
  | { kind: "document"; hit: DocumentHit };

export const GROUPS: { kind: ResultKind; key: "loads" | "drivers" | "trucks" | "documents"; label: string; icon: LucideIcon }[] = [
  { kind: "load", key: "loads", label: "Loads", icon: PackageIcon },
  { kind: "driver", key: "drivers", label: "Drivers", icon: UserIcon },
  { kind: "truck", key: "trucks", label: "Trucks", icon: TruckIcon },
  { kind: "document", key: "documents", label: "Documents", icon: FileTextIcon },
];

export function entriesOf(results: SearchResults | undefined): Entry[] {
  if (!results) return [];
  return [
    ...results.loads.items.map((hit) => ({ kind: "load" as const, hit })),
    ...results.drivers.items.map((hit) => ({ kind: "driver" as const, hit })),
    ...results.trucks.items.map((hit) => ({ kind: "truck" as const, hit })),
    ...results.documents.items.map((hit) => ({ kind: "document" as const, hit })),
  ];
}

export function entryKey(entry: Entry): string {
  return `${entry.kind}-${entry.hit.id}`;
}

/** Where a result leads. Documents open in a dialog instead (see onOpenDocument). */
export function hrefFor(entry: Entry): string | null {
  switch (entry.kind) {
    case "load":
      return `/loads/${entry.hit.id}`;
    case "driver":
      return `/drivers?driver=${entry.hit.id}`;
    case "truck":
      return `/trucks?truck=${entry.hit.id}`;
    case "document":
      return null;
  }
}

/** The value after `delay` ms without changes (for search-as-you-type). */
export function useDebounced<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

const MARK = "rounded-sm bg-amber-200/80 px-0.5 font-medium text-inherit dark:bg-amber-400/30";

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** `text` with the query's words highlighted, as the backend matched them. */
export function Highlight({ text, query }: { text: string; query: string }) {
  const words = query.split(/\s+/).filter(Boolean).map(escapeRegExp);
  if (words.length === 0) return <>{text}</>;
  const parts = text.split(new RegExp(`(${words.join("|")})`, "gi"));
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <mark key={index} className={MARK}>
            {part}
          </mark>
        ) : (
          <Fragment key={index}>{part}</Fragment>
        ),
      )}
    </>
  );
}

function Snippet({ hit, className }: { hit: DocumentHit; className?: string }) {
  if (hit.snippet.length === 0) return null;
  return (
    <p className={cn("text-xs leading-relaxed text-muted-foreground", className)}>
      {hit.page_number && <span className="font-medium text-foreground/70">Page {hit.page_number} · </span>}
      {hit.snippet.map((part, index) =>
        part.match ? (
          <mark key={index} className={MARK}>
            {part.text}
          </mark>
        ) : (
          <Fragment key={index}>{part.text}</Fragment>
        ),
      )}
    </p>
  );
}

function Line({ title, meta, aside }: { title: ReactNode; meta?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{title}</p>
        {meta && <p className="truncate text-xs text-muted-foreground">{meta}</p>}
      </div>
      {aside && <div className="flex shrink-0 items-center gap-2">{aside}</div>}
    </div>
  );
}

function joined(...parts: (string | null | undefined | false)[]) {
  return parts.filter(Boolean).join(" · ");
}

function shortDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** The content of one result row. `full` (the /search page) shows more detail. */
export function EntryContent({ entry, query, full = false }: { entry: Entry; query: string; full?: boolean }) {
  switch (entry.kind) {
    case "load": {
      const { hit } = entry;
      const route = hit.origin && hit.destination ? `${hit.origin} → ${hit.destination}` : hit.origin;
      return (
        <Line
          title={
            <>
              Load <Highlight text={hit.load_number} query={query} />
            </>
          }
          meta={
            <Highlight
              query={query}
              text={joined(
                route,
                hit.broker_name,
                full && hit.pickup_at && `Pickup ${shortDate(hit.pickup_at)}`,
                hit.driver_name,
                full && hit.truck_unit_number && `Unit ${hit.truck_unit_number}`,
              )}
            />
          }
          aside={<StatusBadge status={hit.status} />}
        />
      );
    }
    case "driver": {
      const { hit } = entry;
      return (
        <Line
          title={<Highlight text={hit.full_name} query={query} />}
          meta={
            <Highlight
              query={query}
              text={joined(hit.phone, hit.truck_unit_number && `Unit ${hit.truck_unit_number}`) || "No phone or truck"}
            />
          }
          aside={!hit.is_active && <span className="text-xs text-muted-foreground">Inactive</span>}
        />
      );
    }
    case "truck": {
      const { hit } = entry;
      return (
        <Line
          title={
            <>
              Unit <Highlight text={hit.unit_number} query={query} />
            </>
          }
          meta={
            <Highlight
              query={query}
              text={
                joined(hit.equipment_type && EQUIPMENT_LABELS[hit.equipment_type], hit.plate, hit.driver_names) ||
                "No details"
              }
            />
          }
          aside={!hit.is_active && <span className="text-xs text-muted-foreground">Inactive</span>}
        />
      );
    }
    case "document": {
      const { hit } = entry;
      const byMeaning = hit.matched.length === 1 && hit.matched[0] === "meaning";
      return (
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Line
            title={<Highlight text={hit.title} query={query} />}
            aside={
              <>
                {byMeaning && (
                  <span
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground"
                    title="None of the exact words appear, but the passage is about the same thing."
                  >
                    <SparklesIcon className="size-3" />
                    Similar
                  </span>
                )}
                <DocTypeTag docType={hit.doc_type} />
              </>
            }
          />
          <Snippet hit={hit} className={full ? undefined : "line-clamp-2"} />
          {full && hit.links.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {hit.links.map((link) => (
                <LinkTag key={link.id} link={link} />
              ))}
            </div>
          )}
        </div>
      );
    }
  }
}
