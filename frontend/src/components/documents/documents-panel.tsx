"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileImageIcon, FileTextIcon, MoreHorizontalIcon, UploadIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog, errorMessage } from "@/components/management";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import * as api from "@/lib/api/endpoints";
import type { DocType, Document, DocumentFilters, LinkTarget } from "@/lib/api/types";
import { useCan } from "@/lib/auth";
import { DOC_TYPE_LABELS, formatBytes } from "@/lib/documents";
import { formatDateTime } from "@/lib/labels";
import { queries } from "@/lib/queries";

import { DocumentDialog } from "./document-dialog";
import { UploadDialog } from "./upload-dialog";

export function DocumentRow({
  document,
  onManage,
  onRemove,
  removeLabel,
  onDelete,
}: {
  document: Document;
  onManage?: () => void;
  /** Detach from the record whose tab this is (the document itself stays). */
  onRemove?: () => void;
  removeLabel?: string;
  onDelete?: () => void;
}) {
  const Icon = document.mime_type === "application/pdf" ? FileTextIcon : FileImageIcon;
  return (
    <li className="flex items-center gap-3 py-2" data-testid="document">
      <Icon className="size-5 shrink-0 text-muted-foreground" />
      <div className="flex min-w-0 flex-1 flex-col">
        <a
          href={api.documents.fileUrl(document.id)}
          target="_blank"
          rel="noreferrer"
          className="truncate text-sm font-medium underline-offset-4 hover:underline"
        >
          {document.title}
        </a>
        <span className="truncate text-xs text-muted-foreground">
          {formatDateTime(document.created_at)} · {document.uploaded_by.full_name} ·{" "}
          {formatBytes(document.size_bytes)}
          {document.links.length > 0 && ` · ${document.links.map((link) => link.label).join(", ")}`}
        </span>
      </div>
      <Badge variant="outline" className="hidden sm:inline-flex">
        {DOC_TYPE_LABELS[document.doc_type]}
      </Badge>
      {(onManage || onRemove || onDelete) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${document.title}`}>
              <MoreHorizontalIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {onManage && <DropdownMenuItem onSelect={onManage}>Manage</DropdownMenuItem>}
            {onRemove && <DropdownMenuItem onSelect={onRemove}>{removeLabel}</DropdownMenuItem>}
            {onDelete && (
              <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                Delete
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}

/** Documents of a load, driver, or truck (or matching `filters`), with upload. */
export function DocumentsPanel({
  filters,
  target,
  targetLabel,
  docTypes,
  emptyText = "No documents yet.",
}: {
  filters: DocumentFilters;
  target: LinkTarget | null;
  targetLabel?: string;
  docTypes: DocType[];
  emptyText?: string;
}) {
  const can = useCan();
  const queryClient = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const [managing, setManaging] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<Document | null>(null);
  const [removing, setRemoving] = useState<Document | null>(null);
  const { data, isPending, error } = useQuery(queries.documents(filters));
  const items = data?.items ?? [];

  async function remove(document: Document) {
    await api.documents.remove(document.id);
    await queryClient.invalidateQueries({ queryKey: ["documents"] });
    toast.success(`${document.title} deleted.`);
  }

  /** The link between a document and this tab's record, if any. */
  function linkHere(document: Document) {
    if (!target) return undefined;
    return document.links.find(
      (link) =>
        (target.load_id != null && link.load_id === target.load_id) ||
        (target.driver_id != null && link.driver_id === target.driver_id) ||
        (target.truck_id != null && link.truck_id === target.truck_id),
    );
  }

  async function detach(document: Document) {
    const link = linkHere(document);
    if (!link) return;
    await api.documents.removeLink(document.id, link.id);
    await queryClient.invalidateQueries({ queryKey: ["documents"] });
    toast.success(`${document.title} removed from ${targetLabel}.`);
  }

  return (
    <div className="flex flex-col gap-2">
      {can("documents.upload") && (
        <div>
          <Button variant="outline" size="sm" onClick={() => setUploading(true)}>
            <UploadIcon /> Upload
          </Button>
        </div>
      )}
      {isPending ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : error ? (
        <p className="text-sm text-destructive">{errorMessage(error)}</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <ul className="divide-y">
          {items.map((document) => (
            <DocumentRow
              key={document.id}
              document={document}
              onManage={can("documents.manage") ? () => setManaging(document.id) : undefined}
              onRemove={can("documents.manage") && linkHere(document) ? () => setRemoving(document) : undefined}
              removeLabel={`Remove from ${targetLabel}`}
              onDelete={document.can_delete ? () => setDeleting(document) : undefined}
            />
          ))}
        </ul>
      )}

      <UploadDialog
        open={uploading}
        onOpenChange={setUploading}
        target={target}
        targetLabel={targetLabel}
        docTypes={docTypes}
      />
      {/* Attaching to other records is done from the Documents page only. */}
      <DocumentDialog
        documentId={managing}
        onOpenChange={(open) => !open && setManaging(null)}
        canLink={target === null}
      />
      {removing && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setRemoving(null)}
          title={`Remove ${removing.title} from ${targetLabel}?`}
          confirmLabel="Remove"
          onConfirm={() => detach(removing)}
        >
          <p>The document isn&apos;t deleted; it stays in Documents.</p>
        </ConfirmDialog>
      )}
      {deleting && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setDeleting(null)}
          title={`Delete ${deleting.title}?`}
          confirmLabel="Delete"
          destructive
          onConfirm={() => remove(deleting)}
        >
          <p>It is deleted everywhere, not just here.</p>
          {deleting.links.length > 1 && (
            <p>Also attached to: {deleting.links.filter((link) => link !== linkHere(deleting)).map((link) => link.label).join(", ")}.</p>
          )}
          {target && linkHere(deleting) && can("documents.manage") && (
            <p>To take it off {targetLabel} only, use &ldquo;Remove from {targetLabel}&rdquo; instead.</p>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}

/** Document types offered by context. */
export const LOAD_DOC_TYPES: DocType[] = ["rate_confirmation", "bol", "pod", "lumper_receipt", "invoice", "other"];
export const DRIVER_LOAD_DOC_TYPES: DocType[] = ["bol", "pod", "lumper_receipt", "other"];
export const DRIVER_DOC_TYPES: DocType[] = ["cdl", "other"];
export const TRUCK_DOC_TYPES: DocType[] = ["registration", "insurance", "other"];
export const ALL_DOC_TYPES = Object.keys(DOC_TYPE_LABELS) as DocType[];

/** DocumentsPanel in a dialog, for rows in the drivers and trucks tables. */
export function DocumentsDialog({
  open,
  onOpenChange,
  title,
  ...panel
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
} & React.ComponentProps<typeof DocumentsPanel>) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Open, upload, or remove documents.</DialogDescription>
        </DialogHeader>
        {open && <DocumentsPanel {...panel} />}
      </DialogContent>
    </Dialog>
  );
}
