"use client";

import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { PageHeader } from "@/components/app-shell";
import { DocumentsPanel, DRIVER_DOC_TYPES } from "@/components/documents/documents-panel";
import { ActiveBadge, errorMessage } from "@/components/management";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { isApiError } from "@/lib/api/client";
import { useCurrentUser } from "@/lib/auth";
import { queries } from "@/lib/queries";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-3 sm:flex-row sm:gap-4">
      <dt className="w-36 shrink-0 text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  );
}

export default function MyProfilePage() {
  const user = useCurrentUser();
  const { data: driver, isPending, error } = useQuery({ ...queries.ownDriver(), retry: false });

  let body: ReactNode;
  if (isPending) {
    body = <Skeleton className="h-40 w-full" />;
  } else if (isApiError(error, "not_found")) {
    body = <p className="text-sm text-muted-foreground">No driver record is linked to your account.</p>;
  } else if (error) {
    body = <p className="text-sm text-destructive">{errorMessage(error)}</p>;
  } else {
    body = (
      <dl className="divide-y">
        <Row label="Name">{driver.full_name}</Row>
        <Row label="Phone">{driver.phone ?? "—"}</Row>
        <Row label="CDL number">{driver.cdl_number ?? "—"}</Row>
        <Row label="Current truck">
          {driver.current_truck ? `Unit ${driver.current_truck.unit_number}` : "Not assigned"}
        </Row>
        <Row label="Status">
          <ActiveBadge active={driver.is_active} />
        </Row>
      </dl>
    );
  }

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="My profile" description={user.organization.name} />
      <Card>
        <CardContent>{body}</CardContent>
      </Card>
      {driver && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>My documents</CardTitle>
          </CardHeader>
          <CardContent>
            <DocumentsPanel
              filters={{ driver_id: driver.id }}
              target={{ driver_id: driver.id }}
              targetLabel="your driver profile"
              docTypes={DRIVER_DOC_TYPES}
              emptyText="Upload your CDL so your dispatcher has it on file."
            />
          </CardContent>
        </Card>
      )}
      <p className="mt-4 text-sm text-muted-foreground">
        To change these details, contact your dispatcher.
      </p>
    </div>
  );
}
