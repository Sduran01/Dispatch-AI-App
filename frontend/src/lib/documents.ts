// Document labels and the browser side of the upload flow (docs/api-design.md §4.6):
// 1. prepareUpload: check type and size, hash the file, ask the API for a presigned
//    POST (the response also lists duplicates).
// 2. sendToStorage: upload straight to storage, reporting progress.
// 3. api.documents.finalize: the API verifies the stored file and saves the document.
import * as api from "@/lib/api/endpoints";
import type { DocType, Document, LinkTarget, UploadResponse } from "@/lib/api/types";

export const DOC_TYPE_LABELS: Record<DocType, string> = {
  rate_confirmation: "Rate confirmation",
  bol: "Bill of lading (BOL)",
  pod: "Proof of delivery (POD)",
  invoice: "Invoice",
  lumper_receipt: "Lumper receipt",
  w9: "W-9",
  insurance: "Insurance",
  registration: "Registration",
  cdl: "CDL",
  other: "Other",
};

/** Light tag colors per document type (same family as the pickup/delivery cards). */
export const DOC_TYPE_STYLES: Record<DocType, string> = {
  rate_confirmation: "bg-indigo-50 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-300 ring-indigo-200 dark:ring-indigo-800",
  bol: "bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 ring-teal-200 dark:ring-teal-800",
  pod: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 ring-emerald-200 dark:ring-emerald-800",
  invoice: "bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 ring-rose-200 dark:ring-rose-800",
  lumper_receipt: "bg-orange-50 dark:bg-orange-950/40 text-orange-800 dark:text-orange-300 ring-orange-200 dark:ring-orange-800",
  w9: "bg-slate-100 dark:bg-slate-900/40 text-slate-700 dark:text-slate-300 ring-slate-200 dark:ring-slate-800",
  insurance: "bg-cyan-50 dark:bg-cyan-950/40 text-cyan-800 dark:text-cyan-300 ring-cyan-200 dark:ring-cyan-800",
  registration: "bg-lime-50 dark:bg-lime-950/40 text-lime-800 dark:text-lime-300 ring-lime-200 dark:ring-lime-800",
  cdl: "bg-fuchsia-50 dark:bg-fuchsia-950/40 text-fuchsia-800 dark:text-fuchsia-300 ring-fuchsia-200 dark:ring-fuchsia-800",
  other: "bg-zinc-100 dark:bg-zinc-900/40 text-zinc-700 dark:text-zinc-300 ring-zinc-200 dark:ring-zinc-800",
};

export type LinkKind = "load" | "driver" | "truck";

/** Light tag colors per kind of record a document is attached to. */
export const LINK_STYLES: Record<LinkKind, string> = {
  load: "bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300 ring-sky-200 dark:ring-sky-800",
  driver: "bg-violet-50 dark:bg-violet-950/40 text-violet-800 dark:text-violet-300 ring-violet-200 dark:ring-violet-800",
  truck: "bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 ring-amber-200 dark:ring-amber-800",
};

export function linkKind(link: { load_id: number | null; driver_id: number | null }): LinkKind {
  if (link.load_id !== null) return "load";
  if (link.driver_id !== null) return "driver";
  return "truck";
}

export const ACCEPTED_TYPES = {
  "application/pdf": ".pdf",
  "image/jpeg": ".jpg,.jpeg",
  "image/png": ".png",
} as const;
export type AcceptedType = keyof typeof ACCEPTED_TYPES;
export const ACCEPT_ATTRIBUTE = Object.entries(ACCEPTED_TYPES)
  .flatMap(([mime, extensions]) => [mime, extensions])
  .join(",");
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export class UploadError extends Error {}

/** A file checked, hashed, and approved for upload by the API. */
export type PreparedUpload = { file: File; mime: AcceptedType; upload: UploadResponse };

export function checkFile(file: File): AcceptedType {
  if (!(file.type in ACCEPTED_TYPES)) {
    throw new UploadError("Upload a PDF, JPEG, or PNG file.");
  }
  if (file.size === 0) throw new UploadError("The file is empty.");
  if (file.size > MAX_UPLOAD_BYTES) throw new UploadError("Files can be at most 25 MB.");
  return file.type as AcceptedType;
}

async function sha256(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function prepareUpload(file: File): Promise<PreparedUpload> {
  const mime = checkFile(file);
  const upload = await api.documents.startUpload({
    filename: file.name,
    mime_type: mime,
    size_bytes: file.size,
    sha256: await sha256(file),
  });
  return { file, mime, upload };
}

/** POST the file to storage with the presigned form; `onProgress` gets 0–100. */
export function sendToStorage(prepared: PreparedUpload, onProgress: (percent: number) => void): Promise<void> {
  const form = new FormData();
  for (const [key, value] of Object.entries(prepared.upload.fields)) form.append(key, value);
  form.append("file", prepared.file); // Must be the last field.

  // XMLHttpRequest, because fetch cannot report upload progress.
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", prepared.upload.url);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new UploadError("The upload was rejected by storage. Try again."));
    xhr.onerror = () => reject(new UploadError("The upload failed. Check your connection and try again."));
    xhr.send(form);
  });
}

export async function finishUpload(
  prepared: PreparedUpload,
  options: { docType: DocType; title?: string; links?: LinkTarget[] },
): Promise<Document> {
  return api.documents.finalize({
    upload_token: prepared.upload.upload_token,
    doc_type: options.docType,
    title: options.title || null,
    links: options.links ?? [],
  });
}

/** The driver a load is assigned to, whom its documents can be shared with. */
export type ShareTarget = { driverId: number; name: string };

/** Drivers never see rate confirmations, so they can't be shared with them
 * (backend: DISPATCHER_ONLY_DOC_TYPES). */
export const isShareable = (docType: DocType) => docType !== "rate_confirmation";
