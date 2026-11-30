"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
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
import type { Driver, DriverCreate } from "@/lib/api/types";
import { applyServerErrors } from "@/lib/forms";
import { queries } from "@/lib/queries";
import { optionalText, required } from "@/lib/validation";

const schema = z.object({
  full_name: required("Name"),
  phone: optionalText(40),
  cdl_number: optionalText(40),
  current_truck_id: z.string().transform((value) => (value === NONE ? null : Number(value))),
});

type FormInput = z.input<typeof schema>;

function defaults(driver?: Driver): FormInput {
  return {
    full_name: driver?.full_name ?? "",
    phone: driver?.phone ?? "",
    cdl_number: driver?.cdl_number ?? "",
    current_truck_id: driver?.current_truck ? String(driver.current_truck.id) : NONE,
  };
}

/** Create a driver record (no `driver`) or edit one. Only changed fields are sent on edit. */
export function DriverFormDialog({
  open,
  onOpenChange,
  driver,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  driver?: Driver;
  onSubmit: (values: Partial<DriverCreate>) => Promise<unknown>;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const trucks = useQuery({ ...queries.trucks("active"), enabled: open });
  const form = useForm<FormInput, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    values: defaults(driver),
  });
  const { errors, isSubmitting, dirtyFields } = form.formState;
  const inactive = driver !== undefined && !driver.is_active;

  async function submit(values: z.output<typeof schema>) {
    setFormError(null);
    const body = driver ? changedFields(values, dirtyFields) : values;
    try {
      if (Object.keys(body).length) await onSubmit(body);
      onOpenChange(false);
    } catch (error) {
      setFormError(
        applyServerErrors(error, form.setError, {
          truck_not_assignable: "current_truck_id",
          driver_inactive: "current_truck_id",
        }),
      );
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          form.reset(defaults(driver));
          setFormError(null);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <form onSubmit={form.handleSubmit(submit)} noValidate className="flex flex-col gap-6">
          <DialogHeader>
            <DialogTitle>{driver ? `Edit ${driver.full_name}` : "Add driver"}</DialogTitle>
            <DialogDescription>
              {driver
                ? "Changes here don't affect the driver's login details."
                : "Drivers get their own login by joining with your join code."}
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <FormError message={formError} />
            <TextField label="Name" error={errors.full_name?.message} {...form.register("full_name")} />
            <TextField label="Phone (optional)" type="tel" error={errors.phone?.message} {...form.register("phone")} />
            <TextField label="CDL number (optional)" error={errors.cdl_number?.message} {...form.register("cdl_number")} />
            <SelectField
              control={form.control}
              name="current_truck_id"
              label={inactive ? "Current truck (reactivate the driver to assign one)" : "Current truck"}
              noneLabel="No truck"
              disabled={inactive}
              options={(trucks.data ?? []).map((truck) => ({
                value: String(truck.id),
                label: `Unit ${truck.unit_number}`,
              }))}
            />
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Saving…" : driver ? "Save changes" : "Add driver"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
