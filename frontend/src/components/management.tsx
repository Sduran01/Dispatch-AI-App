"use client";

// Building blocks shared by the trucks, drivers, and join-request screens.

import { useId, useState, type ReactNode } from "react";
import { Controller, type Control, type FieldValues, type Path } from "react-hook-form";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { isApiError } from "@/lib/api/client";
import type { ActiveStatus } from "@/lib/api/types";

export function errorMessage(error: unknown): string {
  return isApiError(error) ? error.message : "Something went wrong. Try again.";
}

export function StatusTabs({
  value,
  onChange,
}: {
  value: ActiveStatus;
  onChange: (value: ActiveStatus) => void;
}) {
  return (
    <Tabs value={value} onValueChange={(next) => onChange(next as ActiveStatus)} className="mb-4">
      <TabsList aria-label="Filter by status">
        <TabsTrigger value="active">Active</TabsTrigger>
        <TabsTrigger value="inactive">Inactive</TabsTrigger>
        <TabsTrigger value="all">All</TabsTrigger>
      </TabsList>
    </Tabs>
  );
}

export function ActiveBadge({ active }: { active: boolean }) {
  return active ? <Badge variant="secondary">Active</Badge> : <Badge variant="outline">Inactive</Badge>;
}

/** Shown in place of a table while it loads, fails, or has no rows. */
export function TableState({
  isPending,
  error,
  empty,
  emptyText,
  children,
}: {
  isPending: boolean;
  error: unknown;
  empty: boolean;
  emptyText: string;
  children: ReactNode;
}) {
  let message: string | null = null;
  if (isPending) message = "Loading…";
  else if (error) message = errorMessage(error);
  else if (empty) message = emptyText;
  if (message) {
    return (
      <div className="rounded-lg border bg-background p-8 text-center text-sm text-muted-foreground">
        {message}
      </div>
    );
  }
  return <div className="rounded-lg border bg-background">{children}</div>;
}

/**
 * Confirmation for an action with side effects. Stays open while the action runs;
 * a failure is shown as a toast and the dialog stays open.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  children,
  confirmLabel,
  destructive = false,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<unknown>;
}) {
  const [pending, setPending] = useState(false);

  async function confirm() {
    setPending(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="flex flex-col gap-2">{children}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          {/* A plain Button, not AlertDialogAction, so the dialog stays open on failure. */}
          <Button variant={destructive ? "destructive" : "default"} disabled={pending} onClick={confirm}>
            {pending ? "Working…" : confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export const NONE = "none";

/** A labeled select bound to a react-hook-form string field ("none" = no value). */
export function SelectField<T extends FieldValues, TOutput = T>({
  control,
  name,
  label,
  options,
  noneLabel,
  disabled,
  onValueChange,
  warning,
}: {
  control: Control<T, unknown, TOutput>;
  name: Path<T>;
  label: string;
  options: { value: string; label: string }[];
  noneLabel?: string;
  disabled?: boolean;
  /** Called after the form value changes. */
  onValueChange?: (value: string) => void;
  /** Highlighted for review; not an error. */
  warning?: string;
}) {
  const id = useId();
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <Field
          data-invalid={fieldState.error ? true : undefined}
          data-flagged={warning && !fieldState.error ? true : undefined}
        >
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <Select
            value={field.value}
            onValueChange={(value) => {
              field.onChange(value);
              onValueChange?.(value);
            }}
            disabled={disabled}
          >
            <SelectTrigger
              id={id}
              className={warning && !fieldState.error ? "w-full border-amber-500 ring-3 ring-amber-200 dark:ring-amber-800" : "w-full"}
              onBlur={field.onBlur}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {noneLabel && <SelectItem value={NONE}>{noneLabel}</SelectItem>}
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {fieldState.error && <FieldError>{fieldState.error.message}</FieldError>}
          {warning && !fieldState.error && <p className="text-sm text-amber-700 dark:text-amber-300">{warning}</p>}
        </Field>
      )}
    />
  );
}

/** Keep only the fields the user changed, for PATCH requests. */
export function changedFields<T extends Record<string, unknown>>(
  values: T,
  dirty: Partial<Record<keyof T, unknown>>,
): Partial<T> {
  return Object.fromEntries(
    Object.entries(values).filter(([key]) => dirty[key as keyof T]),
  ) as Partial<T>;
}
