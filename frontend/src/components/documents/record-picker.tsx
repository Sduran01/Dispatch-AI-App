"use client";

import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import * as api from "@/lib/api/endpoints";
import type { LinkTarget } from "@/lib/api/types";
import { linkKind } from "@/lib/documents";
import { queries } from "@/lib/queries";

export type TargetKind = "load" | "driver" | "truck";

/** A record a document can be attached to. */
export type PickedRecord = { kind: TargetKind; id: number; label: string };

/** "load:12": identifies a record across kinds. */
export function recordKey(kind: TargetKind, id: number) {
  return `${kind}:${id}`;
}

/** The record key of an existing link. */
export function linkRecordKey(link: { load_id: number | null; driver_id: number | null; truck_id: number | null }) {
  const kind = linkKind(link);
  return recordKey(kind, link[`${kind}_id`] as number);
}

export function toTarget(record: PickedRecord): LinkTarget {
  return { [`${record.kind}_id`]: record.id };
}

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
      id: load.id,
      label: `Load ${load.load_number}`,
      detail: load.broker_name,
    }));
  }
  if (kind === "driver") {
    return (driversQuery.data ?? []).map((driver) => ({ id: driver.id, label: driver.full_name, detail: null }));
  }
  return (trucksQuery.data ?? []).map((truck) => ({ id: truck.id, label: `Unit ${truck.unit_number}`, detail: null }));
}

/**
 * Choose a load, driver, or truck and press Attach. Records in `exclude` (keys from
 * `recordKey`) aren't offered, e.g. those the document is already attached to.
 */
export function RecordPicker({
  exclude,
  onAttach,
  disabled,
}: {
  exclude: Set<string>;
  onAttach: (record: PickedRecord) => void | Promise<void>;
  disabled?: boolean;
}) {
  const kindId = useId();
  const recordId = useId();
  const [kind, setKind] = useState<TargetKind>("load");
  const [value, setValue] = useState("");
  const options = useTargetOptions(kind).filter((option) => !exclude.has(recordKey(kind, option.id)));

  async function attach() {
    const option = options.find((candidate) => String(candidate.id) === value);
    if (!option) return;
    await onAttach({ kind, id: option.id, label: option.label });
    setValue("");
  }

  return (
    <div className="grid items-end gap-2 sm:grid-cols-[8rem_1fr_auto]">
      <Field>
        <FieldLabel htmlFor={kindId}>Attach to</FieldLabel>
        <Select
          value={kind}
          disabled={disabled}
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
        <FieldLabel htmlFor={recordId}>Record</FieldLabel>
        <Select value={value} onValueChange={setValue} disabled={disabled}>
          <SelectTrigger id={recordId} className="w-full">
            <SelectValue placeholder="Choose…" />
          </SelectTrigger>
          <SelectContent>
            {options.length === 0 ? (
              <div className="px-2 py-1.5 text-sm text-muted-foreground">Nothing to choose.</div>
            ) : (
              options.map((option) => (
                <SelectItem key={option.id} value={String(option.id)}>
                  {option.detail ? `${option.label} · ${option.detail}` : option.label}
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
      </Field>
      <Button variant="outline" onClick={attach} disabled={!value || disabled}>
        Attach
      </Button>
    </div>
  );
}
