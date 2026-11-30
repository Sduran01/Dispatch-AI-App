"use client";

import { useId, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { DocType, LinkTarget } from "@/lib/api/types";
import { DOC_TYPE_LABELS } from "@/lib/documents";

import { FileDropZone, UploadStatus } from "./upload-ui";
import { useDocumentUpload } from "./use-document-upload";

/** Upload one document, attached to `target` (or organization-level when null). */
export function UploadDialog({
  open,
  onOpenChange,
  target,
  targetLabel,
  docTypes,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: LinkTarget | null;
  targetLabel?: string;
  docTypes: DocType[];
}) {
  const typeId = useId();
  const titleId = useId();
  const [docType, setDocType] = useState<DocType>(docTypes[0]);
  const [title, setTitle] = useState("");
  const upload = useDocumentUpload({ docType, title: title.trim(), links: target ? [target] : [] }, (document) => {
    toast.success(`${document.title} uploaded.`);
    setTitle("");
    onOpenChange(false);
  });

  function changeOpen(next: boolean) {
    if (upload.busy) return; // Don't abandon an upload in progress.
    if (!next) upload.reset();
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Upload document</DialogTitle>
          <DialogDescription>
            {targetLabel ? `Attached to ${targetLabel}.` : "Organization-level, e.g. a W-9 or insurance certificate."}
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
