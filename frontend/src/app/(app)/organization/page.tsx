"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CopyIcon, RefreshCwIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/app-shell";
import { ConfirmDialog, errorMessage } from "@/components/management";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import * as api from "@/lib/api/endpoints";
import { RequirePermission, useCurrentUser } from "@/lib/auth";
import { queries } from "@/lib/queries";

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied.`);
  } catch {
    toast.error(`Could not copy the ${what.toLowerCase()}. Select it and copy it manually.`);
  }
}

function OrganizationScreen() {
  const user = useCurrentUser();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const { data, isPending, error } = useQuery(queries.joinCode());
  const code = data?.join_code;
  const inviteLink = code ? `${window.location.origin}/join?code=${code}` : "";

  async function regenerate() {
    const result = await api.organization.regenerateJoinCode();
    queryClient.setQueryData(queries.joinCode().queryKey, result);
    toast.success("New join code issued. The old code no longer works.");
  }

  return (
    <>
      <PageHeader title={user.organization.name} description="Invite drivers to your fleet." />
      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle>Join code</CardTitle>
          <CardDescription>
            Drivers enter this code when they sign up, or open the invite link. You approve each
            request on the Join requests page.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {error ? (
            <p className="text-sm text-destructive">{errorMessage(error)}</p>
          ) : isPending ? (
            <Skeleton className="h-10 w-48" />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <span data-testid="join-code" className="font-mono text-3xl font-semibold tracking-widest">
                  {code}
                </span>
                <Button variant="outline" size="sm" onClick={() => copy(code!, "Join code")}>
                  <CopyIcon /> Copy code
                </Button>
              </div>
              <div className="flex flex-col gap-2">
                <span className="text-sm font-medium">Invite link</span>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="rounded-md bg-muted px-2 py-1 text-sm break-all">{inviteLink}</code>
                  <Button variant="outline" size="sm" onClick={() => copy(inviteLink, "Invite link")}>
                    <CopyIcon /> Copy link
                  </Button>
                </div>
              </div>
              <div>
                <Button variant="outline" onClick={() => setConfirming(true)}>
                  <RefreshCwIcon /> Regenerate code
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Regenerate the join code?"
        confirmLabel="Regenerate"
        destructive
        onConfirm={regenerate}
      >
        <p>
          The current code and every invite link you shared stop working immediately. Requests
          already waiting for approval are not affected.
        </p>
      </ConfirmDialog>
    </>
  );
}

export default function OrganizationPage() {
  return (
    <RequirePermission permission="organization.manage">
      <OrganizationScreen />
    </RequirePermission>
  );
}
