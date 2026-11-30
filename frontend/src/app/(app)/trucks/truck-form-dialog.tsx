"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { FormError, TextField } from "@/components/form";
import { changedFields, NONE, SelectField } from "@/components/management";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldGroup } from "@/components/ui/field";
import type { EquipmentType, Truck, TruckCreate } from "@/lib/api/types";
import { applyServerErrors } from "@/lib/forms";
import { EQUIPMENT_OPTIONS } from "@/lib/labels";
import { optionalText, optionalVin, required } from "@/lib/validation";

const schema = z.object({
  unit_number: required("Unit number", 50),
  vin: optionalVin,
  plate: optionalText(20),
  equipment_type: z
    .string()
    .transform((value) => (value === NONE ? null : (value as EquipmentType))),
});

type FormInput = z.input<typeof schema>;

function defaults(truck?: Truck): FormInput {
  return {
    unit_number: truck?.unit_number ?? "",
    vin: truck?.vin ?? "",
    plate: truck?.plate ?? "",
    equipment_type: truck?.equipment_type ?? NONE,
  };
}

/** Create a truck (no `truck`) or edit one. Only changed fields are sent on edit. */
export function TruckFormDialog({
  open,
  onOpenChange,
  truck,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  truck?: Truck;
  onSubmit: (values: Partial<TruckCreate>) => Promise<unknown>;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<FormInput, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    values: defaults(truck),
  });
  const { errors, isSubmitting, dirtyFields } = form.formState;

  async function submit(values: z.output<typeof schema>) {
    setFormError(null);
    const body = truck ? changedFields(values, dirtyFields) : values;
    try {
      if (Object.keys(body).length) await onSubmit(body);
      onOpenChange(false);
    } catch (error) {
      setFormError(applyServerErrors(error, form.setError, { unit_number_taken: "unit_number" }));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          form.reset(defaults(truck));
          setFormError(null);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <form onSubmit={form.handleSubmit(submit)} noValidate className="flex flex-col gap-6">
          <DialogHeader>
            <DialogTitle>{truck ? `Edit truck ${truck.unit_number}` : "Add truck"}</DialogTitle>
            <DialogDescription>Unit numbers must be unique in your fleet.</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <FormError message={formError} />
            <TextField label="Unit number" error={errors.unit_number?.message} {...form.register("unit_number")} />
            <TextField
              label="VIN (optional)"
              className="font-mono uppercase"
              autoCapitalize="characters"
              error={errors.vin?.message}
              {...form.register("vin")}
            />
            <TextField label="Plate (optional)" error={errors.plate?.message} {...form.register("plate")} />
            <SelectField
              control={form.control}
              name="equipment_type"
              label="Equipment"
              noneLabel="Not set"
              options={EQUIPMENT_OPTIONS}
            />
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Saving…" : truck ? "Save changes" : "Add truck"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
