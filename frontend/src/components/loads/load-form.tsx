"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownIcon,
  ArrowDownToLineIcon,
  ArrowUpFromLineIcon,
  ArrowUpIcon,
  PlusIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from "lucide-react";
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
import { cn } from "@/lib/utils";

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

const STOP_STYLES = {
  pickup: {
    label: "Pickup",
    facility: "Shipper",
    Icon: ArrowUpFromLineIcon,
    card: "border-l-blue-500 bg-blue-50/40",
    marker: "bg-blue-500 text-white",
    text: "text-blue-700",
  },
  delivery: {
    label: "Delivery",
    facility: "Receiver",
    Icon: ArrowDownToLineIcon,
    card: "border-l-emerald-500 bg-emerald-50/40",
    marker: "bg-emerald-600 text-white",
    text: "text-emerald-700",
  },
} as const;

/**
 * One stop in the route: color-coded by type (blue pickup, green delivery), with a
 * Pickup/Delivery toggle and type-specific labels, so the stop type is never ambiguous.
 */
function StopCard({
  index,
  count,
  typeNumber,
  control,
  register,
  setValue,
  errors,
  onMove,
  onRemove,
}: {
  index: number;
  count: number;
  /** 1-based position among stops of the same type ("Pickup 2"). */
  typeNumber: number;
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
  const style = STOP_STYLES[stop.stop_type];
  const title = `${style.label} ${typeNumber}`;
  const label = `Stop ${index + 1}: ${title}`;
  const last = index === count - 1;

  return (
    <div className="relative pl-10">
      {/* Route line and marker. */}
      {!last && <span aria-hidden className="absolute top-8 bottom-[-1rem] left-[0.95rem] w-0.5 bg-border" />}
      <span
        aria-hidden
        className={cn("absolute top-3 left-0 flex size-8 items-center justify-center rounded-full", style.marker)}
      >
        <style.Icon className="size-4" />
      </span>
      <fieldset
        aria-label={label}
        data-stop-type={stop.stop_type}
        className={cn("rounded-lg border border-l-4 p-4", style.card)}
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col">
            <legend className={cn("text-sm font-semibold tracking-wide uppercase", style.text)}>{title}</legend>
            <span className="text-xs text-muted-foreground">
              Stop {index + 1} of {count}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div role="radiogroup" aria-label={`${label} type`} className="flex rounded-lg border bg-background p-0.5">
              {(["pickup", "delivery"] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  role="radio"
                  aria-checked={stop.stop_type === type}
                  onClick={() => setValue(name("stop_type"), type, { shouldDirty: true })}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    stop.stop_type === type ? STOP_STYLES[type].marker : "text-muted-foreground hover:bg-muted",
                  )}
                >
                  {STOP_STYLES[type].label}
                </button>
              ))}
            </div>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move stop ${index + 1} up`} disabled={index === 0} onClick={() => onMove(index - 1)}>
              <ArrowUpIcon />
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move stop ${index + 1} down`} disabled={last} onClick={() => onMove(index + 1)}>
              <ArrowDownIcon />
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove stop ${index + 1}`} disabled={count <= 2} onClick={onRemove}>
              <Trash2Icon />
            </Button>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={`${style.facility} (optional)`} error={stopErrors?.facility_name?.message} {...register(name("facility_name"))} />
          <TextField label={`${style.label} # (optional)`} error={stopErrors?.reference?.message} {...register(name("reference"))} />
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
          <TextField
            label={`${style.label} appointment`}
            type="datetime-local"
            description="Facility local time. For a window, this is when it opens."
            error={stopErrors?.window_start?.message}
            {...register(name("window_start"))}
          />
          <TextField
            label="Window closes (optional)"
            type="datetime-local"
            error={stopErrors?.window_end?.message}
            {...register(name("window_end"))}
          />
          <SelectField
            control={control}
            name={name("timezone")}
            label="Time zone"
            noneLabel="Not set"
            options={timeZoneOptions(stop.timezone)}
          />
        </div>
      </fieldset>
    </div>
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

/**
 * Create a load (optionally from an uploaded rate confirmation, linked on save) or
 * edit `load`.
 */
export function LoadForm({ load, documentId }: { load?: Load; documentId?: number }) {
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
  const [driverId, brokerName, loadNumber, watchedStops] = useWatch({
    control: form.control,
    name: ["driver_id", "broker_name", "load_number", "stops"],
  });
  const stopTypes = watchedStops.map((stop) => stop.stop_type);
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
      // Documents are linked only on create; the update endpoint has no document_ids.
      const changes: Partial<Output> = { ...values };
      delete changes.document_ids;
      const saved = load
        ? await api.loads.update(load.id, changes)
        : await api.loads.create({ ...values, document_ids: documentId ? [documentId] : [] });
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
              typeNumber={stopTypes.slice(0, index + 1).filter((type) => type === stopTypes[index]).length}
              control={form.control}
              register={form.register}
              setValue={form.setValue}
              errors={errors}
              onMove={(to) => stops.move(index, to)}
              onRemove={() => stops.remove(index)}
            />
          ))}
          <div className="flex gap-2 pl-10">
            <Button
              type="button"
              variant="outline"
              className="border-blue-300 text-blue-700 hover:bg-blue-50"
              onClick={() => stops.insert(stopTypes.lastIndexOf("pickup") + 1, emptyStop("pickup"))}
              disabled={stops.fields.length >= 20}
            >
              <PlusIcon /> Add pickup
            </Button>
            <Button
              type="button"
              variant="outline"
              className="border-emerald-300 text-emerald-700 hover:bg-emerald-50"
              onClick={() => stops.append(emptyStop("delivery"))}
              disabled={stops.fields.length >= 20}
            >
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
