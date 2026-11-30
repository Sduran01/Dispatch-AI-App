"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import {
  useFieldArray,
  useForm,
  useWatch,
  type Control,
  type FieldErrors,
  type UseFormRegister,
  type UseFormSetValue,
} from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";

import { FormError, TextField } from "@/components/form";
import { NONE, SelectField } from "@/components/management";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import * as api from "@/lib/api/endpoints";
import type { Load } from "@/lib/api/types";
import { useCan } from "@/lib/auth";
import { applyServerErrors } from "@/lib/forms";
import { EQUIPMENT_OPTIONS } from "@/lib/labels";
import { ACTIVE_STATUSES, STATUS_LABELS } from "@/lib/loads";
import { queries } from "@/lib/queries";
import { STATE_TIME_ZONES, US_TIME_ZONES } from "@/lib/timezones";

import { emptyStop, loadDefaults, loadSchema, type LoadFormValues, type StopFormValues } from "./load-schema";

type Output = z.output<typeof loadSchema>;
const FORM_FIELDS = Object.keys(loadDefaults());

function timeZoneOptions(current: string) {
  const options: { value: string; label: string }[] = US_TIME_ZONES.map((zone) => ({
    value: zone.value,
    label: `${zone.label} (${zone.value})`,
  }));
  if (current !== NONE && !options.some((option) => option.value === current)) {
    options.push({ value: current, label: current });
  }
  return options;
}

function StopCard({
  index,
  count,
  control,
  register,
  setValue,
  errors,
  onMove,
  onRemove,
}: {
  index: number;
  count: number;
  control: Control<LoadFormValues, unknown, Output>;
  register: UseFormRegister<LoadFormValues>;
  setValue: UseFormSetValue<LoadFormValues>;
  errors: FieldErrors<LoadFormValues>;
  onMove: (to: number) => void;
  onRemove: () => void;
}) {
  const stop = useWatch({ control, name: `stops.${index}` });
  const stopErrors = errors.stops?.[index];
  const name = <F extends keyof StopFormValues>(field: F) => `stops.${index}.${field}` as const;
  const label = `Stop ${index + 1}`;

  return (
    <fieldset className="rounded-lg border bg-background p-4" aria-label={label}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <legend className="font-medium">
          {label} · {stop.stop_type === "pickup" ? "Pickup" : "Delivery"}
        </legend>
        <div className="flex gap-1">
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => onMove(index - 1)}>
            <ArrowUpIcon />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${label} down`} disabled={index === count - 1} onClick={() => onMove(index + 1)}>
            <ArrowDownIcon />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${label}`} disabled={count <= 2} onClick={onRemove}>
            <Trash2Icon />
          </Button>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          control={control}
          name={name("stop_type")}
          label="Type"
          options={[
            { value: "pickup", label: "Pickup" },
            { value: "delivery", label: "Delivery" },
          ]}
        />
        <TextField label="Facility (optional)" error={stopErrors?.facility_name?.message} {...register(name("facility_name"))} />
        <div className="sm:col-span-2">
          <TextField label="Address" error={stopErrors?.address?.message} {...register(name("address"))} />
        </div>
        <TextField label="City" error={stopErrors?.city?.message} {...register(name("city"))} />
        <div className="grid grid-cols-2 gap-4">
          <TextField
            label="State"
            maxLength={2}
            className="uppercase"
            error={stopErrors?.state?.message}
            {...register(name("state"), {
              onChange: (event) => {
                // Fill in the state's usual time zone unless one was chosen.
                const zone = STATE_TIME_ZONES[String(event.target.value).trim().toUpperCase()];
                const current = stop.timezone;
                const previousDefault = STATE_TIME_ZONES[stop.state.trim().toUpperCase()];
                if (zone && (current === NONE || current === previousDefault)) {
                  setValue(name("timezone"), zone, { shouldDirty: true });
                }
              },
            })}
          />
          <TextField label="ZIP (optional)" error={stopErrors?.zip?.message} {...register(name("zip"))} />
        </div>
        <SelectField
          control={control}
          name={name("timezone")}
          label="Time zone"
          noneLabel="Not set"
          options={timeZoneOptions(stop.timezone)}
        />
        <TextField label="Reference # (optional)" error={stopErrors?.reference?.message} {...register(name("reference"))} />
        <TextField
          label="Appointment / window start"
          type="datetime-local"
          description="Facility local time."
          error={stopErrors?.window_start?.message}
          {...register(name("window_start"))}
        />
        <TextField
          label="Window end (optional)"
          type="datetime-local"
          error={stopErrors?.window_end?.message}
          {...register(name("window_end"))}
        />
      </div>
      {stopErrors?.timezone?.message && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {stopErrors.timezone.message}
        </p>
      )}
    </fieldset>
  );
}

function WarningAlert({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Alert className="border-amber-300 bg-amber-50 text-amber-950">
      <TriangleAlertIcon />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="text-amber-900">{children}</AlertDescription>
    </Alert>
  );
}

/** Same load number in the organization: likely a duplicate when the broker also matches. */
function DuplicateWarning({ loadNumber, brokerName, loadId }: { loadNumber: string; brokerName: string; loadId?: number }) {
  const { data } = useQuery(queries.loadMatches({ load_number: loadNumber }, loadNumber.length > 0));
  const matches = (data?.items ?? []).filter((load) => load.id !== loadId);
  if (!matches.length) return null;
  const sameBroker = matches.filter(
    (load) => brokerName && load.broker_name?.toLowerCase() === brokerName.trim().toLowerCase(),
  );
  return (
    <WarningAlert title={sameBroker.length ? "Possible duplicate load" : "Load number already used"}>
      <p>
        {sameBroker.length
          ? `You already have load ${loadNumber} from ${sameBroker[0].broker_name}.`
          : `Load ${loadNumber} already exists from another broker. You can still save.`}
      </p>
      <ul className="mt-1 list-disc pl-5">
        {matches.map((load) => (
          <li key={load.id}>
            <Link href={`/loads/${load.id}`} target="_blank" className="underline underline-offset-4">
              {load.broker_name ?? "No broker"} · {STATUS_LABELS[load.status]}
              {load.first_pickup ? ` · ${load.first_pickup.city}, ${load.first_pickup.state}` : ""}
            </Link>
          </li>
        ))}
      </ul>
    </WarningAlert>
  );
}

/** Drivers can be booked on several loads; warn so it is a conscious choice. */
function OverlapWarning({ driverId, loadId }: { driverId: number; loadId?: number }) {
  const { data } = useQuery(queries.loadMatches({ driver_id: driverId, status: ACTIVE_STATUSES }, true));
  const others = (data?.items ?? []).filter((load) => load.id !== loadId);
  if (!others.length) return null;
  const name = others[0].driver?.full_name ?? "This driver";
  return (
    <WarningAlert title="Driver already booked">
      {name} already has {others.length} active {others.length === 1 ? "load" : "loads"}:{" "}
      {others.map((load) => load.load_number).join(", ")}.
    </WarningAlert>
  );
}

export function LoadForm({ load }: { load?: Load }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const can = useCan();
  const notesId = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const [checkedNumber, setCheckedNumber] = useState(load?.load_number ?? "");
  const form = useForm<LoadFormValues, unknown, Output>({
    resolver: zodResolver(loadSchema),
    defaultValues: loadDefaults(load),
  });
  const { errors, isSubmitting } = form.formState;
  const stops = useFieldArray({ control: form.control, name: "stops" });
  const [driverId, brokerName, loadNumber] = useWatch({
    control: form.control,
    name: ["driver_id", "broker_name", "load_number"],
  });
  const drivers = useQuery(queries.drivers("active"));
  const trucks = useQuery(queries.trucks("active"));

  const driverOptions = (drivers.data ?? []).map((driver) => ({ value: String(driver.id), label: driver.full_name }));
  if (load?.driver && !driverOptions.some((option) => option.value === String(load.driver!.id))) {
    driverOptions.push({ value: String(load.driver.id), label: `${load.driver.full_name} (inactive)` });
  }
  const truckOptions = (trucks.data ?? []).map((truck) => ({ value: String(truck.id), label: `Unit ${truck.unit_number}` }));
  if (load?.truck && !truckOptions.some((option) => option.value === String(load.truck!.id))) {
    truckOptions.push({ value: String(load.truck.id), label: `Unit ${load.truck.unit_number} (inactive)` });
  }

  function onDriverChange(value: string) {
    // Pre-select the driver's current truck when no truck is chosen yet.
    const driver = drivers.data?.find((d) => String(d.id) === value);
    if (driver?.current_truck && form.getValues("truck_id") === NONE) {
      form.setValue("truck_id", String(driver.current_truck.id), { shouldDirty: true });
    }
  }

  async function submit(values: Output) {
    setFormError(null);
    try {
      const saved = load ? await api.loads.update(load.id, values) : await api.loads.create(values);
      await queryClient.invalidateQueries({ queryKey: ["loads"] });
      toast.success(load ? `Load ${saved.load_number} updated.` : `Load ${saved.load_number} created.`);
      router.push(`/loads/${saved.id}`);
    } catch (error) {
      setFormError(
        applyServerErrors(
          error,
          form.setError,
          {
            broker_identifier_conflict: "broker_mc",
            driver_not_assignable: "driver_id",
            truck_not_assignable: "truck_id",
          },
          FORM_FIELDS,
        ),
      );
    }
  }

  const stopsError = errors.stops?.root?.message ?? errors.stops?.message;

  return (
    <form onSubmit={form.handleSubmit(submit)} noValidate className="flex flex-col gap-6">
      <FormError message={formError} />

      <Card>
        <CardHeader>
          <CardTitle>Load</CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Load number"
                error={errors.load_number?.message}
                {...form.register("load_number", { onBlur: (event) => setCheckedNumber(event.target.value.trim()) })}
              />
              <TextField label="Rate (USD, optional)" inputMode="decimal" error={errors.rate?.message} {...form.register("rate")} />
              <TextField label="Commodity (optional)" error={errors.commodity?.message} {...form.register("commodity")} />
              <TextField label="Weight, lbs (optional)" inputMode="numeric" error={errors.weight_lbs?.message} {...form.register("weight_lbs")} />
              <SelectField control={form.control} name="equipment_type" label="Equipment" noneLabel="Not set" options={EQUIPMENT_OPTIONS} />
            </div>
            {checkedNumber && checkedNumber === loadNumber.trim() && (
              <DuplicateWarning loadNumber={checkedNumber} brokerName={brokerName} loadId={load?.id} />
            )}
            <Field data-invalid={errors.notes ? true : undefined}>
              <FieldLabel htmlFor={notesId}>Notes (optional)</FieldLabel>
              <Textarea id={notesId} rows={3} {...form.register("notes")} />
              {errors.notes && <FieldError>{errors.notes.message}</FieldError>}
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Broker</CardTitle>
          <CardDescription>
            Optional. Matched by MC or DOT number; a new broker is added if neither is known.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-3">
            <TextField label="Broker name" error={errors.broker_name?.message} {...form.register("broker_name")} />
            <TextField label="MC number" inputMode="numeric" error={errors.broker_mc?.message} {...form.register("broker_mc")} />
            <TextField label="DOT number" inputMode="numeric" error={errors.broker_dot?.message} {...form.register("broker_dot")} />
            <TextField label="Contact name" error={errors.broker_contact_name?.message} {...form.register("broker_contact_name")} />
            <TextField label="Contact phone" type="tel" error={errors.broker_contact_phone?.message} {...form.register("broker_contact_phone")} />
            <TextField label="Contact email" type="email" error={errors.broker_contact_email?.message} {...form.register("broker_contact_email")} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Stops</CardTitle>
          <CardDescription>In route order. Times are the facility&apos;s local time.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {stopsError && (
            <p role="alert" className="text-sm text-destructive">
              {stopsError}
            </p>
          )}
          {stops.fields.map((field, index) => (
            <StopCard
              key={field.id}
              index={index}
              count={stops.fields.length}
              control={form.control}
              register={form.register}
              setValue={form.setValue}
              errors={errors}
              onMove={(to) => stops.move(index, to)}
              onRemove={() => stops.remove(index)}
            />
          ))}
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => stops.append(emptyStop("pickup"))} disabled={stops.fields.length >= 20}>
              <PlusIcon /> Add pickup
            </Button>
            <Button type="button" variant="outline" onClick={() => stops.append(emptyStop("delivery"))} disabled={stops.fields.length >= 20}>
              <PlusIcon /> Add delivery
            </Button>
          </div>
        </CardContent>
      </Card>

      {can("loads.assign") && (
        <Card>
          <CardHeader>
            <CardTitle>Assignment</CardTitle>
            <CardDescription>Required before the load is dispatched.</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <div className="grid gap-4 sm:grid-cols-2">
                <SelectField
                  control={form.control}
                  name="driver_id"
                  label="Driver"
                  noneLabel="Unassigned"
                  options={driverOptions}
                  onValueChange={onDriverChange}
                />
                <SelectField control={form.control} name="truck_id" label="Truck" noneLabel="Unassigned" options={truckOptions} />
              </div>
              {driverId !== NONE && String(load?.driver?.id) !== driverId && (
                <OverlapWarning driverId={Number(driverId)} loadId={load?.id} />
              )}
            </FieldGroup>
          </CardContent>
        </Card>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Saving…" : load ? "Save changes" : "Create load"}
        </Button>
      </div>
    </form>
  );
}
