"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileImageIcon, FileTextIcon, MoreHorizontalIcon, UploadIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog, errorMessage } from "@/components/management";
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
import { DOC_TYPE_LABELS, formatBytes, isShareable, type ShareTarget } from "@/lib/documents";
import { formatDateTime } from "@/lib/labels";
import { queries } from "@/lib/queries";

import { DocumentDialog } from "./document-dialog";
import { DocTypeTag, LinkTag } from "./tags";
import { UploadDialog } from "./upload-dialog";

type Link = Document["links"][number];

export function DocumentRow({
  document,
  onDetachLink,
  menu,
}: {
  document: Document;
  /** Documents page: detach from any of its records via the tags. */
  onDetachLink?: (link: Link) => void;
  menu: { label: string; onSelect: () => void; destructive?: boolean }[];
}) {
  const Icon = document.mime_type === "application/pdf" ? FileTextIcon : FileImageIcon;
  return (
    <li className="flex items-start gap-3 py-3" data-testid="document">
      <Icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <a
          href={api.documents.fileUrl(document.id)}
          target="_blank"
          rel="noreferrer"
          className="truncate text-sm font-medium underline-offset-4 hover:underline"
        >
          {document.title}
        </a>
        <div className="flex flex-wrap items-center gap-1.5">
          <DocTypeTag docType={document.doc_type} />
          {document.links.map((link) => (
            <LinkTag key={link.id} link={link} onDetach={onDetachLink && (() => onDetachLink(link))} />
          ))}
        </div>
        <span className="truncate text-xs text-muted-foreground">
          {formatDateTime(document.created_at)} · {document.uploaded_by.full_name} · {formatBytes(document.size_bytes)}
        </span>
      </div>
      {menu.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${document.title}`}>
              <MoreHorizontalIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {menu.map((item) => (
              <DropdownMenuItem
                key={item.label}
                variant={item.destructive ? "destructive" : "default"}
                onSelect={item.onSelect}
              >
                {item.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}

type Pending =
  | { kind: "delete"; document: Document }
  | { kind: "detach"; document: Document; link: Link; label: string };

/**
 * Documents with upload. On the Documents page (`target` null), documents can be
 * deleted and detached from any record. On a load, driver, or truck (`target` set),
 * they can only be detached from that record: deleting happens on Documents only.
 */
export function DocumentsPanel({
  filters,
  target,
  targetLabel,
  docTypes,
  emptyText = "No documents yet.",
  canUpload = true,
  shareWith,
}: {
  filters: DocumentFilters;
  target: LinkTarget | null;
  targetLabel?: string;
  docTypes: DocType[];
  emptyText?: string;
  canUpload?: boolean;
  /** On a load with a driver: dispatchers can share its documents with them. */
  shareWith?: ShareTarget;
}) {
  const can = useCan();
  const queryClient = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const [managing, setManaging] = useState<number | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const { data, isPending, error } = useQuery(queries.documents(filters));
  const items = data?.items ?? [];
  const onDocumentsPage = target === null;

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

  async function confirm(action: Pending) {
    if (action.kind === "delete") {
      await api.documents.remove(action.document.id);
      toast.success(`${action.document.title} deleted.`);
    } else {
      await api.documents.removeLink(action.document.id, action.link.id);
      toast.success(`${action.document.title} removed from ${action.label}.`);
    }
    await queryClient.invalidateQueries({ queryKey: ["documents"] });
  }

  /** Share with the load's driver (an extra link to their record), or stop sharing. */
  async function toggleShare(document: Document, share: ShareTarget) {
    const shared = document.links.find((link) => link.driver_id === share.driverId);
    try {
      if (shared) {
        await api.documents.removeLink(document.id, shared.id);
        toast.success(`${share.name} can no longer see ${document.title}.`);
      } else {
        await api.documents.addLink(document.id, { driver_id: share.driverId });
        toast.success(`Shared with ${share.name}. They can now view and download ${document.title}.`);
      }
    } catch (error) {
      toast.error(errorMessage(error));
    }
    await queryClient.invalidateQueries({ queryKey: ["documents"] });
  }

  function menuFor(document: Document) {
    const items: { label: string; onSelect: () => void; destructive?: boolean }[] = [];
    if (can("documents.manage")) items.push({ label: "Manage", onSelect: () => setManaging(document.id) });
    if (shareWith && can("documents.manage") && isShareable(document.doc_type)) {
      const shared = document.links.some((link) => link.driver_id === shareWith.driverId);
      items.push({
        label: shared ? `Stop sharing with ${shareWith.name}` : `Share with ${shareWith.name}`,
        onSelect: () => toggleShare(document, shareWith),
      });
    }
    // can_delete: documents.manage, or the uploader. It also allows detaching.
    if (onDocumentsPage && document.can_delete) {
      items.push({ label: "Delete", destructive: true, onSelect: () => setPending({ kind: "delete", document }) });
    }
    const link = linkHere(document);
    if (!onDocumentsPage && link && document.can_delete) {
      items.push({
        label: `Remove from ${targetLabel}`,
        onSelect: () => setPending({ kind: "detach", document, link, label: targetLabel ?? link.label }),
      });
    }
    return items;
  }

  return (
    <div className="flex flex-col gap-2">
      {canUpload && can("documents.upload") && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button variant="outline" size="sm" onClick={() => setUploading(true)}>
            <UploadIcon /> Upload
          </Button>
          {shareWith && can("documents.manage") && (
            <span className="text-xs text-muted-foreground">
              {shareWith.name} sees only what they upload and what you share. Rate confirmations are never shared.
            </span>
          )}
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
              menu={menuFor(document)}
              onDetachLink={
                onDocumentsPage && document.can_delete
                  ? (link) => setPending({ kind: "detach", document, link, label: link.label })
                  : undefined
              }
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
        canAttach={onDocumentsPage && can("documents.manage")}
        shareWith={can("documents.manage") ? shareWith : undefined}
      />
      {/* Attaching to other records is done from the Documents page only. */}
      <DocumentDialog
        documentId={managing}
        onOpenChange={(open) => !open && setManaging(null)}
        canLink={onDocumentsPage}
      />
      {pending?.kind === "detach" && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setPending(null)}
          title={`Remove ${pending.document.title} from ${pending.label}?`}
          confirmLabel="Remove"
          onConfirm={() => confirm(pending)}
        >
          <p>The document isn&apos;t deleted; it stays in Documents.</p>
        </ConfirmDialog>
      )}
      {pending?.kind === "delete" && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setPending(null)}
          title={`Delete ${pending.document.title}?`}
          confirmLabel="Delete"
          destructive
          onConfirm={() => confirm(pending)}
        >
          <p>It is deleted everywhere.</p>
          {pending.document.links.length > 0 && (
            <p>It is attached to: {pending.document.links.map((link) => link.label).join(", ")}.</p>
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
          <DialogDescription>Open, upload, or remove documents from this record.</DialogDescription>
        </DialogHeader>
        {open && <DocumentsPanel {...panel} />}
      </DialogContent>
    </Dialog>
  );
}
