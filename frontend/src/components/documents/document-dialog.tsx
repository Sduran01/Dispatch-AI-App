"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLinkIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/components/management";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import * as api from "@/lib/api/endpoints";
import type { DocType, Document, LinkTarget } from "@/lib/api/types";
import { DOC_TYPE_LABELS, formatBytes } from "@/lib/documents";
import { formatDateTime } from "@/lib/labels";
import { queries } from "@/lib/queries";

type TargetKind = "load" | "driver" | "truck";

function useTargetOptions(kind: TargetKind) {
  const loadsQuery = useQuery({
    queryKey: ["loads", "pick-list"],
    queryFn: () => api.loads.list({}, { limit: 200, offset: 0 }),
    enabled: kind === "load",
  });
  const driversQuery = useQuery({ ...queries.drivers("active"), enabled: kind === "driver" });
  const trucksQuery = useQuery({ ...queries.trucks("active"), enabled: kind === "truck" });
  if (kind === "load") {
    return (loadsQuery.data?.items ?? []).map((load) => ({
      value: String(load.id),
      label: `Load ${load.load_number}${load.broker_name ? ` · ${load.broker_name}` : ""}`,
    }));
  }
  if (kind === "driver") {
    return (driversQuery.data ?? []).map((driver) => ({ value: String(driver.id), label: driver.full_name }));
  }
  return (trucksQuery.data ?? []).map((truck) => ({ value: String(truck.id), label: `Unit ${truck.unit_number}` }));
}

function AddLink({ document }: { document: Document }) {
  const queryClient = useQueryClient();
  const kindId = useId();
  const targetId = useId();
  const [kind, setKind] = useState<TargetKind>("load");
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  // Records the document is already attached to aren't offered again.
  const attached = new Set(document.links.map((link) => String(link[`${kind}_id`] ?? "")));
  const options = useTargetOptions(kind).filter((option) => !attached.has(option.value));

  async function add() {
    const target: LinkTarget = { [`${kind}_id`]: Number(value) };
    setPending(true);
    try {
      await api.documents.addLink(document.id, target);
      await queryClient.invalidateQueries({ queryKey: ["documents"] });
      setValue("");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid items-end gap-2 sm:grid-cols-[8rem_1fr_auto]">
      <Field>
        <FieldLabel htmlFor={kindId}>Attach to</FieldLabel>
        <Select
          value={kind}
          onValueChange={(next) => {
            setKind(next as TargetKind);
            setValue("");
          }}
        >
          <SelectTrigger id={kindId} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="load">Load</SelectItem>
            <SelectItem value="driver">Driver</SelectItem>
            <SelectItem value="truck">Truck</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <Field>
        <FieldLabel htmlFor={targetId}>Record</FieldLabel>
        <Select value={value} onValueChange={setValue}>
          <SelectTrigger id={targetId} className="w-full">
            <SelectValue placeholder="Choose…" />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Button onClick={add} disabled={!value || pending}>
        Attach
      </Button>
    </div>
  );
}

function DocumentDetails({ document, canLink }: { document: Document; canLink: boolean }) {
  const queryClient = useQueryClient();
  const titleId = useId();
  const typeId = useId();
  const [title, setTitle] = useState(document.title);
  const [docType, setDocType] = useState<DocType>(document.doc_type);
  const changed = title.trim() !== document.title || docType !== document.doc_type;

  async function save() {
    try {
      await api.documents.update(document.id, { title: title.trim(), doc_type: docType });
      await queryClient.invalidateQueries({ queryKey: ["documents"] });
      toast.success("Document updated.");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  async function unlink(linkId: number) {
    try {
      await api.documents.removeLink(document.id, linkId);
      await queryClient.invalidateQueries({ queryKey: ["documents"] });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">
        {document.original_filename} · {formatBytes(document.size_bytes)} · uploaded by{" "}
        {document.uploaded_by.full_name} on {formatDateTime(document.created_at)} ·{" "}
        <a href={api.documents.fileUrl(document.id)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4">
          Open <ExternalLinkIcon className="size-3" />
        </a>
      </p>
      <div className="grid items-end gap-2 sm:grid-cols-[1fr_12rem_auto]">
        <Field>
          <FieldLabel htmlFor={titleId}>Title</FieldLabel>
          <Input id={titleId} value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor={typeId}>Type</FieldLabel>
          <Select value={docType} onValueChange={(value) => setDocType(value as DocType)}>
            <SelectTrigger id={typeId} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(DOC_TYPE_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Button onClick={save} disabled={!changed || !title.trim()}>
          Save
        </Button>
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">Attached to</span>
        {document.links.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing yet: this is an organization-level document.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {document.links.map((link) => (
              <li key={link.id} className="flex items-center gap-1 rounded-md border bg-muted/40 py-0.5 pr-1 pl-2 text-sm">
                {link.label}
                {canLink && (
                  <Button variant="ghost" size="icon-xs" aria-label={`Detach from ${link.label}`} onClick={() => unlink(link.id)}>
                    <XIcon />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {canLink ? (
        <AddLink document={document} />
      ) : (
        <p className="text-sm text-muted-foreground">
          To attach it to other loads, drivers, or trucks, use{" "}
          <Link href="/documents" className="underline underline-offset-4">
            Documents
          </Link>
          .
        </p>
      )}
    </div>
  );
}

/**
 * Manage one document (documents.manage): rename and change type everywhere; attach to
 * and detach from other records only on the Documents page (`canLink`).
 */
export function DocumentDialog({
  documentId,
  onOpenChange,
  canLink,
}: {
  documentId: number | null;
  onOpenChange: (open: boolean) => void;
  canLink: boolean;
}) {
  const { data, isPending, error } = useQuery({
    ...queries.document(documentId ?? 0),
    enabled: documentId !== null,
  });

  return (
    <Dialog open={documentId !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{data?.title ?? "Document"}</DialogTitle>
          <DialogDescription>
            {canLink ? "Rename it, change its type, or attach it to loads, drivers, and trucks." : "Rename it or change its type."}
          </DialogDescription>
        </DialogHeader>
        {isPending ? (
          <Skeleton className="h-40 w-full" />
        ) : error ? (
          <p className="text-sm text-destructive">{errorMessage(error)}</p>
        ) : (
          <DocumentDetails key={`${data.id}-${data.updated_at}`} document={data} canLink={canLink} />
        )}
      </DialogContent>
    </Dialog>
  );
}
