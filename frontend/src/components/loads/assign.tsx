"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, ChevronDownIcon, PlusIcon, SearchIcon } from "lucide-react";
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/components/management";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import * as api from "@/lib/api/endpoints";
import type { LoadSummary, LoadUpdate } from "@/lib/api/types";
import { ACTIVE_STATUSES, REQUIRES_ASSIGNMENT } from "@/lib/loads";
import { queries } from "@/lib/queries";
import { cn } from "@/lib/utils";

/** What assigning needs from a load (a full load or a list row). */
export type Assignable = Pick<LoadSummary, "id" | "load_number" | "status" | "driver" | "truck">;

/** Loads that can be reassigned inline; others go through Edit. */
export function isAssignableInline(load: Assignable) {
  return ACTIVE_STATUSES.includes(load.status);
}

/** Active loads by driver and by truck, to show who is free. */
function useActiveLoads(enabled: boolean, excludeLoadId: number) {
  const { data } = useQuery({
    queryKey: ["loads", "active-for-assignment"],
    queryFn: () => api.loads.list({ status: ACTIVE_STATUSES }, { limit: 200, offset: 0 }),
    enabled,
    staleTime: 30_000,
  });
  const byDriver = new Map<number, string[]>();
  const byTruck = new Map<number, string[]>();
  for (const load of data?.items ?? []) {
    if (load.id === excludeLoadId) continue;
    if (load.driver) byDriver.set(load.driver.id, [...(byDriver.get(load.driver.id) ?? []), load.load_number]);
    if (load.truck) byTruck.set(load.truck.id, [...(byTruck.get(load.truck.id) ?? []), load.load_number]);
  }
  return { byDriver, byTruck, ready: data !== undefined };
}

/** Saves an assignment change, with Undo in the confirmation. */
function useSaveAssignment(load: Assignable) {
  const queryClient = useQueryClient();
  return async function save(body: LoadUpdate, message: string) {
    const previous: LoadUpdate = { driver_id: load.driver?.id ?? null, truck_id: load.truck?.id ?? null };
    async function apply(change: LoadUpdate) {
      const updated = await api.loads.update(load.id, change);
      queryClient.setQueryData(queries.load(load.id).queryKey, updated);
      await queryClient.invalidateQueries({ queryKey: ["loads"] });
    }
    try {
      await apply(body);
      toast.success(message, {
        action: {
          label: "Undo",
          onClick: () =>
            apply(previous).then(
              () => toast.success(`Load ${load.load_number} assignment restored.`),
              (error) => toast.error(errorMessage(error)),
            ),
        },
      });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };
}

type Option = {
  id: number;
  label: string;
  detail: string | null;
  /** Load numbers it is already on; empty means free. */
  busyWith: string[];
};

function Availability({ busyWith, ready }: { busyWith: string[]; ready: boolean }) {
  if (!ready) return null;
  if (busyWith.length === 0) {
    return (
      <span className="shrink-0 rounded-full bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-200 dark:ring-emerald-800 ring-inset">
        Free
      </span>
    );
  }
  return (
    <span
      className="shrink-0 rounded-full bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-300 ring-1 ring-amber-200 dark:ring-amber-800 ring-inset"
      title={`Also on ${busyWith.join(", ")}`}
    >
      {busyWith.length} active
    </span>
  );
}

/** A searchable, keyboard-friendly list in a popover. */
function Picker({
  trigger,
  title,
  placeholder,
  options,
  ready,
  selectedId,
  onPick,
  clearLabel,
  onClear,
  open,
  onOpenChange,
}: {
  trigger: ReactNode;
  title: string;
  placeholder: string;
  options: Option[];
  ready: boolean;
  selectedId: number | null;
  onPick: (option: Option) => void;
  clearLabel?: string;
  onClear?: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const needle = query.trim().toLowerCase();
  const shown = options
    .filter((option) => !needle || `${option.label} ${option.detail ?? ""}`.toLowerCase().includes(needle))
    // Free first, then by name: the usual choice is near the top.
    .sort((a, b) => Number(a.busyWith.length > 0) - Number(b.busyWith.length > 0) || a.label.localeCompare(b.label));
  const activeIndex = Math.min(active, Math.max(shown.length - 1, 0));

  function changeOpen(next: boolean) {
    if (next) {
      setQuery("");
      setActive(0);
    }
    onOpenChange(next);
  }

  function pick(option: Option) {
    onOpenChange(false);
    if (option.id !== selectedId) onPick(option);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((activeIndex + 1) % Math.max(shown.length, 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((activeIndex - 1 + shown.length) % Math.max(shown.length, 1));
    } else if (event.key === "Enter" && shown[activeIndex]) {
      event.preventDefault();
      pick(shown[activeIndex]);
    }
  }

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent className="w-80" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center gap-2 border-b px-3">
          <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            aria-label={title}
            role="combobox"
            aria-expanded
            aria-controls={listId}
            aria-activedescendant={shown[activeIndex] ? `${listId}-${shown[activeIndex].id}` : undefined}
            className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <ul id={listId} role="listbox" aria-label={title} className="max-h-72 overflow-y-auto p-1">
          {shown.length === 0 && <li className="px-2 py-6 text-center text-sm text-muted-foreground">No matches.</li>}
          {shown.map((option, index) => (
            <li
              key={option.id}
              id={`${listId}-${option.id}`}
              role="option"
              aria-selected={option.id === selectedId}
              onMouseMove={() => setActive(index)}
              onClick={() => pick(option)}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm",
                index === activeIndex && "bg-accent text-accent-foreground",
              )}
            >
              <CheckIcon className={cn("size-4 shrink-0", option.id === selectedId ? "opacity-100" : "opacity-0")} />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">{option.label}</span>
                {option.detail && <span className="truncate text-xs text-muted-foreground">{option.detail}</span>}
              </div>
              <Availability busyWith={option.busyWith} ready={ready} />
            </li>
          ))}
        </ul>
        {onClear && (
          <div className="border-t p-1">
            <button
              type="button"
              onClick={() => {
                onOpenChange(false);
                onClear();
              }}
              className="w-full rounded-md px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            >
              {clearLabel}
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/**
 * Pick the load's driver. Their current truck comes along, so one pick usually
 * completes the assignment. `trigger` is the element that opens the picker.
 */
export function DriverPicker({ load, trigger }: { load: Assignable; trigger: ReactNode }) {
  const [open, setOpen] = useState(false);
  const drivers = useQuery({ ...queries.drivers("active"), enabled: open });
  const busy = useActiveLoads(open, load.id);
  const save = useSaveAssignment(load);
  const options: Option[] = (drivers.data ?? []).map((driver) => ({
    id: driver.id,
    label: driver.full_name,
    detail: driver.current_truck ? `Unit ${driver.current_truck.unit_number}` : "No truck",
    busyWith: busy.byDriver.get(driver.id) ?? [],
  }));

  function pick(option: Option) {
    const driver = drivers.data!.find((candidate) => candidate.id === option.id)!;
    const truck = driver.current_truck ?? load.truck;
    save(
      { driver_id: driver.id, truck_id: truck?.id ?? null },
      truck
        ? `Load ${load.load_number} assigned to ${driver.full_name} · Unit ${truck.unit_number}.`
        : `Load ${load.load_number} assigned to ${driver.full_name}. Choose a truck next.`,
    );
  }

  return (
    <Picker
      trigger={trigger}
      title="Choose a driver"
      placeholder="Search drivers…"
      options={options}
      ready={busy.ready}
      selectedId={load.driver?.id ?? null}
      onPick={pick}
      open={open}
      onOpenChange={setOpen}
      clearLabel="Unassign driver"
      onClear={
        load.driver && !REQUIRES_ASSIGNMENT.has(load.status)
          ? () => save({ driver_id: null }, `Driver removed from load ${load.load_number}.`)
          : undefined
      }
    />
  );
}

/** Pick the load's truck (e.g. when the driver has none, or is in another truck). */
export function TruckPicker({ load, trigger }: { load: Assignable; trigger: ReactNode }) {
  const [open, setOpen] = useState(false);
  const trucks = useQuery({ ...queries.trucks("active"), enabled: open });
  const drivers = useQuery({ ...queries.drivers("active"), enabled: open });
  const busy = useActiveLoads(open, load.id);
  const save = useSaveAssignment(load);
  const options: Option[] = (trucks.data ?? []).map((truck) => {
    const usual = (drivers.data ?? []).filter((driver) => driver.current_truck?.id === truck.id);
    return {
      id: truck.id,
      label: `Unit ${truck.unit_number}`,
      detail: usual.length ? usual.map((driver) => driver.full_name).join(", ") : null,
      busyWith: busy.byTruck.get(truck.id) ?? [],
    };
  });

  return (
    <Picker
      trigger={trigger}
      title="Choose a truck"
      placeholder="Search trucks or drivers…"
      options={options}
      ready={busy.ready}
      selectedId={load.truck?.id ?? null}
      onPick={(option) => save({ truck_id: option.id }, `Load ${load.load_number} assigned to ${option.label}.`)}
      open={open}
      onOpenChange={setOpen}
      clearLabel="Unassign truck"
      onClear={
        load.truck && !REQUIRES_ASSIGNMENT.has(load.status)
          ? () => save({ truck_id: null }, `Truck removed from load ${load.load_number}.`)
          : undefined
      }
    />
  );
}

/**
 * The value shown in a cell or card that opens a picker: the current driver or truck,
 * or a dashed "Assign" prompt when there is none.
 */
export function PickTrigger({
  value,
  placeholder,
  className,
  ...props
}: Omit<React.ComponentProps<"button">, "value"> & { value: string | null | undefined; placeholder: string }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        // max-w adds back the negative margin (-mx-1.5), or the button is squeezed by it.
        "group -mx-1.5 inline-flex max-w-[calc(100%+0.75rem)] items-center gap-1 rounded-md px-1.5 py-0.5 text-left text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 data-[state=open]:bg-muted",
        value
          ? "hover:bg-muted"
          : "border border-dashed border-muted-foreground/40 text-muted-foreground hover:border-primary hover:bg-primary/5 hover:text-primary",
        className,
      )}
    >
      {!value && <PlusIcon className="size-3.5 shrink-0" />}
      <span className="truncate">{value || placeholder}</span>
      {value && (
        <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 group-data-[state=open]:opacity-100" />
      )}
    </button>
  );
}
