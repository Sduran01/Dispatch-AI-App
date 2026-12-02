"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontalIcon, PlusIcon } from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/app-shell";
import { DocumentsDialog, DRIVER_DOC_TYPES } from "@/components/documents/documents-panel";
import { ActiveBadge, ConfirmDialog, StatusTabs, TableState } from "@/components/management";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import * as api from "@/lib/api/endpoints";
import type { ActiveStatus, Driver, DriverCreate } from "@/lib/api/types";
import { RequirePermission } from "@/lib/auth";
import { queries } from "@/lib/queries";
import { useFocusParam } from "@/lib/use-focus-param";

import { DriverFormDialog } from "./driver-form-dialog";

type Dialog =
  | { kind: "create" }
  | { kind: "edit"; driver: Driver }
  | { kind: "deactivate"; driver: Driver }
  | { kind: "reactivate"; driver: Driver }
  | { kind: "documents"; driver: Driver };

function DriversScreen() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<ActiveStatus>("active");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const { data = [], isPending, error } = useQuery(queries.drivers(status));
  const close = () => setDialog(null);

  // Opened from search (/drivers?driver=ID): show that driver's details.
  const [focusId, clearFocus] = useFocusParam("driver");
  const { data: everyone } = useQuery({ ...queries.drivers("all"), enabled: focusId !== null });
  useEffect(() => {
    if (focusId === null || !everyone) return;
    const driver = everyone.find((item) => item.id === focusId);
    if (driver) {
      /* eslint-disable react-hooks/set-state-in-effect -- reacting to the URL once */
      if (!driver.is_active) setStatus("inactive");
      setDialog({ kind: "edit", driver });
      /* eslint-enable react-hooks/set-state-in-effect */
    }
    clearFocus();
  }, [focusId, everyone, clearFocus]);

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["drivers"] });
  }

  async function save(values: Partial<DriverCreate>) {
    if (dialog?.kind === "edit") {
      await api.drivers.update(dialog.driver.id, values);
      toast.success("Driver updated.");
    } else {
      const driver = await api.drivers.create(values as DriverCreate);
      toast.success(`${driver.full_name} added.`);
    }
    await refresh();
  }

  async function setActive(driver: Driver, active: boolean) {
    await (active ? api.drivers.reactivate(driver.id) : api.drivers.deactivate(driver.id));
    toast.success(`${driver.full_name} ${active ? "reactivated" : "deactivated"}.`);
    await refresh();
  }

  function actions(driver: Driver) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${driver.full_name}`}>
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setDialog({ kind: "edit", driver })}>Edit</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog({ kind: "documents", driver })}>Documents</DropdownMenuItem>
          {driver.is_active ? (
            <DropdownMenuItem variant="destructive" onSelect={() => setDialog({ kind: "deactivate", driver })}>
              Deactivate
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => setDialog({ kind: "reactivate", driver })}>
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
        title="Drivers"
        description="Inactive drivers are kept for history but can't be assigned."
        actions={
          <Button onClick={() => setDialog({ kind: "create" })}>
            <PlusIcon /> Add driver
          </Button>
        }
      />
      <StatusTabs value={status} onChange={setStatus} />
      <TableState
        isPending={isPending}
        error={error}
        empty={data.length === 0}
        emptyText={
          status === "inactive"
            ? "No inactive drivers."
            : "No drivers yet. Add one, or share your join code from the Organization page."
        }
      >
        <ul className="divide-y md:hidden" aria-label="Drivers">
          {data.map((driver) => (
            <li key={driver.id} className="flex items-start gap-3 p-4">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{driver.full_name}</span>
                  <ActiveBadge active={driver.is_active} />
                  {driver.user_id && <Badge variant="secondary">Has login</Badge>}
                </div>
                <p className="text-sm text-muted-foreground">
                  {[
                    driver.phone,
                    driver.cdl_number && `CDL ${driver.cdl_number}`,
                    driver.current_truck && `Unit ${driver.current_truck.unit_number}`,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "No phone, CDL, or truck"}
                </p>
              </div>
              {actions(driver)}
            </li>
          ))}
        </ul>
        <Table containerClassName="hidden md:block">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead>CDL</TableHead>
              <TableHead>Truck</TableHead>
              <TableHead>Login</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.map((driver) => (
              <TableRow key={driver.id}>
                <TableCell className="font-medium">{driver.full_name}</TableCell>
                <TableCell>{driver.phone ?? "—"}</TableCell>
                <TableCell>{driver.cdl_number ?? "—"}</TableCell>
                <TableCell>{driver.current_truck ? `Unit ${driver.current_truck.unit_number}` : "—"}</TableCell>
                <TableCell>
                  {driver.user_id ? (
                    <Badge variant="secondary">Has login</Badge>
                  ) : (
                    <span className="text-muted-foreground">None</span>
                  )}
                </TableCell>
                <TableCell>
                  <ActiveBadge active={driver.is_active} />
                </TableCell>
                <TableCell>
                  {actions(driver)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableState>

      <DriverFormDialog
        open={dialog?.kind === "create" || dialog?.kind === "edit"}
        onOpenChange={(open) => !open && close()}
        driver={dialog?.kind === "edit" ? dialog.driver : undefined}
        onSubmit={save}
      />
      {dialog?.kind === "documents" && (
        <DocumentsDialog
          open
          onOpenChange={(open) => !open && close()}
          title={`Documents · ${dialog.driver.full_name}`}
          filters={{ driver_id: dialog.driver.id }}
          target={{ driver_id: dialog.driver.id }}
          targetLabel={dialog.driver.full_name}
          docTypes={DRIVER_DOC_TYPES}
        />
      )}
      {(dialog?.kind === "deactivate" || dialog?.kind === "reactivate") && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && close()}
          title={`${dialog.kind === "deactivate" ? "Deactivate" : "Reactivate"} ${dialog.driver.full_name}?`}
          confirmLabel={dialog.kind === "deactivate" ? "Deactivate" : "Reactivate"}
          destructive={dialog.kind === "deactivate"}
          onConfirm={() => setActive(dialog.driver, dialog.kind === "reactivate")}
        >
          {dialog.kind === "deactivate" ? (
            <>
              <p>The driver can no longer be assigned, and their current truck is unassigned.</p>
              {dialog.driver.user_id && (
                <p>
                  Their login is also disabled and they are signed out, unless they are also a
                  dispatcher.
                </p>
              )}
              <p>A driver on an active load can&apos;t be deactivated.</p>
            </>
          ) : (
            <p>
              The driver can be assigned again
              {dialog.driver.user_id ? ", and they can log in again" : ""}.
            </p>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}

export default function DriversPage() {
  return (
    <RequirePermission permission="drivers.manage">
      <Suspense>
        <DriversScreen />
      </Suspense>
    </RequirePermission>
  );
}
