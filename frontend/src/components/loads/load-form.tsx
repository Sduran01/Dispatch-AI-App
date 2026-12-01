"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownIcon,
  ArrowDownToLineIcon,
  ArrowUpFromLineIcon,
  ArrowUpIcon,
  PlusIcon,
  SparklesIcon,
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
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import * as api from "@/lib/api/endpoints";
import type { Driver, ExtractionFlag, Load } from "@/lib/api/types";
import { useCan } from "@/lib/auth";
import { applyServerErrors } from "@/lib/forms";
import { EQUIPMENT_OPTIONS } from "@/lib/labels";
import { ACTIVE_STATUSES, STATUS_LABELS } from "@/lib/loads";
import { queries } from "@/lib/queries";
import { STATE_TIME_ZONES, US_TIME_ZONES } from "@/lib/timezones";
import { cn } from "@/lib/utils";

import {
  emptyStop,
  extractionDefaults,
  FLAG_MESSAGES,
  loadDefaults,
  loadSchema,
  type ExtractedFields,
  type LoadFormValues,
  type StopFormValues,
} from "./load-schema";

type FlagReason = ExtractionFlag["reason"];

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
    card: "border-l-blue-500 bg-blue-50/40 dark:bg-blue-950/20",
    marker: "bg-blue-500 text-white",
    text: "text-blue-700 dark:text-blue-300",
  },
  delivery: {
    label: "Delivery",
    facility: "Receiver",
    Icon: ArrowDownToLineIcon,
    card: "border-l-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/20",
    marker: "bg-emerald-600 text-white",
    text: "text-emerald-700 dark:text-emerald-300",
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
  flags = {},
  dirty,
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
  /** Review flags from automatic reading, by stop field. */
  flags?: Record<string, FlagReason>;
  /** Fields of this stop the user has changed (their flags are no longer shown). */
  dirty?: Partial<Record<keyof StopFormValues, boolean>>;
}) {
  const stop = useWatch({ control, name: `stops.${index}` });
  const warn = (field: keyof StopFormValues) =>
    flags[field] && !dirty?.[field] ? FLAG_MESSAGES[flags[field]] : undefined;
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
          <TextField label={`${style.facility} (optional)`} warning={warn("facility_name")} error={stopErrors?.facility_name?.message} {...register(name("facility_name"))} />
          <TextField label={`${style.label} # (optional)`} warning={warn("reference")} error={stopErrors?.reference?.message} {...register(name("reference"))} />
          <div className="sm:col-span-2">
            <TextField label="Address" warning={warn("address")} error={stopErrors?.address?.message} {...register(name("address"))} />
          </div>
          <TextField label="City" warning={warn("city")} error={stopErrors?.city?.message} {...register(name("city"))} />
          <div className="grid grid-cols-2 gap-4">
            <TextField
              label="State"
              warning={warn("state")}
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
            <TextField label="ZIP (optional)" warning={warn("zip")} error={stopErrors?.zip?.message} {...register(name("zip"))} />
          </div>
          <TextField
            label={`${style.label} appointment`}
            type="datetime-local"
            warning={warn("window_start")}
            description="Facility local time. For a window, this is when it opens."
            error={stopErrors?.window_start?.message}
            {...register(name("window_start"))}
          />
          <TextField
            label="Window closes (optional)"
            type="datetime-local"
            warning={warn("window_end")}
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
    <Alert className="border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200">
      <TriangleAlertIcon />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="text-amber-900 dark:text-amber-200">{children}</AlertDescription>
    </Alert>
  );
}

/** Same load number in the organization: likely a duplicate when the broker also matches. */
function DuplicateWarning({
  loadNumber,
  broker,
  loadId,
}: {
  loadNumber: string;
  broker: { name: string; mc: string; dot: string };
  loadId?: number;
}) {
  const { data } = useQuery(queries.loadMatches({ load_number: loadNumber }, loadNumber.length > 0));
  const matches = (data?.items ?? []).filter((load) => load.id !== loadId);
  if (!matches.length) return null;
  // Same broker: matching MC or DOT number (names vary, e.g. "TQL"), or the same name.
  const sameBroker = matches.filter(
    (load) =>
      (broker.mc.trim() && load.broker_mc_number === broker.mc.trim()) ||
      (broker.dot.trim() && load.broker_dot_number === broker.dot.trim()) ||
      (broker.name.trim() && load.broker_name?.toLowerCase() === broker.name.trim().toLowerCase()),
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
 * Trucks are not owned: any active truck can go on any load. Warn when the truck is on
 * other active loads or is another driver's usual truck, so a swap is a conscious choice.
 */
function TruckWarning({
  truckId,
  driverId,
  drivers,
  loadId,
}: {
  truckId: number;
  driverId: number | null;
  drivers: Driver[];
  loadId?: number;
}) {
  const { data } = useQuery(queries.loadMatches({ truck_id: truckId, status: ACTIVE_STATUSES }, true));
  const others = (data?.items ?? []).filter((load) => load.id !== loadId);
  const usualDrivers = drivers.filter((driver) => driver.current_truck?.id === truckId && driver.id !== driverId);
  if (!others.length && !usualDrivers.length) return null;
  const unit = `Unit ${(others[0]?.truck ?? usualDrivers[0].current_truck)!.unit_number}`;
  const names = usualDrivers.map((driver) => driver.full_name);
  return (
    <WarningAlert title="Truck already in use">
      <ul className="list-disc pl-5">
        {others.length > 0 && (
          <li>
            {unit} is already on {others.length === 1 ? "load" : "loads"}{" "}
            {others
              .map((load) => (load.driver ? `${load.load_number} (${load.driver.full_name})` : load.load_number))
              .join(", ")}
            .
          </li>
        )}
        {names.length > 0 && (
          <li>
            {unit} is {names.length === 1 ? `${names[0]}'s` : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}'s`} usual
            truck.
          </li>
        )}
      </ul>
      <p className="mt-1">You can still save.</p>
    </WarningAlert>
  );
}

/**
 * Create a load (optionally from an uploaded rate confirmation, linked on save) or
 * edit `load`.
 */
export function LoadForm({
  load,
  documentId,
  prefill,
}: {
  load?: Load;
  documentId?: number;
  /** Values read from the rate confirmation, with fields to review (FR-3). */
  prefill?: { fields: ExtractedFields; flags: ExtractionFlag[] };
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const can = useCan();
  const notesId = useId();
  const instructionsId = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const [checkedNumber, setCheckedNumber] = useState(load?.load_number ?? "");
  const form = useForm<LoadFormValues, unknown, Output>({
    resolver: zodResolver(loadSchema),
    defaultValues: prefill && !load ? extractionDefaults(prefill.fields) : loadDefaults(load),
  });
  const { errors, isSubmitting, dirtyFields } = form.formState;
  const stops = useFieldArray({ control: form.control, name: "stops" });
  // Flags are keyed by field name; stop flags follow their stop when stops move.
  const [reviewFlags] = useState(() => {
    const top: Record<string, FlagReason> = {};
    const byStop: Record<string, Record<string, FlagReason>> = {};
    for (const { field, reason } of prefill?.flags ?? []) {
      const [head, index, name] = field.split(".");
      const id = head === "stops" && name ? stops.fields[Number(index)]?.id : undefined;
      if (id) byStop[id] = { ...byStop[id], [name]: reason };
      else top[field] = reason;
    }
    return { top, byStop, count: prefill?.flags.length ?? 0 };
  });
  const warn = (field: keyof LoadFormValues) =>
    reviewFlags.top[field] && !dirtyFields[field] ? FLAG_MESSAGES[reviewFlags.top[field]] : undefined;
  const [driverId, truckId, brokerName, brokerMc, brokerDot, loadNumber, watchedStops] = useWatch({
    control: form.control,
    name: ["driver_id", "truck_id", "broker_name", "broker_mc", "broker_dot", "load_number", "stops"],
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
            broker_name_required: "broker_name",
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
      {prefill && (
        <Alert
          data-testid="extraction-summary"
          className={reviewFlags.count ? "border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200" : undefined}
        >
          {reviewFlags.count ? <TriangleAlertIcon /> : <SparklesIcon />}
          <AlertTitle>Filled in from the rate confirmation</AlertTitle>
          <AlertDescription>
            {reviewFlags.count
              ? `${reviewFlags.count} ${reviewFlags.count === 1 ? "field needs" : "fields need"} your attention; they're highlighted below. Check everything against the document before saving.`
              : "Check the values against the document before saving."}
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Load</CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Load number"
                warning={warn("load_number")}
                error={errors.load_number?.message}
                {...form.register("load_number", { onBlur: (event) => setCheckedNumber(event.target.value.trim()) })}
              />
              <TextField label="Rate (USD, optional)" warning={warn("rate")} inputMode="decimal" error={errors.rate?.message} {...form.register("rate")} />
              <TextField label="Commodity (optional)" warning={warn("commodity")} error={errors.commodity?.message} {...form.register("commodity")} />
              <TextField label="Weight, lbs (optional)" warning={warn("weight_lbs")} inputMode="numeric" error={errors.weight_lbs?.message} {...form.register("weight_lbs")} />
              <SelectField
                control={form.control}
                name="equipment_type"
                label="Equipment"
                noneLabel="Not set"
                options={EQUIPMENT_OPTIONS}
                warning={warn("equipment_type")}
              />
            </div>
            {checkedNumber && checkedNumber === loadNumber.trim() && (
              <DuplicateWarning
                loadNumber={checkedNumber}
                broker={{ name: brokerName, mc: brokerMc, dot: brokerDot }}
                loadId={load?.id}
              />
            )}
            <Field data-invalid={errors.driver_instructions ? true : undefined}>
              <FieldLabel htmlFor={instructionsId}>Driver instructions (optional)</FieldLabel>
              <Textarea
                id={instructionsId}
                rows={3}
                placeholder="e.g. Call the receiver one hour out. Lumper paid by broker."
                {...form.register("driver_instructions")}
              />
              <FieldDescription>The assigned driver sees these.</FieldDescription>
              {errors.driver_instructions && <FieldError>{errors.driver_instructions.message}</FieldError>}
            </Field>
            <Field data-invalid={errors.notes ? true : undefined}>
              <FieldLabel htmlFor={notesId}>Internal notes (optional)</FieldLabel>
              <Textarea id={notesId} rows={3} {...form.register("notes")} />
              <FieldDescription>Only dispatchers see these, never the driver.</FieldDescription>
              {errors.notes && <FieldError>{errors.notes.message}</FieldError>}
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Broker</CardTitle>
          <CardDescription>
            Optional: leave it empty if you&apos;re not sure, and add it later. Brokers are matched by MC or
            DOT number; a new broker also needs its name.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-3">
            <TextField label="Broker name" warning={warn("broker_name")} error={errors.broker_name?.message} {...form.register("broker_name")} />
            <TextField label="MC number" warning={warn("broker_mc")} inputMode="numeric" error={errors.broker_mc?.message} {...form.register("broker_mc")} />
            <TextField label="DOT number" warning={warn("broker_dot")} inputMode="numeric" error={errors.broker_dot?.message} {...form.register("broker_dot")} />
            <TextField label="Contact name" warning={warn("broker_contact_name")} error={errors.broker_contact_name?.message} {...form.register("broker_contact_name")} />
            <TextField label="Contact phone" warning={warn("broker_contact_phone")} type="tel" error={errors.broker_contact_phone?.message} {...form.register("broker_contact_phone")} />
            <TextField label="Contact email" warning={warn("broker_contact_email")} type="email" error={errors.broker_contact_email?.message} {...form.register("broker_contact_email")} />
          </div>
          {brokerName.trim() && !brokerMc.trim() && !brokerDot.trim() && (
            <p className="mt-3 text-sm text-muted-foreground" data-testid="broker-not-linked">
              Without an MC or DOT number, the broker isn&apos;t linked: the load is saved without one, and you can add it
              later.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Stops</CardTitle>
          <CardDescription>In route order. Times are the facility&apos;s local time.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {reviewFlags.top.stops && (
            <p className="text-sm text-amber-700 dark:text-amber-300">
              The rate confirmation didn&apos;t list both a pickup and a delivery. Add the missing stop.
            </p>
          )}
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
              flags={reviewFlags.byStop[field.id]}
              dirty={dirtyFields.stops?.[index]}
            />
          ))}
          <div className="flex gap-2 pl-10">
            <Button
              type="button"
              variant="outline"
              className="border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40"
              onClick={() => stops.insert(stopTypes.lastIndexOf("pickup") + 1, emptyStop("pickup"))}
              disabled={stops.fields.length >= 20}
            >
              <PlusIcon /> Add pickup
            </Button>
            <Button
              type="button"
              variant="outline"
              className="border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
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
              {/* Only for a changed assignment: a saved one was already a conscious choice. */}
              {truckId !== NONE &&
                (String(load?.truck?.id) !== truckId || String(load?.driver?.id) !== driverId) && (
                  <TruckWarning
                    truckId={Number(truckId)}
                    driverId={driverId === NONE ? null : Number(driverId)}
                    drivers={drivers.data ?? []}
                    loadId={load?.id}
                  />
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
