"use client";

import { FileUpIcon, Loader2Icon, TriangleAlertIcon } from "lucide-react";
import { useId, useState, type DragEvent } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import * as api from "@/lib/api/endpoints";
import { ACCEPT_ATTRIBUTE, DOC_TYPE_LABELS } from "@/lib/documents";
import { formatDateTime } from "@/lib/labels";
import { cn } from "@/lib/utils";

import type { UploadState } from "./use-document-upload";

/** Click or drop a file. */
export function FileDropZone({
  onFile,
  disabled,
  title = "Choose a file or drag it here",
  hint = "PDF, JPEG, or PNG, up to 25 MB",
  className,
}: {
  onFile: (file: File) => void;
  disabled?: boolean;
  title?: string;
  hint?: string;
  className?: string;
}) {
  const id = useId();
  const [dragging, setDragging] = useState(false);

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file && !disabled) onFile(file);
  }

  return (
    <label
      htmlFor={id}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={cn(
        "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-8 text-center transition-colors hover:bg-muted/50 has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
        dragging && "border-primary bg-primary/5",
        disabled && "pointer-events-none opacity-50",
        className,
      )}
    >
      <FileUpIcon className="size-8 text-muted-foreground" />
      <span className="font-medium">{title}</span>
      <span className="text-sm text-muted-foreground">{hint}</span>
      <input
        id={id}
        type="file"
        accept={ACCEPT_ATTRIBUTE}
        className="sr-only"
        disabled={disabled}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = ""; // Allow choosing the same file again.
          if (file) onFile(file);
        }}
      />
    </label>
  );
}

/** Progress, duplicate warning, or error for the current upload. */
export function UploadStatus({
  state,
  onConfirm,
  onCancel,
}: {
  state: UploadState;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  switch (state.step) {
    case "idle":
      return null;
    case "checking":
    case "saving":
      return (
        <div className="flex items-center gap-2 text-sm" role="status">
          <Loader2Icon className="size-4 animate-spin" />
          {state.step === "checking" ? `Checking ${state.fileName}…` : `Saving ${state.fileName}…`}
        </div>
      );
    case "uploading":
      return (
        <div className="flex flex-col gap-2" role="status">
          <div className="flex justify-between text-sm">
            <span className="truncate">Uploading {state.fileName}</span>
            <span className="tabular-nums">{state.progress}%</span>
          </div>
          <Progress value={state.progress} aria-label="Upload progress" />
        </div>
      );
    case "duplicates":
      return (
        <Alert className="border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200">
          <TriangleAlertIcon />
          <AlertTitle>This file was already uploaded</AlertTitle>
          <AlertDescription className="flex flex-col gap-3 text-amber-900 dark:text-amber-200">
            <ul className="list-disc pl-5">
              {state.duplicates.map((doc) => (
                <li key={doc.id}>
                  <a href={api.documents.fileUrl(doc.id)} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                    {doc.title}
                  </a>{" "}
                  · {DOC_TYPE_LABELS[doc.doc_type]} · {formatDateTime(doc.created_at)}
                  {doc.links.length > 0 && ` · ${doc.links.join(", ")}`}
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              <Button size="sm" onClick={onConfirm}>
                Upload anyway
              </Button>
              <Button size="sm" variant="outline" onClick={onCancel}>
                Cancel
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      );
    case "error":
      return (
        <Alert variant="destructive">
          <AlertDescription className="flex items-center justify-between gap-2">
            {state.message}
            <Button size="sm" variant="outline" onClick={onCancel}>
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      );
  }
}
