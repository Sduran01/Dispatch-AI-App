"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/app-shell";
import { ConfirmDialog, TableState } from "@/components/management";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import * as api from "@/lib/api/endpoints";
import type { JoinRequest } from "@/lib/api/types";
import { RequirePermission } from "@/lib/auth";
import { formatDateTime } from "@/lib/labels";
import { queries } from "@/lib/queries";
import { cn } from "@/lib/utils";

type Dialog = { kind: "approve" | "reject"; request: JoinRequest };

const NEW_RECORD = "new";

/** Approve: create a new driver record, or link an existing one without a login. */
function ApproveBody({
  request,
  choice,
  onChoice,
}: {
  request: JoinRequest;
  choice: string;
  onChoice: (value: string) => void;
}) {
  const { data = [] } = useQuery(queries.drivers("active"));
  const linkable = data.filter((driver) => driver.user_id === null);

  return (
    <>
      <p>
        {request.full_name} ({request.email}) will be able to log in as a driver.
      </p>
      <Field>
        <FieldLabel htmlFor="approve-driver-record">Driver record</FieldLabel>
        <Select value={choice} onValueChange={onChoice}>
          <SelectTrigger id="approve-driver-record" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NEW_RECORD}>Create a new driver record</SelectItem>
            {linkable.map((driver) => (
              <SelectItem key={driver.id} value={String(driver.id)}>
                Link to {driver.full_name}
                {driver.phone ? ` (${driver.phone})` : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <p className={cn("text-xs", linkable.length === 0 && "hidden")}>
        Link an existing record if you already added this driver, so their history stays together.
      </p>
    </>
  );
}

function JoinRequestsScreen() {
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [choice, setChoice] = useState(NEW_RECORD);
  const { data = [], isPending, error } = useQuery(queries.joinRequests());

  function open(kind: Dialog["kind"], request: JoinRequest) {
    setChoice(NEW_RECORD);
    setDialog({ kind, request });
  }

  async function decide({ kind, request }: Dialog) {
    if (kind === "approve") {
      await api.organization.approve(request.user_id, choice === NEW_RECORD ? null : Number(choice));
      toast.success(`${request.full_name} approved.`);
    } else {
      await api.organization.reject(request.user_id);
      toast.success(`Request from ${request.full_name} rejected.`);
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["join-requests"] }),
      queryClient.invalidateQueries({ queryKey: ["drivers"] }),
    ]);
  }

  return (
    <>
      <PageHeader
        title="Join requests"
        description="Drivers who signed up with your join code and are waiting for approval."
      />
      <TableState
        isPending={isPending}
        error={error}
        empty={data.length === 0}
        emptyText="No pending requests."
      >
        <ul className="divide-y md:hidden" aria-label="Join requests">
          {data.map((request) => (
            <li key={request.user_id} className="flex flex-col gap-3 p-4">
              <div className="min-w-0">
                <p className="font-medium">{request.full_name}</p>
                <p className="truncate text-sm text-muted-foreground">{request.email}</p>
                <p className="text-sm text-muted-foreground">
                  {[request.phone, `Requested ${formatDateTime(request.requested_at)}`].filter(Boolean).join(" · ")}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" onClick={() => open("reject", request)}>
                  Reject
                </Button>
                <Button onClick={() => open("approve", request)}>Approve</Button>
              </div>
            </li>
          ))}
        </ul>
        <Table containerClassName="hidden md:block">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead>Requested</TableHead>
              <TableHead className="text-right">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.map((request) => (
              <TableRow key={request.user_id}>
                <TableCell className="font-medium">{request.full_name}</TableCell>
                <TableCell>{request.email}</TableCell>
                <TableCell>{request.phone ?? "—"}</TableCell>
                <TableCell>{formatDateTime(request.requested_at)}</TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-2">
                    <Button size="sm" variant="outline" onClick={() => open("reject", request)}>
                      Reject
                    </Button>
                    <Button size="sm" onClick={() => open("approve", request)}>
                      Approve
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableState>
      <p className="mt-4 text-sm text-muted-foreground">
        Drivers join with your code or invite link from the{" "}
        <Link href="/organization" className="underline underline-offset-4">
          Organization
        </Link>{" "}
        page.
      </p>

      {dialog && (
        <ConfirmDialog
          open
          onOpenChange={(isOpen) => !isOpen && setDialog(null)}
          title={dialog.kind === "approve" ? `Approve ${dialog.request.full_name}?` : `Reject ${dialog.request.full_name}?`}
          confirmLabel={dialog.kind === "approve" ? "Approve" : "Reject"}
          destructive={dialog.kind === "reject"}
          onConfirm={() => decide(dialog)}
        >
          {dialog.kind === "approve" ? (
            <ApproveBody request={dialog.request} choice={choice} onChoice={setChoice} />
          ) : (
            <p>The request is deleted. They can sign up again with the correct join code.</p>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}

export default function JoinRequestsPage() {
  return (
    <RequirePermission permission="members.manage">
      <JoinRequestsScreen />
    </RequirePermission>
  );
}
