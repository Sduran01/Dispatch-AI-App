"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Loader2Icon, SearchIcon } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { PageHeader } from "@/components/app-shell";
import { DocumentDialog } from "@/components/documents/document-dialog";
import { EntryContent, GROUPS, entriesOf, entryKey, hrefFor, useDebounced, type ResultKind } from "@/components/search/results";
import { searchHint } from "@/components/search/search-panel";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useCan } from "@/lib/auth";
import { queries } from "@/lib/queries";
import { cn } from "@/lib/utils";

const PAGE_LIMIT = 20;

const ROW =
  "flex w-full items-center gap-3 px-4 py-3 text-left transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted";

function SearchScreen() {
  const router = useRouter();
  const can = useCan();
  const urlQuery = useSearchParams().get("q") ?? "";
  const [query, setQuery] = useState(urlQuery);
  const [syncedUrl, setSyncedUrl] = useState(urlQuery);
  const [kind, setKind] = useState<ResultKind | "all">("all");
  const [documentId, setDocumentId] = useState<number | null>(null);
  const debounced = useDebounced(query.trim(), 300);

  // A new search from the header panel while already on this page.
  if (urlQuery !== syncedUrl) {
    setSyncedUrl(urlQuery);
    if (urlQuery.trim() !== debounced) setQuery(urlQuery);
  }

  // Keep the URL in step with the box, so results can be shared and survive a reload.
  useEffect(() => {
    if (debounced === urlQuery.trim()) return;
    router.replace(debounced ? `/search?q=${encodeURIComponent(debounced)}` : "/search", { scroll: false });
    // Only when the debounced box changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  const { data, isFetching, isPending, error } = useQuery({
    ...queries.search(debounced, PAGE_LIMIT),
    placeholderData: keepPreviousData,
  });
  const results = debounced ? data : undefined;
  const entries = entriesOf(results);
  const groups = GROUPS.map((group) => ({
    ...group,
    entries: entries.filter((entry) => entry.kind === group.kind),
    hasMore: results?.[group.key].has_more ?? false,
  })).filter((group) => group.entries.length > 0);
  // A group chosen for an earlier search may have no results for this one.
  const showing = groups.some((group) => group.kind === kind) ? kind : "all";
  const shown = showing === "all" ? groups : groups.filter((group) => group.kind === showing);
  const shownQuery = results?.query ?? debounced;

  return (
    <>
      <PageHeader title="Search" description="Loads, drivers, trucks, and documents in one place." />
      <div className="relative mb-4 max-w-2xl">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          aria-label="Search"
          autoFocus
          maxLength={200}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={can("drivers.manage") ? "Search loads, drivers, trucks, documents…" : "Search your loads and documents…"}
          className="h-11 pr-9 pl-9 text-base"
        />
        {isFetching && debounced && (
          <Loader2Icon className="absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden />
        )}
      </div>

      {!debounced ? (
        <p className="text-sm text-muted-foreground">{searchHint(can("drivers.manage"))}</p>
      ) : error ? (
        <p className="text-sm text-destructive">Search failed. Try again.</p>
      ) : isPending && !results ? (
        <div className="flex flex-col gap-3">
          {[0, 1, 2, 3].map((key) => (
            <Skeleton key={key} className="h-14 w-full" />
          ))}
        </div>
      ) : groups.length === 0 ? (
        <div className="rounded-lg border border-dashed px-6 py-12 text-center">
          <p className="font-medium">No results for &ldquo;{shownQuery}&rdquo;</p>
          <p className="mt-1 text-sm text-muted-foreground">Check the spelling, or try fewer or different words.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Show">
            {[{ kind: "all" as const, label: "All", count: entries.length, hasMore: groups.some((g) => g.hasMore) }, ...groups.map((g) => ({ kind: g.kind, label: g.label, count: g.entries.length, hasMore: g.hasMore }))].map((tab) => (
              <button
                key={tab.kind}
                type="button"
                role="tab"
                aria-selected={showing === tab.kind}
                onClick={() => setKind(tab.kind)}
                className={cn(
                  "rounded-full border px-3 py-1 text-sm transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50",
                  showing === tab.kind && "border-primary bg-primary text-primary-foreground hover:bg-primary/90",
                )}
              >
                {tab.label} <span className="opacity-70">{tab.count}{tab.hasMore && "+"}</span>
              </button>
            ))}
            {results && !results.semantic && (
              <span className="ml-auto text-xs text-muted-foreground">Matching exact words only</span>
            )}
          </div>

          {shown.map(({ key, label, icon: Icon, entries: groupEntries, hasMore }) => (
            <section key={key} aria-labelledby={`results-${key}`} className="overflow-hidden rounded-lg border">
              <h2 id={`results-${key}`} className="flex items-center gap-2 border-b bg-muted/40 px-4 py-2 text-sm font-medium">
                <Icon className="size-4 text-muted-foreground" />
                {label}
              </h2>
              <ul className="divide-y">
                {groupEntries.map((entry) => {
                  const href = hrefFor(entry);
                  const content = <EntryContent entry={entry} query={shownQuery} full />;
                  return (
                    <li key={entryKey(entry)}>
                      {href ? (
                        <Link href={href} className={ROW}>
                          {content}
                        </Link>
                      ) : (
                        <button type="button" className={ROW} onClick={() => setDocumentId(entry.hit.id)}>
                          {content}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {hasMore && (
                <p className="border-t px-4 py-2 text-xs text-muted-foreground">
                  Showing the best {PAGE_LIMIT}. Add words to narrow the search.
                </p>
              )}
            </section>
          ))}
        </div>
      )}

      <DocumentDialog
        documentId={documentId}
        onOpenChange={(open) => !open && setDocumentId(null)}
        canLink={can("documents.manage")}
      />
    </>
  );
}

export default function SearchPage() {
  // SearchScreen reads ?q= with useSearchParams, which needs a Suspense boundary.
  return (
    <Suspense>
      <SearchScreen />
    </Suspense>
  );
}
