"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  ExternalLinkIcon,
  FileTextIcon,   InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { FullPageMessage, FullPageSpinner } from "@/components/full-page";
import { LoadForm } from "@/components/loads/load-form";
import type { ExtractedFields } from "@/components/loads/load-schema";
import { errorMessage } from "@/components/management";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { isApiError } from "@/lib/api/client";
import * as api from "@/lib/api/endpoints";
import type { Document } from "@/lib/api/types";
import { RequirePermission } from "@/lib/auth";
import { queries } from "@/lib/queries";
import { cn } from "@/lib/utils";

function DocumentViewer({ document, onCollapse }: { document: Document; onCollapse: () => void }) {
  const url = api.documents.fileUrl(document.id);
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-lg border bg-background">
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2 text-sm">
        <span className="truncate font-medium">{document.title}</span>
        <div className="flex shrink-0 items-center gap-1">
          <a href={url} target="_blank" rel="noreferrer" className="flex items-center gap-1 px-1 text-muted-foreground hover:underline">
            Open <ExternalLinkIcon className="size-3" />
          </a>
          {/* Desktop: collapses to a rail beside the form. Smaller screens: to a bar above it. */}
          <Button variant="ghost" size="icon-sm" onClick={onCollapse} aria-label="Hide preview" title="Hide preview">
            <PanelLeftCloseIcon className="max-lg:hidden" />
            <ChevronUpIcon className="lg:hidden" />
          </Button>
        </div>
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

/** The collapsed preview on smaller screens: a bar above the form that brings it back. */
function PreviewBar({ document, onExpand }: { document: Document; onExpand: () => void }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border bg-background p-1.5 pl-3 text-sm">
      <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate font-medium">{document.title}</span>
      <Button variant="outline" size="sm" onClick={onExpand}>
        <ChevronDownIcon /> Show preview
      </Button>
    </div>
  );
}

/** The collapsed preview: a slim rail that brings it back. */
function PreviewRail({ document, onExpand }: { document: Document; onExpand: () => void }) {
  return (
    <button
      type="button"
      onClick={onExpand}
      aria-label="Show preview"
      title="Show preview"
      className="group flex h-full w-full flex-col items-center gap-3 rounded-lg border bg-background py-3 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <PanelLeftOpenIcon className="size-4 shrink-0" />
      <FileTextIcon className="size-4 shrink-0" />
      <span className="truncate text-xs font-medium [writing-mode:vertical-rl]">{document.title}</span>
    </button>
  );
}

function StatusCard({ children }: { children: ReactNode }) {
  return (
    <Card>
      <CardContent className="flex flex-col items-start gap-4 py-6">{children}</CardContent>
    </Card>
  );
}

function Review({ documentId }: { documentId: number }) {
  const queryClient = useQueryClient();
  const [manual, setManual] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [starting, setStarting] = useState(false);
  const { data: document, isPending, error } = useQuery({
    ...queries.document(documentId),
    retry: false,
    // Check every 1.5 s while the document is being read.
    refetchInterval: (query) => (query.state.data?.extraction?.status === "processing" ? 1500 : false),
  });

  async function read() {
    setStarting(true);
    try {
      const updated = await api.documents.extract(documentId);
      queryClient.setQueryData(queries.document(documentId).queryKey, updated);
      await queryClient.invalidateQueries({ queryKey: ["documents", "list"] });
    } catch (readError) {
      if (isApiError(readError, "extraction_unavailable")) setManual(true);
      toast.error(errorMessage(readError));
    } finally {
      setStarting(false);
    }
  }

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
  const extraction = document.extraction;
  const enterManually = (
    <Button variant="outline" onClick={() => setManual(true)}>
      Enter manually instead
    </Button>
  );

  let side: ReactNode;
  if (manual || !extraction) {
    side = <LoadForm documentId={document.id} />;
  } else if (extraction.status === "processed" && extraction.fields) {
    side = (
      <LoadForm
        key={document.updated_at}
        documentId={document.id}
        prefill={{ fields: extraction.fields as ExtractedFields, flags: extraction.flags ?? [] }}
      />
    );
  } else if (extraction.status === "processing") {
    side = (
      <StatusCard>
        <div className="flex items-center gap-3" role="status">
          <Loader2Icon className="size-6 animate-spin text-primary" />
          <div>
            <p className="font-medium">Reading your rate confirmation…</p>
            <p className="text-sm text-muted-foreground">
              This usually takes 5–30 seconds. You can leave this page; it will be ready under Unfinished uploads.
            </p>
          </div>
        </div>
        {enterManually}
      </StatusCard>
    );
  } else if (extraction.status === "failed") {
    side = (
      <StatusCard>
        <Alert variant="destructive">
          <OctagonXIcon />
          <AlertTitle>Couldn&apos;t read the rate confirmation</AlertTitle>
          <AlertDescription>{extraction.error}</AlertDescription>
        </Alert>
        <div className="flex gap-2">
          <Button onClick={read} disabled={starting}>
            Try again
          </Button>
          {enterManually}
        </div>
      </StatusCard>
    );
  } else {
    side = (
      <StatusCard>
        <p className="text-sm">This rate confirmation hasn&apos;t been read yet.</p>
        <div className="flex gap-2">
          <Button onClick={read} disabled={starting}>
            Read it automatically
          </Button>
          {enterManually}
        </div>
      </StatusCard>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link href="/loads/new" className="text-sm text-muted-foreground hover:underline">
          ← New load
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Review rate confirmation</h1>
      </div>
      {linkedLoad && (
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
      )}
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        {/* The document stays in view while scrolling through the form (below the sticky
            header, h-14). On desktop it collapses to a rail so the form gets the full
            width, as in manual entry; on smaller screens, to a bar above the form. */}
        <div
          className={cn(
            "relative shrink-0 motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-out lg:sticky lg:top-18 lg:h-[calc(100vh-5.5rem)]",
            collapsed ? "lg:w-11" : "h-[65vh] lg:w-[calc(50%-0.75rem)]",
          )}
        >
          {collapsed && (
            <div className="lg:hidden">
              <PreviewBar document={document} onExpand={() => setCollapsed(false)} />
            </div>
          )}
          <div
            className={cn(
              "h-full transition-[opacity,visibility] duration-200",
              collapsed && "max-lg:hidden lg:pointer-events-none lg:invisible lg:opacity-0",
            )}
          >
            <DocumentViewer document={document} onCollapse={() => setCollapsed(true)} />
          </div>
          {collapsed && (
            <div className="absolute inset-0 hidden duration-300 animate-in fade-in lg:block">
              <PreviewRail document={document} onExpand={() => setCollapsed(false)} />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">{side}</div>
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
