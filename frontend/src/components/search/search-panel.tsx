"use client";

// The search box in the header (FR-5). Opens a panel with the top results from every
// group as you type; Ctrl+K / ⌘K opens it from anywhere. "See all results" goes to
// the /search page.

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CornerDownLeftIcon, Loader2Icon, SearchIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useSyncExternalStore, type KeyboardEvent } from "react";

import { DocumentDialog } from "@/components/documents/document-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useCan } from "@/lib/auth";
import { queries } from "@/lib/queries";
import { cn } from "@/lib/utils";

import { EntryContent, GROUPS, entriesOf, entryKey, hrefFor, useDebounced, type Entry } from "./results";

const PANEL_LIMIT = 5;

function useIsMac() {
  return useSyncExternalStore(
    () => () => {},
    () => /Mac|iPhone|iPad/.test(navigator.platform),
    () => false,
  );
}

export function searchHint(canSeeFleet: boolean) {
  return canSeeFleet
    ? "Try a load number, a city, a broker, a driver, a unit number, or words from a document."
    : "Try a load number, a city, or words from a document.";
}

export function HeaderSearch() {
  const [open, setOpen] = useState(false);
  const [documentId, setDocumentId] = useState<number | null>(null);
  const can = useCan();
  const isMac = useIsMac();

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((current) => !current);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-keyshortcuts="Control+K Meta+K"
        className="hidden h-8 shrink-0 items-center gap-2 rounded-md border bg-muted/40 pr-1.5 pl-2.5 text-sm text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 lg:flex"
      >
        <SearchIcon className="size-4" />
        <span className="mr-3">Search</span>
        <kbd className="rounded border bg-background px-1.5 font-sans text-[11px] font-medium">
          {isMac ? "⌘K" : "Ctrl K"}
        </kbd>
      </button>
      <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Search" onClick={() => setOpen(true)}>
        <SearchIcon />
      </Button>
      <SearchPanel
        open={open}
        onOpenChange={setOpen}
        onOpenDocument={(id) => {
          setOpen(false);
          setDocumentId(id);
        }}
      />
      <DocumentDialog
        documentId={documentId}
        onOpenChange={(next) => !next && setDocumentId(null)}
        canLink={can("documents.manage")}
      />
    </>
  );
}

function SearchPanel({
  open,
  onOpenChange,
  onOpenDocument,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenDocument: (id: number) => void;
}) {
  const router = useRouter();
  const can = useCan();
  const listId = useId();
  const [query, setQuery] = useState("");
  // The result chosen with the arrow keys; -1 is none (Enter then shows all results).
  const [active, setActive] = useState(-1);
  const debounced = useDebounced(query.trim());
  const { data, isFetching, isPending, error } = useQuery({
    ...queries.search(debounced, PANEL_LIMIT),
    placeholderData: keepPreviousData,
  });
  const results = debounced ? data : undefined;
  const entries = entriesOf(results);
  const typing = query.trim() !== debounced;
  // The results on screen can be chosen, even while newer ones are on their way.
  const count = entries.length;
  const activeIndex = active < count ? active : -1;
  const optionId = (index: number) => `${listId}-${index}`;
  const hasMore = GROUPS.some(({ key }) => results?.[key].has_more);

  useEffect(() => {
    if (activeIndex >= 0) document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: "nearest" });
    // optionId only depends on listId.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, count]);

  function openEntry(entry: Entry) {
    const href = hrefFor(entry);
    if (href === null) {
      onOpenDocument(entry.hit.id);
      return;
    }
    onOpenChange(false);
    router.push(href);
  }

  function seeAll() {
    onOpenChange(false);
    router.push(`/search?q=${encodeURIComponent(query.trim())}`);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (count === 0) return;
      // Moving past either end returns to the search box (no result chosen).
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = activeIndex + step;
      setActive(next < -1 ? count - 1 : next >= count ? -1 : next);
    } else if (event.key === "Enter" && query.trim()) {
      event.preventDefault();
      // Like a web search: Enter shows all results, unless a result was chosen.
      if (activeIndex >= 0) openEntry(entries[activeIndex]);
      else seeAll();
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="top-[10vh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-2xl"
        onOpenAutoFocus={(event) => {
          // Focus the box with what was last searched selected, ready to replace.
          event.preventDefault();
          const input = (event.currentTarget as HTMLElement | null)?.querySelector("input");
          input?.focus();
          input?.select();
        }}
      >
        <DialogTitle className="sr-only">Search</DialogTitle>
        <DialogDescription className="sr-only">
          Search loads, drivers, trucks, and documents. Press Enter to see all results, or use the arrow keys to
          choose a result and Enter to open it.
        </DialogDescription>
        <div className="flex items-center gap-2 border-b px-3">
          <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
          <input
            role="combobox"
            aria-label="Search"
            aria-expanded={count > 0}
            aria-controls={listId}
            aria-activedescendant={activeIndex >= 0 ? optionId(activeIndex) : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            spellCheck={false}
            maxLength={200}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(-1);
            }}
            onKeyDown={onKeyDown}
            placeholder={can("drivers.manage") ? "Search loads, drivers, trucks, documents…" : "Search your loads and documents…"}
            className="h-12 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
          />
          {(isFetching || typing) && debounced && (
            <Loader2Icon className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden />
          )}
          <kbd className="hidden rounded border px-1.5 text-[11px] text-muted-foreground sm:inline">Esc</kbd>
        </div>

        <div id={listId} role="listbox" aria-label="Results" className="max-h-[min(60vh,32rem)] overflow-y-auto p-2">
          {!debounced ? (
            <p className="px-2 py-6 text-center text-sm text-muted-foreground">{searchHint(can("drivers.manage"))}</p>
          ) : error ? (
            <p className="px-2 py-6 text-center text-sm text-destructive">Search failed. Try again.</p>
          ) : isPending && !results ? (
            <div className="flex flex-col gap-2 p-1" aria-label="Loading results">
              {[0, 1, 2].map((key) => (
                <Skeleton key={key} className="h-10 w-full" />
              ))}
            </div>
          ) : (
            <>
              {entries.length === 0 && (
                <p className="px-2 py-6 text-center text-sm text-muted-foreground">
                  No results for &ldquo;{results?.query ?? debounced}&rdquo;.
                </p>
              )}
              {GROUPS.map(({ kind, key, label, icon: Icon }) => {
                const groupEntries = entries.filter((entry) => entry.kind === kind);
                if (groupEntries.length === 0) return null;
                return (
                  <div key={key} role="group" aria-label={label} className="mb-1">
                    <p className="flex items-center gap-1.5 px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">
                      <Icon className="size-3.5" />
                      {label}
                      {results?.[key].has_more && <span className="font-normal">· more in all results</span>}
                    </p>
                    {groupEntries.map((entry) => {
                      const position = entries.indexOf(entry);
                      return (
                        <div
                          key={entryKey(entry)}
                          id={optionId(position)}
                          role="option"
                          aria-selected={position === activeIndex}
                          onClick={() => openEntry(entry)}
                          className={cn(
                            "flex cursor-pointer items-center rounded-md px-2 py-2 hover:bg-muted/60",
                            position === activeIndex && "bg-muted hover:bg-muted",
                          )}
                        >
                          <EntryContent entry={entry} query={results?.query ?? debounced} />
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </>
          )}
        </div>
        {query.trim() && (
          <div className="border-t bg-muted/40 p-2">
            <button
              type="button"
              onClick={seeAll}
              className={cn(
                "flex w-full items-center gap-2 rounded-md px-3 py-2.5 text-left text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                activeIndex === -1
                  ? "bg-primary text-primary-foreground hover:bg-primary/90"
                  : "bg-background ring-1 ring-border hover:bg-muted",
              )}
            >
              <SearchIcon className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">
                See all results for &ldquo;{query.trim()}&rdquo;
                {hasMore && !typing && <span className="font-normal opacity-80"> · more than shown here</span>}
              </span>
              <kbd
                className={cn(
                  "hidden items-center gap-1 rounded border px-1.5 font-sans text-[11px] sm:inline-flex",
                  activeIndex === -1 ? "border-primary-foreground/30" : "text-muted-foreground",
                )}
              >
                Enter <CornerDownLeftIcon className="size-3" />
              </kbd>
            </button>
            <p className="mt-1.5 hidden px-1 text-xs text-muted-foreground sm:block">
              <kbd className="font-sans">↑</kbd> <kbd className="font-sans">↓</kbd> to choose a result, then Enter to open it
              {results && !results.semantic && <span className="float-right">Matching exact words only</span>}
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
