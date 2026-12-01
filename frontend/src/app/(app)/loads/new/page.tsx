"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileTextIcon, KeyboardIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/app-shell";
import { FileDropZone, UploadStatus } from "@/components/documents/upload-ui";
import { useDocumentUpload } from "@/components/documents/use-document-upload";
import { ConfirmDialog } from "@/components/management";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import * as api from "@/lib/api/endpoints";
import type { Document } from "@/lib/api/types";
import { RequirePermission, useCan } from "@/lib/auth";
import { formatDateTime } from "@/lib/labels";
import { queries } from "@/lib/queries";

const UNFINISHED = { doc_type: "rate_confirmation", unlinked: true } as const;

const READING_STATUS = {
  processing: { label: "Reading…", className: "bg-sky-100 dark:bg-sky-900/40 text-sky-900 dark:text-sky-200" },
  processed: { label: "Ready to review", className: "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-900 dark:text-emerald-200" },
  failed: { label: "Couldn't read", className: "bg-red-100 dark:bg-red-900/40 text-red-900 dark:text-red-200" },
} as const;

function ReadingStatus({ document }: { document: Document }) {
  const status = document.extraction?.status;
  if (!status || status === "not_started") return null;
  const { label, className } = READING_STATUS[status];
  return (
    <Badge variant="secondary" className={`border-transparent ${className}`}>
      {label}
    </Badge>
  );
}

/** Rate confirmations uploaded but not yet turned into a load (FR-4). */
function UnfinishedUploads() {
  const queryClient = useQueryClient();
  const [discarding, setDiscarding] = useState<Document | null>(null);
  const { data } = useQuery({
    ...queries.documents(UNFINISHED),
    // Refresh while any of them is still being read.
    refetchInterval: (query) =>
      query.state.data?.items.some((d) => d.extraction?.status === "processing") ? 3000 : false,
  });
  const items = data?.items ?? [];
  if (!items.length) return null;

  async function discard(document: Document) {
    await api.documents.remove(document.id);
    await queryClient.invalidateQueries({ queryKey: ["documents"] });
    toast.success(`${document.title} discarded.`);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Unfinished uploads</CardTitle>
        <CardDescription>Rate confirmations you uploaded but haven&apos;t turned into a load yet.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {items.map((document) => (
            <li key={document.id} className="flex items-center gap-3 py-2" data-testid="unfinished-upload">
              <FileTextIcon className="size-5 shrink-0 text-muted-foreground" />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">{document.title}</span>
                <span className="text-xs text-muted-foreground">
                  Uploaded {formatDateTime(document.created_at)} by {document.uploaded_by.full_name}
                </span>
              </div>
              <ReadingStatus document={document} />
              <Button size="sm" variant="outline" onClick={() => setDiscarding(document)}>
                Discard
              </Button>
              <Button size="sm" asChild>
                <Link href={`/loads/new/review/${document.id}`}>Resume</Link>
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
      {discarding && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setDiscarding(null)}
          title={`Discard ${discarding.title}?`}
          confirmLabel="Discard"
          destructive
          onConfirm={() => discard(discarding)}
        >
          <p>The uploaded rate confirmation is deleted. No load is created.</p>
        </ConfirmDialog>
      )}
    </Card>
  );
}

function NewLoadChoice() {
  const router = useRouter();
  const can = useCan();
  const upload = useDocumentUpload({ docType: "rate_confirmation" }, async (document) => {
    try {
      // Start reading in the background; the review screen shows progress.
      await api.documents.extract(document.id);
    } catch {
      // Not set up or failed to start: the review screen offers manual entry.
    }
    router.push(`/loads/new/review/${document.id}`);
  });
  const canUpload = can("documents.upload");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="New load" description="Start from the rate confirmation, or type the details yourself." />
      <div className="grid gap-6 md:grid-cols-2">
        <Card className={canUpload ? undefined : "opacity-50"}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileTextIcon className="size-5" /> Upload rate confirmation
            </CardTitle>
            <CardDescription>
              It&apos;s read automatically and shown next to the filled-in form for you to check, then attached to the
              load when you save.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {upload.state.step === "idle" ? (
              <FileDropZone
                onFile={upload.start}
                disabled={!canUpload}
                title="Choose the rate confirmation or drag it here"
              />
            ) : (
              <UploadStatus state={upload.state} onConfirm={() => upload.confirm()} onCancel={upload.reset} />
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyboardIcon className="size-5" /> Enter manually
            </CardTitle>
            <CardDescription>Type the load, broker, and stops into the form.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant="outline" className="w-full">
              <Link href="/loads/new/manual">Enter load details</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
      {canUpload && <UnfinishedUploads />}
    </div>
  );
}

export default function NewLoadPage() {
  return (
    <RequirePermission permission="loads.create">
      <NewLoadChoice />
    </RequirePermission>
  );
}
