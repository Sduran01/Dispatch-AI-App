import type { FieldValues, Path, UseFormSetError } from "react-hook-form";

import { isApiError } from "@/lib/api/client";

/**
 * Show a failed request on a react-hook-form form.
 *
 * - 422 validation details go to the matching fields (`loc` is
 *   `["body", ...path]`); errors that span fields go to the form message.
 * - Error codes listed in `fields` (e.g. `email_taken`) go to that field.
 * - With `formFields`, validation errors for paths outside the form go to the
 *   form message instead of an invisible field.
 *
 * Returns a form-level message to display, or null if every error was placed on
 * a field.
 */
export function applyServerErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fields: Partial<Record<string, Path<T>>> = {},
  /** Top-level form field names; validation errors elsewhere go to the form message. */
  formFields?: readonly string[],
): string | null {
  if (!isApiError(error)) return "Something went wrong. Check your connection and try again.";

  const field = fields[error.code];
  if (field) {
    setError(field, { type: "server", message: error.message });
    return null;
  }

  if (error.code === "validation_error" && error.details.length) {
    const formMessages: string[] = [];
    for (const detail of error.details) {
      const message = detail.msg.replace(/^Value error, /, "");
      const loc = detail.loc.slice(1);
      const path = loc.join(".");
      if (path && (!formFields || formFields.includes(String(loc[0])))) {
        setError(path as Path<T>, { type: "server", message });
      } else {
        formMessages.push(path ? `${path}: ${message}` : message);
      }
    }
    return formMessages.length ? formMessages.join(" ") : null;
  }

  return error.message;
}
