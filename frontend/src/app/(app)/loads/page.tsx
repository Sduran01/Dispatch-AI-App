"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { PageHeader } from "@/components/app-shell";
import { DriverPicker, isAssignableInline, PickTrigger, TruckPicker } from "@/components/loads/assign";
import { StatusBadge } from "@/components/loads/status-badge";
import { TableState } from "@/components/management";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { LoadSummary, StopBrief } from "@/lib/api/types";
import { useCan } from "@/lib/auth";
import { formatRate, LOAD_TABS, type LoadTab } from "@/lib/loads";
import { queries } from "@/lib/queries";
import { formatInZone } from "@/lib/timezones";

const ALL_DRIVERS = "all";

function Place({ stop }: { stop: StopBrief | null | undefined }) {
  if (!stop) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="flex flex-col">
      <span>
        {stop.city}, {stop.state}
      </span>
      {stop.window_start && (
        <span className="text-xs text-muted-foreground">{formatInZone(stop.window_start, stop.timezone)}</span>
      )}
    </div>
  );
}

function DriverCell({ load, canAssign }: { load: LoadSummary; canAssign: boolean }) {
  if (!(canAssign && isAssignableInline(load))) return <>{load.driver?.full_name ?? "—"}</>;
  return (
    <DriverPicker
      load={load}
      trigger={
        <PickTrigger value={load.driver?.full_name} placeholder="Assign" aria-label={`Driver for load ${load.load_number}`} />
      }
    />
  );
}

function TruckCell({ load, canAssign }: { load: LoadSummary; canAssign: boolean }) {
  const unit = load.truck && `Unit ${load.truck.unit_number}`;
  if (!(canAssign && isAssignableInline(load))) return <>{unit ?? "—"}</>;
  return (
    <TruckPicker
      load={load}
      trigger={<PickTrigger value={unit} placeholder="Assign" aria-label={`Truck for load ${load.load_number}`} />}
    />
  );
}

/** One load as a card, for screens too narrow for the table (below lg). */
function LoadCard({ load, seesAll, canAssign }: { load: LoadSummary; seesAll: boolean; canAssign: boolean }) {
  return (
    <li className="relative flex flex-col gap-3 p-4 transition-colors has-[a:hover]:bg-muted/40" data-testid="load-card">
      <div className="flex items-start justify-between gap-3">
        {/* The link covers the card; the pickers sit above it (relative z-10). */}
        <Link href={`/loads/${load.id}`} className="font-medium after:absolute after:inset-0">
          {load.load_number}
        </Link>
        <StatusBadge status={load.status} />
      </div>
      <div className="grid grid-cols-2 gap-3 text-sm">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Pickup</p>
          <Place stop={load.first_pickup} />
        </div>
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Delivery</p>
          <Place stop={load.last_delivery} />
        </div>
        {seesAll && (
          <div className="relative z-10 min-w-0">
            <p className="text-xs text-muted-foreground">Driver</p>
            <DriverCell load={load} canAssign={canAssign} />
          </div>
        )}
        <div className="relative z-10 min-w-0">
          <p className="text-xs text-muted-foreground">Truck</p>
          <TruckCell load={load} canAssign={canAssign} />
        </div>
      </div>
      {(load.broker_name || seesAll) && (
        <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
          <span className="truncate">{load.broker_name ?? "No broker"}</span>
          {seesAll && <span className="shrink-0 font-medium text-foreground tabular-nums">{formatRate(load.rate)}</span>}
        </div>
      )}
    </li>
  );
}

function DriverFilter({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { data = [] } = useQuery(queries.drivers("all"));
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-full sm:w-52" aria-label="Filter by driver">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL_DRIVERS}>All drivers</SelectItem>
        {data.map((driver) => (
          <SelectItem key={driver.id} value={String(driver.id)}>
            {driver.full_name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export default function LoadsPage() {
  const can = useCan();
  const seesAll = can("loads.view_all");
  const canAssign = can("loads.assign");
  const [tab, setTab] = useState<LoadTab>("active");
  const [driver, setDriver] = useState(ALL_DRIVERS);
  const filters = {
    status: LOAD_TABS[tab].statuses,
    driver_id: driver === ALL_DRIVERS ? undefined : Number(driver),
  };
  const { data, isPending, error, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery(
    queries.loadPages(filters),
  );
  const items = data?.pages.flatMap((page) => page.items) ?? [];
  const total = data?.pages[0]?.total ?? 0;

  return (
    <>
      <PageHeader
        title={seesAll ? "Loads" : "My loads"}
        description={seesAll ? undefined : "Loads your dispatcher assigned to you."}
        actions={
          can("loads.create") && (
            <Button asChild>
              <Link href="/loads/new">
                <PlusIcon /> New load
              </Link>
            </Button>
          )
        }
      />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <Tabs value={tab} onValueChange={(value) => setTab(value as LoadTab)}>
          <TabsList aria-label="Filter by status">
            {Object.entries(LOAD_TABS).map(([key, value]) => (
              <TabsTrigger key={key} value={key}>
                {value.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {can("drivers.manage") && <DriverFilter value={driver} onChange={setDriver} />}
      </div>
      <TableState
        isPending={isPending}
        error={error}
        empty={items.length === 0}
        emptyText={seesAll ? "No loads here yet." : "No loads assigned to you here."}
      >
        <ul className="divide-y lg:hidden" aria-label={seesAll ? "Loads" : "My loads"}>
          {items.map((load) => (
            <LoadCard key={load.id} load={load} seesAll={seesAll} canAssign={canAssign} />
          ))}
        </ul>
        <Table containerClassName="hidden lg:block">
          <TableHeader>
            <TableRow>
              <TableHead>Load #</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Pickup</TableHead>
              <TableHead>Delivery</TableHead>
              {seesAll && <TableHead>Driver</TableHead>}
              <TableHead>Truck</TableHead>
              <TableHead>Broker</TableHead>
              {seesAll && <TableHead className="text-right">Rate</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((load) => (
              <TableRow key={load.id}>
                <TableCell className="font-medium">
                  <Link href={`/loads/${load.id}`} className="underline-offset-4 hover:underline">
                    {load.load_number}
                  </Link>
                </TableCell>
                <TableCell>
                  <StatusBadge status={load.status} />
                </TableCell>
                <TableCell>
                  <Place stop={load.first_pickup} />
                </TableCell>
                <TableCell>
                  <Place stop={load.last_delivery} />
                </TableCell>
                {seesAll && (
                  <TableCell>
                    <DriverCell load={load} canAssign={canAssign} />
                  </TableCell>
                )}
                <TableCell>
                  <TruckCell load={load} canAssign={canAssign} />
                </TableCell>
                <TableCell>{load.broker_name ?? "—"}</TableCell>
                {seesAll && <TableCell className="text-right tabular-nums">{formatRate(load.rate)}</TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableState>
      {items.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
          <span>
            Showing {items.length} of {total}
          </span>
          {hasNextPage && (
            <Button variant="outline" onClick={() => fetchNextPage()} disabled={isFetchingNextPage}>
              {isFetchingNextPage ? "Loading…" : "Load more"}
            </Button>
          )}
        </div>
      )}
    </>
  );
}
