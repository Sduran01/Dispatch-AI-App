"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { PageHeader } from "@/components/app-shell";
import { ALL_DOC_TYPES, DocumentsPanel } from "@/components/documents/documents-panel";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { AttachedTo, DocType } from "@/lib/api/types";
import { RequirePermission, useCan } from "@/lib/auth";
import * as api from "@/lib/api/endpoints";
import { DOC_TYPE_LABELS } from "@/lib/documents";
import { queries } from "@/lib/queries";

const ANY = "any";

const ATTACHED_TO: { value: AttachedTo | typeof ANY; label: string }[] = [
  { value: ANY, label: "Attached to anything" },
  { value: "load", label: "Attached to loads" },
  { value: "driver", label: "Attached to drivers" },
  { value: "truck", label: "Attached to trucks" },
  { value: "none", label: "Not attached" },
];

const KIND_LABELS = { load: "All loads", driver: "All drivers", truck: "All trucks" } as const;

/** Records of one kind, for picking a specific load, driver, or truck. */
function useRecords(kind: "load" | "driver" | "truck" | null, enabled: boolean) {
  const loads = useQuery({
    queryKey: ["loads", "pick-list"],
    queryFn: () => api.loads.list({}, { limit: 200, offset: 0 }),
    enabled: enabled && kind === "load",
  });
  const drivers = useQuery({ ...queries.drivers("all"), enabled: enabled && kind === "driver" });
  const trucks = useQuery({ ...queries.trucks("all"), enabled: enabled && kind === "truck" });
  if (kind === "load") {
    return (loads.data?.items ?? []).map((load) => ({ value: String(load.id), label: `Load ${load.load_number}` }));
  }
  if (kind === "driver") {
    return (drivers.data ?? []).map((driver) => ({ value: String(driver.id), label: driver.full_name }));
  }
  if (kind === "truck") {
    return (trucks.data ?? []).map((truck) => ({ value: String(truck.id), label: `Unit ${truck.unit_number}` }));
  }
  return [];
}

function DocumentsScreen() {
  const can = useCan();
  const manager = can("documents.manage");
  const [docType, setDocType] = useState<string>(ANY);
  const [attachedTo, setAttachedTo] = useState<string>(ANY);
  const [record, setRecord] = useState<string>(ANY);
  const kind = attachedTo === "load" || attachedTo === "driver" || attachedTo === "truck" ? attachedTo : null;
  // Picking a specific record needs the list of records (dispatchers only).
  const records = useRecords(kind, manager);

  return (
    <>
      <PageHeader
        title="Documents"
        description={
          manager
            ? "Every document in your organization. Attach documents to loads, drivers, and trucks, or delete them, here."
            : "Documents you uploaded and documents on your loads. Delete your own uploads here."
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select value={docType} onValueChange={setDocType}>
          <SelectTrigger className="w-56" aria-label="Filter by type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>All types</SelectItem>
            {Object.entries(DOC_TYPE_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={attachedTo}
          onValueChange={(value) => {
            setAttachedTo(value);
            setRecord(ANY);
          }}
        >
          <SelectTrigger className="w-56" aria-label="Filter by what it's attached to">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ATTACHED_TO.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {kind && manager && (
          <Select value={record} onValueChange={setRecord}>
            <SelectTrigger className="w-56" aria-label={`Filter by ${kind}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>{KIND_LABELS[kind]}</SelectItem>
              {records.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      <Card>
        <CardContent>
          <DocumentsPanel
            filters={{
              doc_type: docType === ANY ? undefined : (docType as DocType),
              attached_to: attachedTo === ANY ? undefined : (attachedTo as AttachedTo),
              ...(kind && record !== ANY ? { [`${kind}_id`]: Number(record) } : {}),
            }}
            target={null}
            // Organization-level uploads (W-9, insurance) are for dispatchers; drivers
            // upload from their loads and profile.
            canUpload={manager}
            docTypes={["w9", "insurance", ...ALL_DOC_TYPES.filter((t) => t !== "w9" && t !== "insurance")]}
            emptyText="No documents match."
          />
        </CardContent>
      </Card>
    </>
  );
}

export default function DocumentsPage() {
  return (
    <RequirePermission permission="documents.upload">
      <DocumentsScreen />
    </RequirePermission>
  );
}
