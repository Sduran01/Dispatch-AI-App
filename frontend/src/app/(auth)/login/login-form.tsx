"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { FormError, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { isApiError } from "@/lib/api/client";
import * as api from "@/lib/api/endpoints";
import { homePath } from "@/lib/auth";
import { safeNext } from "@/lib/navigation";
import { queries } from "@/lib/queries";
import { email } from "@/lib/validation";

const schema = z.object({
  email,
  password: z.string().min(1, "Enter your password."),
});

const MESSAGES: Record<string, string> = {
  invalid_credentials: "Incorrect email or password.",
  account_pending: "Your request to join is waiting for your dispatcher's approval.",
  account_inactive: "This account has been deactivated. Contact your dispatcher.",
};

export function LoginForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", password: "" },
  });
  const { errors, isSubmitting } = form.formState;

  async function onSubmit(values: z.output<typeof schema>) {
    setFormError(null);
    try {
      const me = await api.auth.login(values);
      queryClient.setQueryData(queries.me().queryKey, me);
      const next = safeNext(searchParams.get("next"));
      router.replace(next === "/" ? homePath(me) : next);
    } catch (error) {
      setFormError(
        (isApiError(error) && MESSAGES[error.code]) ||
          (isApiError(error) ? error.message : "Could not reach the server. Try again."),
      );
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Log in</CardTitle>
        <CardDescription>Welcome back.</CardDescription>
      </CardHeader>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <CardContent>
          <FieldGroup>
            <FormError message={formError} />
            <TextField
              label="Email"
              type="email"
              autoComplete="email"
              error={errors.email?.message}
              {...form.register("email")}
            />
            <TextField
              label="Password"
              type="password"
              autoComplete="current-password"
              error={errors.password?.message}
              {...form.register("password")}
            />
          </FieldGroup>
        </CardContent>
        <CardFooter className="mt-6 flex flex-col gap-3">
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? "Logging in…" : "Log in"}
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            New dispatcher or owner-operator?{" "}
            <Link href="/register" className="font-medium text-foreground underline underline-offset-4">
              Create an account
            </Link>
            <br />
            Driver with a join code?{" "}
            <Link href="/join" className="font-medium text-foreground underline underline-offset-4">
              Join your fleet
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
