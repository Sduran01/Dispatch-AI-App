"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { isApiError } from "@/lib/api/client";
import type { DocType, Document, DocumentRef, LinkTarget } from "@/lib/api/types";
import { finishUpload, prepareUpload, sendToStorage, UploadError, type PreparedUpload } from "@/lib/documents";

export type UploadState =
  | { step: "idle" }
  | { step: "checking"; fileName: string }
  | { step: "duplicates"; fileName: string; duplicates: DocumentRef[] }
  | { step: "uploading"; fileName: string; progress: number }
  | { step: "saving"; fileName: string }
  | { step: "error"; message: string };

function message(error: unknown): string {
  if (error instanceof UploadError || isApiError(error)) return error.message;
  return "The upload failed. Check your connection and try again.";
}

/**
 * Runs the upload steps for one file: check and hash → (duplicate warning) →
 * upload with progress → save. `onDone` gets the saved document.
 */
export function useDocumentUpload(
  options: { docType: DocType; title?: string; links?: LinkTarget[] },
  onDone: (document: Document) => void,
) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<UploadState>({ step: "idle" });
  const prepared = useRef<PreparedUpload | null>(null);

  async function send(upload: PreparedUpload) {
    try {
      setState({ step: "uploading", fileName: upload.file.name, progress: 0 });
      await sendToStorage(upload, (progress) =>
        setState({ step: "uploading", fileName: upload.file.name, progress }),
      );
      setState({ step: "saving", fileName: upload.file.name });
      const document = await finishUpload(upload, options);
      await queryClient.invalidateQueries({ queryKey: ["documents"] });
      setState({ step: "idle" });
      onDone(document);
    } catch (error) {
      setState({ step: "error", message: message(error) });
    }
  }

  async function start(file: File) {
    setState({ step: "checking", fileName: file.name });
    try {
      const upload = await prepareUpload(file);
      prepared.current = upload;
      if (upload.upload.duplicates.length) {
        setState({ step: "duplicates", fileName: file.name, duplicates: upload.upload.duplicates });
      } else {
        await send(upload);
      }
    } catch (error) {
      setState({ step: "error", message: message(error) });
    }
  }

  return {
    state,
    start,
    /** Upload despite the duplicate warning. */
    confirm: () => prepared.current && send(prepared.current),
    reset: () => {
      prepared.current = null;
      setState({ step: "idle" });
    },
    busy: state.step === "checking" || state.step === "uploading" || state.step === "saving",
  };
}
