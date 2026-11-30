"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { FormError, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldGroup, FieldLegend, FieldSet } from "@/components/ui/field";
import * as api from "@/lib/api/endpoints";
import { homePath } from "@/lib/auth";
import { applyServerErrors } from "@/lib/forms";
import { queries } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { digitsId, email, newPassword, optionalDigitsId, optionalText, required } from "@/lib/validation";

const schema = z.object({
  account_type: z.enum(["dispatcher", "both"]),
  full_name: required("Your name"),
  email,
  phone: optionalText(40),
  password: newPassword,
  organization: z.object({
    name: required("Company name"),
    usdot_number: digitsId("USDOT number"),
    mc_number: optionalDigitsId("MC number"),
  }),
});

const ACCOUNT_TYPES = [
  { value: "dispatcher", title: "Dispatcher", text: "I dispatch drivers for a fleet." },
  { value: "both", title: "Owner-operator", text: "I dispatch myself and drive." },
] as const;

export default function RegisterPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      account_type: "dispatcher",
      full_name: "",
      email: "",
      phone: "",
      password: "",
      organization: { name: "", usdot_number: "", mc_number: "" },
    },
  });
  const { errors, isSubmitting } = form.formState;
  const accountType = useWatch({ control: form.control, name: "account_type" });

  async function onSubmit(values: z.output<typeof schema>) {
    setFormError(null);
    try {
      const result = await api.auth.register(values);
      if (result.user) {
        queryClient.setQueryData(queries.me().queryKey, result.user);
        router.replace(homePath(result.user));
      }
    } catch (error) {
      setFormError(
        applyServerErrors(error, form.setError, {
          email_taken: "email",
          usdot_taken: "organization.usdot_number",
        }),
      );
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Create your company account</CardTitle>
        <CardDescription>
          For dispatchers and owner-operators. Drivers join with their fleet&apos;s{" "}
          <Link href="/join" className="underline underline-offset-4">
            join code
          </Link>
          .
        </CardDescription>
      </CardHeader>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <CardContent>
          <FieldGroup>
            <FormError message={formError} />
            <FieldSet>
              <FieldLegend variant="label">I am a…</FieldLegend>
              <div className="grid grid-cols-2 gap-2">
                {ACCOUNT_TYPES.map((option) => (
                  <label
                    key={option.value}
                    className={cn(
                      "flex cursor-pointer flex-col gap-0.5 rounded-lg border p-3 text-sm has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
                      accountType === option.value && "border-primary bg-primary/5",
                    )}
                  >
                    <input
                      type="radio"
                      value={option.value}
                      className="sr-only"
                      {...form.register("account_type")}
                    />
                    <span className="font-medium">{option.title}</span>
                    <span className="text-muted-foreground">{option.text}</span>
                  </label>
                ))}
              </div>
            </FieldSet>
            <TextField
              label="Your name"
              autoComplete="name"
              error={errors.full_name?.message}
              {...form.register("full_name")}
            />
            <TextField
              label="Email"
              type="email"
              autoComplete="email"
              error={errors.email?.message}
              {...form.register("email")}
            />
            <TextField
              label="Phone (optional)"
              type="tel"
              autoComplete="tel"
              error={errors.phone?.message}
              {...form.register("phone")}
            />
            <TextField
              label="Password"
              type="password"
              autoComplete="new-password"
              description="At least 12 characters."
              error={errors.password?.message}
              {...form.register("password")}
            />
            <TextField
              label="Company name"
              autoComplete="organization"
              error={errors.organization?.name?.message}
              {...form.register("organization.name")}
            />
            <div className="grid grid-cols-2 gap-4">
              <TextField
                label="USDOT number"
                inputMode="numeric"
                error={errors.organization?.usdot_number?.message}
                {...form.register("organization.usdot_number")}
              />
              <TextField
                label="MC number (optional)"
                inputMode="numeric"
                description="Digits only."
                error={errors.organization?.mc_number?.message}
                {...form.register("organization.mc_number")}
              />
            </div>
          </FieldGroup>
        </CardContent>
        <CardFooter className="mt-6 flex flex-col gap-3">
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? "Creating account…" : "Create account"}
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link href="/login" className="font-medium text-foreground underline underline-offset-4">
              Log in
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
