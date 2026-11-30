"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CircleCheckIcon } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { FormError, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import * as api from "@/lib/api/endpoints";
import { applyServerErrors } from "@/lib/forms";
import { email, newPassword, optionalText, required } from "@/lib/validation";

const schema = z.object({
  join_code: required("Join code", 32),
  full_name: required("Your name"),
  email,
  phone: optionalText(40),
  password: newPassword,
});

export function JoinForm() {
  const searchParams = useSearchParams();
  const [formError, setFormError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const form = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      join_code: searchParams.get("code") ?? "",
      full_name: "",
      email: "",
      phone: "",
      password: "",
    },
  });
  const { errors, isSubmitting } = form.formState;

  async function onSubmit(values: z.output<typeof schema>) {
    setFormError(null);
    try {
      await api.auth.register({ ...values, account_type: "driver" });
      setSubmitted(true);
    } catch (error) {
      setFormError(
        applyServerErrors(error, form.setError, {
          invalid_join_code: "join_code",
          email_taken: "email",
        }),
      );
    }
  }

  if (submitted) {
    return (
      <Card>
        <CardHeader>
          <CircleCheckIcon className="size-8 text-green-600" />
          <CardTitle>Request sent</CardTitle>
          <CardDescription>
            Your dispatcher needs to approve your request. You can log in once they do.
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <Button asChild variant="outline" className="w-full">
            <Link href="/login">Go to login</Link>
          </Button>
        </CardFooter>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Join your fleet</CardTitle>
        <CardDescription>
          Enter the join code from your dispatcher. They will approve your request.
        </CardDescription>
      </CardHeader>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <CardContent>
          <FieldGroup>
            <FormError message={formError} />
            <TextField
              label="Join code"
              autoComplete="off"
              autoCapitalize="characters"
              className="font-mono uppercase"
              error={errors.join_code?.message}
              {...form.register("join_code")}
            />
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
          </FieldGroup>
        </CardContent>
        <CardFooter className="mt-6 flex flex-col gap-3">
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? "Sending request…" : "Request to join"}
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            Already approved?{" "}
            <Link href="/login" className="font-medium text-foreground underline underline-offset-4">
              Log in
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
