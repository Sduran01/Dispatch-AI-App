import { useId, type ComponentProps, type ReactNode } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Labeled input wired for accessibility; pass react-hook-form's `register(...)` props. */
export function TextField({
  label,
  error,
  warning,
  description,
  ...inputProps
}: {
  label: string;
  error?: string;
  /** Highlighted for review (e.g. flagged by automatic reading); not an error. */
  warning?: string;
  description?: ReactNode;
} & ComponentProps<"input">) {
  const id = useId();
  const descriptionId = `${id}-description`;
  const errorId = `${id}-error`;
  const warningId = `${id}-warning`;
  const showWarning = Boolean(warning && !error);
  return (
    <Field data-invalid={error ? true : undefined} data-flagged={showWarning ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={
          [description && descriptionId, error && errorId, showWarning && warningId].filter(Boolean).join(" ") ||
          undefined
        }
        {...inputProps}
        className={cn(showWarning && "border-amber-500 ring-3 ring-amber-200 dark:ring-amber-800", inputProps.className)}
      />
      {description && <FieldDescription id={descriptionId}>{description}</FieldDescription>}
      {error && <FieldError id={errorId}>{error}</FieldError>}
      {showWarning && (
        <p id={warningId} className="text-sm text-amber-700 dark:text-amber-300">
          {warning}
        </p>
      )}
    </Field>
  );
}

/** A form-level error, e.g. a failed request that is not tied to one field. */
export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <Alert variant="destructive">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}
