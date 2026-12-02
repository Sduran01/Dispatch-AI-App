"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDownIcon, LockIcon, PencilIcon, TruckIcon, UserPlusIcon } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import {
  DocumentsPanel,
  DRIVER_LOAD_DOC_TYPES,
  LOAD_DOC_TYPES,
} from "@/components/documents/documents-panel";
import { FullPageMessage, FullPageSpinner } from "@/components/full-page";
import { DriverPicker, isAssignableInline, PickTrigger, TruckPicker } from "@/components/loads/assign";
import { StatusBadge } from "@/components/loads/status-badge";
import { ConfirmDialog, errorMessage } from "@/components/management";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { isApiError } from "@/lib/api/client";
import * as api from "@/lib/api/endpoints";
import type { Load, LoadStatus, Stop } from "@/lib/api/types";
import { useCan } from "@/lib/auth";
import { EQUIPMENT_LABELS } from "@/lib/labels";
import {
  CANCELLABLE,
  formatRate,
  NOT_DELETABLE,
  nextStatus,
  previousStatus,
  REQUIRES_ASSIGNMENT,
  STATUS_LABELS,
} from "@/lib/loads";
import { queries } from "@/lib/queries";
import { formatInZone, formatTimeInZone, sameDayInZone } from "@/lib/timezones";

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children || "—"}</dd>
    </div>
  );
}

function NoteText({ text, empty }: { text: string | null | undefined; empty: string }) {
  return text ? (
    <p className="text-sm whitespace-pre-wrap">{text}</p>
  ) : (
    <p className="text-sm text-muted-foreground">{empty}</p>
  );
}

/**
 * Notes by audience: driver instructions (dispatchers write, the driver reads),
 * internal notes (dispatchers only; the API leaves them out for drivers), and
 * driver notes (the assigned driver writes, dispatchers read).
 */
function NotesCard({ load }: { load: Load }) {
  const queryClient = useQueryClient();
  const { data: ownDriver } = useQuery({ ...queries.ownDriver(), retry: false, enabled: load.driver !== null });
  const isAssignedDriver = ownDriver !== undefined && ownDriver.id === load.driver?.id;
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const text = draft ?? load.driver_notes ?? "";

  async function saveDriverNotes() {
    setSaving(true);
    try {
      const updated = await api.loads.setDriverNotes(load.id, text.trim() || null);
      queryClient.setQueryData(queries.load(load.id).queryKey, updated);
      await queryClient.invalidateQueries({ queryKey: ["loads"] });
      setDraft(null);
      toast.success("Your notes are saved.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Notes</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <section className="flex flex-col gap-1">
          <h3 className="text-xs text-muted-foreground">Driver instructions</h3>
          <NoteText text={load.driver_instructions} empty="No instructions." />
        </section>
        {"notes" in load && (
          <section className="flex flex-col gap-1">
            <h3 className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <LockIcon className="size-3" /> Internal notes · dispatchers only
            </h3>
            <NoteText text={load.notes} empty="No internal notes." />
          </section>
        )}
        <section className="flex flex-col gap-1.5">
          <h3 className="text-xs text-muted-foreground">{isAssignedDriver ? "Your notes" : "Notes from the driver"}</h3>
          {isAssignedDriver ? (
            <>
              <Textarea
                aria-label="Your notes"
                rows={3}
                maxLength={5000}
                value={text}
                placeholder="e.g. Dock 4, ask for Sam. Gate code 1234."
                onChange={(event) => setDraft(event.target.value)}
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">Your dispatcher can read these.</span>
                <Button size="sm" onClick={saveDriverNotes} disabled={saving || draft === null}>
                  {saving ? "Saving…" : "Save notes"}
                </Button>
              </div>
            </>
          ) : (
            <NoteText text={load.driver_notes} empty="No notes from the driver yet." />
          )}
        </section>
      </CardContent>
    </Card>
  );
}

function windowText(stop: Stop): string | null {
  if (!stop.window_start) return null;
  const start = formatInZone(stop.window_start, stop.timezone);
  if (!stop.window_end) return start;
  const end = sameDayInZone(stop.window_start, stop.window_end, stop.timezone)
    ? formatTimeInZone(stop.window_end, stop.timezone)
    : formatInZone(stop.window_end, stop.timezone);
  return `${start} – ${end}`;
}

function StopsCard({ stops }: { stops: Stop[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Stops</CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="flex flex-col gap-4">
          {stops.map((stop) => (
            <li key={stop.id} className="flex gap-3" data-testid="stop">
              <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium">
                {stop.stop_order}
              </span>
              <div className="flex flex-col gap-0.5 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={stop.stop_type === "pickup" ? "secondary" : "outline"}>
                    {stop.stop_type === "pickup" ? "Pickup" : "Delivery"}
                  </Badge>
                  {stop.facility_name && <span className="font-medium">{stop.facility_name}</span>}
                </div>
                <span>
                  {stop.address}, {stop.city}, {stop.state} {stop.zip ?? ""}
                </span>
                {windowText(stop) && <span className="font-medium">{windowText(stop)}</span>}
                {stop.reference && <span className="text-muted-foreground">Ref: {stop.reference}</span>}
              </div>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

type Confirm = { kind: "status"; status: LoadStatus; title: string; text: string } | { kind: "delete" };

function StatusActions({ load, onConfirm }: { load: Load; onConfirm: (confirm: Confirm) => void }) {
  const can = useCan();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const next = nextStatus(load.status);
  const back = previousStatus(load.status);
  const canUpdate = can("loads.update");
  const canDelete = can("loads.delete") && !NOT_DELETABLE.has(load.status);
  const blocked = next !== null && REQUIRES_ASSIGNMENT.has(next) && can("loads.assign");
  const needsDriver = blocked && !load.driver;
  const needsTruck = blocked && !load.truck;

  async function move(status: LoadStatus) {
    setPending(true);
    try {
      const updated = await api.loads.setStatus(load.id, status);
      queryClient.setQueryData(queries.load(load.id).queryKey, updated);
      await queryClient.invalidateQueries({ queryKey: ["loads", "list"] });
      toast.success(`Load ${load.load_number} is now ${STATUS_LABELS[status].toLowerCase()}.`);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  if (!canUpdate && !canDelete) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {canUpdate && load.status === "cancelled" && (
        <Button onClick={() => move("booked")} disabled={pending}>
          Restore load
        </Button>
      )}
      {/* Dispatching needs a driver and a truck: offer those first, in place. */}
      {canUpdate && next && needsDriver && (
        <DriverPicker
          load={load}
          trigger={
            <Button>
              <UserPlusIcon /> Assign driver
            </Button>
          }
        />
      )}
      {canUpdate && next && !needsDriver && needsTruck && (
        <TruckPicker
          load={load}
          trigger={
            <Button>
              <TruckIcon /> Assign truck
            </Button>
          }
        />
      )}
      {canUpdate && next && !needsDriver && !needsTruck && (
        <Button onClick={() => move(next)} disabled={pending}>
          Mark {STATUS_LABELS[next].toLowerCase()}
        </Button>
      )}
      {canUpdate && (
        <Button variant="outline" asChild>
          <Link href={`/loads/${load.id}/edit`}>
            <PencilIcon /> Edit
          </Link>
        </Button>
      )}
      {(back || CANCELLABLE.has(load.status) || canDelete) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline">
              More <ChevronDownIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {canUpdate && back && (
              <DropdownMenuItem
                onSelect={() =>
                  onConfirm({
                    kind: "status",
                    status: back,
                    title: `Move back to ${STATUS_LABELS[back].toLowerCase()}?`,
                    text: "Use this to correct a status that was set by mistake.",
                  })
                }
              >
                Move back to {STATUS_LABELS[back].toLowerCase()}
              </DropdownMenuItem>
            )}
            {canUpdate && CANCELLABLE.has(load.status) && (
              <DropdownMenuItem
                variant="destructive"
                onSelect={() =>
                  onConfirm({
                    kind: "status",
                    status: "cancelled",
                    title: `Cancel load ${load.load_number}?`,
                    text: "The load is kept for history. You can restore it to booked later.",
                  })
                }
              >
                Cancel load
              </DropdownMenuItem>
            )}
            {canDelete && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => onConfirm({ kind: "delete" })}>
                  Delete load
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

export default function LoadDetailPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const router = useRouter();
  const queryClient = useQueryClient();
  const can = useCan();
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const { data: load, isPending, error } = useQuery({ ...queries.load(id), retry: false });

  if (isPending) return <FullPageSpinner />;
  if (isApiError(error, "not_found") || Number.isNaN(id)) {
    return (
      <FullPageMessage title="Load not found">
        <Link href="/loads" className="underline underline-offset-4">
          Back to loads
        </Link>
      </FullPageMessage>
    );
  }
  if (error) return <p className="text-sm text-destructive">{errorMessage(error)}</p>;

  async function runConfirm(action: Confirm) {
    if (action.kind === "delete") {
      await api.loads.remove(load!.id);
      queryClient.removeQueries({ queryKey: queries.load(load!.id).queryKey });
      await queryClient.invalidateQueries({ queryKey: ["loads", "list"] });
      toast.success(`Load ${load!.load_number} deleted.`);
      router.replace("/loads");
    } else {
      const updated = await api.loads.setStatus(load!.id, action.status);
      queryClient.setQueryData(queries.load(load!.id).queryKey, updated);
      await queryClient.invalidateQueries({ queryKey: ["loads", "list"] });
      toast.success(`Load ${load!.load_number} is now ${STATUS_LABELS[action.status].toLowerCase()}.`);
    }
  }

  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <Link href="/loads" className="text-sm text-muted-foreground hover:underline">
            ← {can("loads.view_all") ? "Loads" : "My loads"}
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">Load {load.load_number}</h1>
            <StatusBadge status={load.status} />
          </div>
          {load.broker && <p className="text-sm text-muted-foreground">{load.broker.name}</p>}
        </div>
        <StatusActions load={load} onConfirm={setConfirm} />
      </div>

      {/* Below lg the two columns dissolve (contents) into one, ordered by importance on a phone. */}
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="flex flex-col gap-6 max-lg:contents">
          <div className="max-lg:order-2">
            <StopsCard stops={load.stops} />
          </div>
          <div className="max-lg:order-3">
            <NotesCard load={load} />
          </div>
          <Card className="max-lg:order-4">
            <CardHeader>
              <CardTitle>Documents</CardTitle>
            </CardHeader>
            <CardContent>
              <DocumentsPanel
                filters={{ load_id: load.id }}
                target={{ load_id: load.id }}
                targetLabel={`load ${load.load_number}`}
                docTypes={can("documents.manage") ? LOAD_DOC_TYPES : DRIVER_LOAD_DOC_TYPES}
                emptyText="No documents yet. Upload the rate confirmation, BOL, or POD."
                shareWith={load.driver ? { driverId: load.driver.id, name: load.driver.full_name } : undefined}
              />
            </CardContent>
          </Card>
        </div>
        <div className="flex flex-col gap-6 max-lg:contents">
          <Card className="max-lg:order-1">
            <CardHeader>
              <CardTitle>Assignment</CardTitle>
            </CardHeader>
            <CardContent>
              {can("loads.assign") && isAssignableInline(load) ? (
                <dl className="grid grid-cols-2 gap-4">
                  <div className="flex min-w-0 flex-col items-start gap-0.5">
                    <dt className="text-xs text-muted-foreground">Driver</dt>
                    <dd className="max-w-full">
                      <DriverPicker
                        load={load}
                        trigger={<PickTrigger value={load.driver?.full_name} placeholder="Assign driver" aria-label="Driver" />}
                      />
                    </dd>
                  </div>
                  <div className="flex min-w-0 flex-col items-start gap-0.5">
                    <dt className="text-xs text-muted-foreground">Truck</dt>
                    <dd className="max-w-full">
                      <TruckPicker
                        load={load}
                        trigger={
                          <PickTrigger
                            value={load.truck && `Unit ${load.truck.unit_number}`}
                            placeholder="Assign truck"
                            aria-label="Truck"
                          />
                        }
                      />
                    </dd>
                  </div>
                </dl>
              ) : (
                <dl className="grid grid-cols-2 gap-4">
                  <Detail label="Driver">{load.driver?.full_name}</Detail>
                  <Detail label="Truck">{load.truck && `Unit ${load.truck.unit_number}`}</Detail>
                </dl>
              )}
            </CardContent>
          </Card>
          <Card className="max-lg:order-5">
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-4">
                {"rate" in load && <Detail label="Rate">{formatRate(load.rate)}</Detail>}
                <Detail label="Equipment">{load.equipment_type && EQUIPMENT_LABELS[load.equipment_type]}</Detail>
                <Detail label="Commodity">{load.commodity}</Detail>
                <Detail label="Weight">{load.weight_lbs && `${load.weight_lbs.toLocaleString()} lbs`}</Detail>
              </dl>
            </CardContent>
          </Card>
          <Card className="max-lg:order-6">
            <CardHeader>
              <CardTitle>Broker</CardTitle>
            </CardHeader>
            <CardContent>
              {!load.broker && (
                <p className="mb-3 text-sm text-muted-foreground">
                  No broker yet.{" "}
                  {can("loads.update") && (
                    <Link href={`/loads/${load.id}/edit`} className="underline underline-offset-4">
                      Add one
                    </Link>
                  )}
                </p>
              )}
              <dl className="grid grid-cols-2 gap-4">
                <Detail label="Name">{load.broker?.name}</Detail>
                <Detail label="MC / DOT">
                  {load.broker &&
                    [load.broker.mc_number && `MC ${load.broker.mc_number}`, load.broker.dot_number && `DOT ${load.broker.dot_number}`]
                      .filter(Boolean)
                      .join(" · ")}
                </Detail>
                <Detail label="Contact">{load.broker_contact_name}</Detail>
                <Detail label="Phone">{load.broker_contact_phone}</Detail>
                <div className="col-span-2">
                  <Detail label="Email">{load.broker_contact_email}</Detail>
                </div>
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>

      {confirm && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setConfirm(null)}
          title={confirm.kind === "delete" ? `Delete load ${load.load_number}?` : confirm.title}
          confirmLabel={confirm.kind === "delete" ? "Delete" : confirm.status === "cancelled" ? "Cancel load" : "Move back"}
          destructive={confirm.kind === "delete" || confirm.status === "cancelled"}
          onConfirm={() => runConfirm(confirm)}
        >
          <p>
            {confirm.kind === "delete"
              ? "Only for loads entered by mistake: the load and its stops are permanently removed. To keep history, cancel it instead."
              : confirm.text}
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}
