"use client";

import { useQuery } from "@tanstack/react-query";
import { ExternalLinkIcon, InfoIcon } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";

import { FullPageMessage, FullPageSpinner } from "@/components/full-page";
import { LoadForm } from "@/components/loads/load-form";
import { errorMessage } from "@/components/management";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { isApiError } from "@/lib/api/client";
import * as api from "@/lib/api/endpoints";
import type { Document } from "@/lib/api/types";
import { RequirePermission } from "@/lib/auth";
import { queries } from "@/lib/queries";

function DocumentViewer({ document }: { document: Document }) {
  const url = api.documents.fileUrl(document.id);
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-lg border bg-background">
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2 text-sm">
        <span className="truncate font-medium">{document.title}</span>
        <a href={url} target="_blank" rel="noreferrer" className="flex shrink-0 items-center gap-1 text-muted-foreground hover:underline">
          Open <ExternalLinkIcon className="size-3" />
        </a>
      </div>
      {document.mime_type === "application/pdf" ? (
        <iframe src={url} title={`Rate confirmation: ${document.title}`} className="min-h-0 flex-1" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- a short-lived storage URL, not an optimizable asset
        <img src={url} alt={`Rate confirmation: ${document.title}`} className="min-h-0 flex-1 object-contain" />
      )}
    </div>
  );
}

function Review({ documentId }: { documentId: number }) {
  const { data: document, isPending, error } = useQuery({ ...queries.document(documentId), retry: false });

  if (isPending) return <FullPageSpinner />;
  if (isApiError(error, "not_found")) {
    return (
      <FullPageMessage title="Rate confirmation not found">
        <Link href="/loads/new" className="underline underline-offset-4">
          Back to New load
        </Link>
      </FullPageMessage>
    );
  }
  if (error) return <p className="text-sm text-destructive">{errorMessage(error)}</p>;

  const linkedLoad = document.links.find((link) => link.load_id !== null);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link href="/loads/new" className="text-sm text-muted-foreground hover:underline">
          ← New load
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Review rate confirmation</h1>
      </div>
      {linkedLoad ? (
        <Alert>
          <InfoIcon />
          <AlertDescription>
            This rate confirmation is already attached to{" "}
            <Link href={`/loads/${linkedLoad.load_id}`} className="underline underline-offset-4">
              {linkedLoad.label}
            </Link>
            .
          </AlertDescription>
        </Alert>
      ) : (
        <Alert>
          <InfoIcon />
          <AlertDescription>
            Type the details from the rate confirmation. Automatic reading of rate confirmations is coming next;
            it will fill this form in for you to check.
          </AlertDescription>
        </Alert>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* The document stays in view while scrolling through the form. */}
        <div className="h-[70vh] lg:sticky lg:top-4 lg:h-[calc(100vh-2rem)]">
          <DocumentViewer document={document} />
        </div>
        <LoadForm documentId={document.id} />
      </div>
    </div>
  );
}

export default function ReviewRateConfirmationPage() {
  const { documentId } = useParams<{ documentId: string }>();
  return (
    <RequirePermission permission="loads.create">
      <Review documentId={Number(documentId)} />
    </RequirePermission>
  );
}
