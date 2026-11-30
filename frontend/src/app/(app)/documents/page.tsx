"use client";

import { useId, useState } from "react";

import { PageHeader } from "@/components/app-shell";
import { ALL_DOC_TYPES, DocumentsPanel } from "@/components/documents/documents-panel";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { DocType } from "@/lib/api/types";
import { RequirePermission } from "@/lib/auth";
import { DOC_TYPE_LABELS } from "@/lib/documents";

const ALL = "all";

function DocumentsScreen() {
  const unlinkedId = useId();
  const [docType, setDocType] = useState<string>(ALL);
  const [unlinked, setUnlinked] = useState(false);

  return (
    <>
      <PageHeader
        title="Documents"
        description="Every document in your organization. Uploads here are organization-level (e.g. W-9, insurance) until attached."
      />
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <Select value={docType} onValueChange={setDocType}>
          <SelectTrigger className="w-56" aria-label="Filter by type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All types</SelectItem>
            {Object.entries(DOC_TYPE_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-2">
          <Checkbox id={unlinkedId} checked={unlinked} onCheckedChange={(value) => setUnlinked(value === true)} />
          <Label htmlFor={unlinkedId}>Not attached to anything</Label>
        </div>
      </div>
      <Card>
        <CardContent>
          <DocumentsPanel
            filters={{ doc_type: docType === ALL ? undefined : (docType as DocType), unlinked }}
            target={null}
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
    <RequirePermission permission="documents.view_all">
      <DocumentsScreen />
    </RequirePermission>
  );
}
