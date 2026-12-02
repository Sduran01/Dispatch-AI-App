"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontalIcon, PlusIcon } from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/app-shell";
import { DocumentsDialog, TRUCK_DOC_TYPES } from "@/components/documents/documents-panel";
import { ActiveBadge, ConfirmDialog, StatusTabs, TableState } from "@/components/management";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import * as api from "@/lib/api/endpoints";
import type { ActiveStatus, Truck, TruckCreate } from "@/lib/api/types";
import { RequirePermission } from "@/lib/auth";
import { EQUIPMENT_LABELS } from "@/lib/labels";
import { queries } from "@/lib/queries";
import { useFocusParam } from "@/lib/use-focus-param";

import { TruckFormDialog } from "./truck-form-dialog";

type Dialog =
  | { kind: "create" }
  | { kind: "edit"; truck: Truck }
  | { kind: "deactivate"; truck: Truck }
  | { kind: "reactivate"; truck: Truck }
  | { kind: "documents"; truck: Truck };

function TrucksScreen() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<ActiveStatus>("active");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const { data = [], isPending, error } = useQuery(queries.trucks(status));
  const close = () => setDialog(null);

  // Opened from search (/trucks?truck=ID): show that truck's details.
  const [focusId, clearFocus] = useFocusParam("truck");
  const { data: everyone } = useQuery({ ...queries.trucks("all"), enabled: focusId !== null });
  useEffect(() => {
    if (focusId === null || !everyone) return;
    const truck = everyone.find((item) => item.id === focusId);
    if (truck) {
      /* eslint-disable react-hooks/set-state-in-effect -- reacting to the URL once */
      if (!truck.is_active) setStatus("inactive");
      setDialog({ kind: "edit", truck });
      /* eslint-enable react-hooks/set-state-in-effect */
    }
    clearFocus();
  }, [focusId, everyone, clearFocus]);

  // Truck changes also show up on drivers (their current truck).
  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["trucks"] }),
      queryClient.invalidateQueries({ queryKey: ["drivers"] }),
    ]);
  }

  async function save(values: Partial<TruckCreate>) {
    if (dialog?.kind === "edit") {
      await api.trucks.update(dialog.truck.id, values);
      toast.success("Truck updated.");
    } else {
      const truck = await api.trucks.create(values as TruckCreate);
      toast.success(`Truck ${truck.unit_number} added.`);
    }
    await refresh();
  }

  async function setActive(truck: Truck, active: boolean) {
    await (active ? api.trucks.reactivate(truck.id) : api.trucks.deactivate(truck.id));
    toast.success(`Truck ${truck.unit_number} ${active ? "reactivated" : "deactivated"}.`);
    await refresh();
  }

  function actions(truck: Truck) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for truck ${truck.unit_number}`}>
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setDialog({ kind: "edit", truck })}>Edit</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog({ kind: "documents", truck })}>Documents</DropdownMenuItem>
          {truck.is_active ? (
            <DropdownMenuItem variant="destructive" onSelect={() => setDialog({ kind: "deactivate", truck })}>
              Deactivate
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => setDialog({ kind: "reactivate", truck })}>
              Reactivate
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <>
      <PageHeader
        title="Trucks"
        description="Inactive trucks are kept for history but can't be assigned."
        actions={
          <Button onClick={() => setDialog({ kind: "create" })}>
            <PlusIcon /> Add truck
          </Button>
        }
      />
      <StatusTabs value={status} onChange={setStatus} />
      <TableState
        isPending={isPending}
        error={error}
        empty={data.length === 0}
        emptyText={status === "inactive" ? "No inactive trucks." : "No trucks yet. Add your first truck."}
      >
        <ul className="divide-y md:hidden" aria-label="Trucks">
          {data.map((truck) => (
            <li key={truck.id} className="flex items-start gap-3 p-4">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">Unit {truck.unit_number}</span>
                  <ActiveBadge active={truck.is_active} />
                </div>
                <p className="text-sm text-muted-foreground">
                  {[truck.equipment_type && EQUIPMENT_LABELS[truck.equipment_type], truck.plate]
                    .filter(Boolean)
                    .join(" · ") || "No equipment or plate"}
                </p>
                {truck.vin && <p className="truncate font-mono text-xs text-muted-foreground">VIN {truck.vin}</p>}
              </div>
              {actions(truck)}
            </li>
          ))}
        </ul>
        <Table containerClassName="hidden md:block">
          <TableHeader>
            <TableRow>
              <TableHead>Unit</TableHead>
              <TableHead>Equipment</TableHead>
              <TableHead>Plate</TableHead>
              <TableHead>VIN</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.map((truck) => (
              <TableRow key={truck.id}>
                <TableCell className="font-medium">{truck.unit_number}</TableCell>
                <TableCell>{truck.equipment_type ? EQUIPMENT_LABELS[truck.equipment_type] : "—"}</TableCell>
                <TableCell>{truck.plate ?? "—"}</TableCell>
                <TableCell className="font-mono text-xs">{truck.vin ?? "—"}</TableCell>
                <TableCell>
                  <ActiveBadge active={truck.is_active} />
                </TableCell>
                <TableCell>
                  {actions(truck)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableState>

      <TruckFormDialog
        open={dialog?.kind === "create" || dialog?.kind === "edit"}
        onOpenChange={(open) => !open && close()}
        truck={dialog?.kind === "edit" ? dialog.truck : undefined}
        onSubmit={save}
      />
      {dialog?.kind === "documents" && (
        <DocumentsDialog
          open
          onOpenChange={(open) => !open && close()}
          title={`Documents · Truck ${dialog.truck.unit_number}`}
          filters={{ truck_id: dialog.truck.id }}
          target={{ truck_id: dialog.truck.id }}
          targetLabel={`truck ${dialog.truck.unit_number}`}
          docTypes={TRUCK_DOC_TYPES}
        />
      )}
      {(dialog?.kind === "deactivate" || dialog?.kind === "reactivate") && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && close()}
          title={`${dialog.kind === "deactivate" ? "Deactivate" : "Reactivate"} truck ${dialog.truck.unit_number}?`}
          confirmLabel={dialog.kind === "deactivate" ? "Deactivate" : "Reactivate"}
          destructive={dialog.kind === "deactivate"}
          onConfirm={() => setActive(dialog.truck, dialog.kind === "reactivate")}
        >
          {dialog.kind === "deactivate" ? (
            <>
              <p>The truck can no longer be assigned, and it is removed from any driver it is assigned to.</p>
              <p>A truck on an active load can&apos;t be deactivated.</p>
            </>
          ) : (
            <p>The truck can be assigned again.</p>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}

export default function TrucksPage() {
  return (
    <RequirePermission permission="trucks.manage">
      <Suspense>
        <TrucksScreen />
      </Suspense>
    </RequirePermission>
  );
}
