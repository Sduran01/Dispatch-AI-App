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
  rate_confirmation: "bg-indigo-50 text-indigo-800 ring-indigo-200",
  bol: "bg-teal-50 text-teal-800 ring-teal-200",
  pod: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  invoice: "bg-rose-50 text-rose-800 ring-rose-200",
  lumper_receipt: "bg-orange-50 text-orange-800 ring-orange-200",
  w9: "bg-slate-100 text-slate-700 ring-slate-200",
  insurance: "bg-cyan-50 text-cyan-800 ring-cyan-200",
  registration: "bg-lime-50 text-lime-800 ring-lime-200",
  cdl: "bg-fuchsia-50 text-fuchsia-800 ring-fuchsia-200",
  other: "bg-zinc-100 text-zinc-700 ring-zinc-200",
};

export type LinkKind = "load" | "driver" | "truck";

/** Light tag colors per kind of record a document is attached to. */
export const LINK_STYLES: Record<LinkKind, string> = {
  load: "bg-sky-50 text-sky-800 ring-sky-200",
  driver: "bg-violet-50 text-violet-800 ring-violet-200",
  truck: "bg-amber-50 text-amber-800 ring-amber-200",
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
