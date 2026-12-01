"use client";

import { Building2Icon } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { DocType, LinkTarget } from "@/lib/api/types";
import { DOC_TYPE_LABELS, isShareable, type ShareTarget } from "@/lib/documents";

import { RecordPicker, recordKey, toTarget, type PickedRecord } from "./record-picker";
import { LinkTag } from "./tags";
import { FileDropZone, UploadStatus } from "./upload-ui";
import { useDocumentUpload } from "./use-document-upload";

/** The records chosen in the dialog, shown as removable tags. */
function PickedRecords({
  records,
  onRemove,
  disabled,
}: {
  records: PickedRecord[];
  onRemove: (record: PickedRecord) => void;
  disabled: boolean;
}) {
  if (records.length === 0) {
    return (
      <p className="flex items-center gap-2 rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground">
        <Building2Icon className="size-4 shrink-0" />
        Not attached to anything: it will be an organization-level document, e.g. a W-9 or insurance certificate.
      </p>
    );
  }
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Will be attached to">
      {records.map((record) => (
        <li key={recordKey(record.kind, record.id)}>
          <LinkTag
            link={{
              id: record.id,
              label: record.label,
              load_id: record.kind === "load" ? record.id : null,
              driver_id: record.kind === "driver" ? record.id : null,
              truck_id: record.kind === "truck" ? record.id : null,
            }}
            onDetach={disabled ? undefined : () => onRemove(record)}
          />
        </li>
      ))}
    </ul>
  );
}

/**
 * Upload one document. On a record (`target` set) it is attached to that record. On
 * the Documents page (`canAttach`) the uploader chooses what it is attached to, if
 * anything; otherwise it is organization-level.
 */
export function UploadDialog({
  open,
  onOpenChange,
  target,
  targetLabel,
  docTypes,
  canAttach = false,
  shareWith,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: LinkTarget | null;
  targetLabel?: string;
  docTypes: DocType[];
  canAttach?: boolean;
  /** Offer to share the upload with the load's driver (links it to their record too). */
  shareWith?: ShareTarget;
}) {
  const typeId = useId();
  const titleId = useId();
  const [docType, setDocType] = useState<DocType>(docTypes[0]);
  const [title, setTitle] = useState("");
  const [records, setRecords] = useState<PickedRecord[]>([]);
  const [share, setShare] = useState(false);
  const sharing = Boolean(shareWith && share && isShareable(docType));
  const links = target
    ? [target, ...(sharing && shareWith ? [{ driver_id: shareWith.driverId }] : [])]
    : records.map(toTarget);
  const upload = useDocumentUpload({ docType, title: title.trim(), links }, (document) => {
    const where = !target && document.links.length ? ` and attached to ${document.links.map((link) => link.label).join(", ")}` : "";
    const shared = sharing && shareWith ? ` and shared with ${shareWith.name}` : "";
    toast.success(`${document.title} uploaded${where}${shared}.`);
    setTitle("");
    setRecords([]);
    setShare(false);
    onOpenChange(false);
  });

  function changeOpen(next: boolean) {
    if (upload.busy) return; // Don't abandon an upload in progress.
    if (!next) {
      upload.reset();
      setRecords([]);
      setShare(false);
    }
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className={canAttach && !target ? "sm:max-w-xl" : undefined}>
        <DialogHeader>
          <DialogTitle>Upload document</DialogTitle>
          <DialogDescription>
            {target
              ? `Attached to ${targetLabel}.`
              : canAttach
                ? "Attach it to loads, drivers, or trucks, or leave it organization-level."
                : "Organization-level, e.g. a W-9 or insurance certificate."}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor={typeId}>Type</FieldLabel>
              <Select value={docType} onValueChange={(value) => setDocType(value as DocType)} disabled={upload.busy}>
                <SelectTrigger id={typeId} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {docTypes.map((type) => (
                    <SelectItem key={type} value={type}>
                      {DOC_TYPE_LABELS[type]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor={titleId}>Title (optional)</FieldLabel>
              <Input
                id={titleId}
                value={title}
                maxLength={200}
                placeholder="Defaults to the file name"
                onChange={(event) => setTitle(event.target.value)}
                disabled={upload.busy}
              />
            </Field>
          </div>
          {canAttach && !target && (
            <section className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3" aria-labelledby={`${titleId}-links`}>
              <h3 id={`${titleId}-links`} className="text-sm font-medium">
                Attached to
              </h3>
              <PickedRecords
                records={records}
                disabled={upload.busy}
                onRemove={(record) => setRecords((current) => current.filter((item) => item !== record))}
              />
              <RecordPicker
                exclude={new Set(records.map((record) => recordKey(record.kind, record.id)))}
                onAttach={(record) => setRecords((current) => [...current, record])}
                disabled={upload.busy || records.length >= 20}
              />
            </section>
          )}
          {shareWith && (
            <label className="flex items-start gap-2.5 rounded-lg border p-3 text-sm has-disabled:opacity-60">
              <Checkbox
                checked={sharing}
                onCheckedChange={(checked) => setShare(checked === true)}
                disabled={upload.busy || !isShareable(docType)}
                className="mt-0.5"
              />
              <span className="flex flex-col gap-0.5">
                <span className="font-medium">Share with {shareWith.name}</span>
                <span className="text-muted-foreground">
                  {isShareable(docType)
                    ? "They can view and download it. Otherwise only dispatchers see it."
                    : "Rate confirmations show the rate, so drivers never see them."}
                </span>
              </span>
            </label>
          )}
          {upload.state.step === "idle" ? (
            <FileDropZone onFile={upload.start} />
          ) : (
            <UploadStatus state={upload.state} onConfirm={() => upload.confirm()} onCancel={upload.reset} />
          )}
          <div className="flex justify-end">
            <Button variant="outline" onClick={() => changeOpen(false)} disabled={upload.busy}>
              Close
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
