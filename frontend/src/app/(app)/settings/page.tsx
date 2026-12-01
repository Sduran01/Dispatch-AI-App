"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { MonitorIcon, MoonIcon, SunIcon, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { PageHeader } from "@/components/app-shell";
import { FormError, TextField } from "@/components/form";
import { ConfirmDialog, errorMessage } from "@/components/management";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { isApiError } from "@/lib/api/client";
import * as api from "@/lib/api/endpoints";
import { useCurrentUser } from "@/lib/auth";
import { queries } from "@/lib/queries";
import { useTheme, type Theme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { newPassword, required } from "@/lib/validation";

const THEMES: { value: Theme; label: string; icon: LucideIcon }[] = [
  { value: "light", label: "Light", icon: SunIcon },
  { value: "dark", label: "Dark", icon: MoonIcon },
  { value: "system", label: "System", icon: MonitorIcon },
];

const ROLE_LABELS: Record<string, string> = { dispatcher: "Dispatcher", driver: "Driver" };

function AppearanceCard() {
  const { theme, setTheme } = useTheme();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Appearance</CardTitle>
        <CardDescription>Saved in this browser. System follows your device&apos;s setting.</CardDescription>
      </CardHeader>
      <CardContent>
        <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-3">
          {THEMES.map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={theme === value}
              onClick={() => setTheme(value)}
              className={cn(
                "flex flex-col items-center gap-2 rounded-lg border p-4 text-sm font-medium transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50",
                theme === value && "border-primary bg-muted ring-1 ring-primary",
              )}
            >
              <Icon className="size-5" />
              {label}
            </button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

const profileSchema = z.object({ full_name: required("Name") });

function ProfileCard() {
  const user = useCurrentUser();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<z.input<typeof profileSchema>, unknown, z.output<typeof profileSchema>>({
    resolver: zodResolver(profileSchema),
    defaultValues: { full_name: user.full_name },
  });
  const { errors, isSubmitting, isDirty } = form.formState;

  async function onSubmit(values: z.output<typeof profileSchema>) {
    setFormError(null);
    try {
      const me = await api.auth.updateMe(values);
      queryClient.setQueryData(queries.me().queryKey, me);
      form.reset({ full_name: me.full_name });
      toast.success("Name updated.");
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Profile</CardTitle>
        <CardDescription>
          The name on your account.
          {user.roles.includes("driver") && " Your name on loads is your driver record, which your dispatcher manages."}
        </CardDescription>
      </CardHeader>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <CardContent>
          <FieldGroup>
            <FormError message={formError} />
            <TextField
              label="Full name"
              autoComplete="name"
              maxLength={200}
              error={errors.full_name?.message}
              {...form.register("full_name")}
            />
          </FieldGroup>
        </CardContent>
        <CardFooter className="mt-6 justify-end">
          <Button type="submit" disabled={!isDirty || isSubmitting}>
            {isSubmitting ? "Saving…" : "Save"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

const passwordSchema = z
  .object({
    current_password: z.string().min(1, "Enter your current password."),
    new_password: newPassword,
    confirm_password: z.string(),
  })
  .refine((values) => values.new_password === values.confirm_password, {
    path: ["confirm_password"],
    message: "The passwords don't match.",
  });

function PasswordCard() {
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<z.input<typeof passwordSchema>, unknown, z.output<typeof passwordSchema>>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { current_password: "", new_password: "", confirm_password: "" },
  });
  const { errors, isSubmitting } = form.formState;

  async function onSubmit(values: z.output<typeof passwordSchema>) {
    setFormError(null);
    try {
      await api.auth.changePassword({
        current_password: values.current_password,
        new_password: values.new_password,
      });
      form.reset();
      toast.success("Password changed. Your other devices were signed out.");
    } catch (error) {
      if (isApiError(error, "invalid_current_password")) {
        form.setError("current_password", { message: "That isn't your current password." }, { shouldFocus: true });
      } else {
        setFormError(errorMessage(error));
      }
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Password</CardTitle>
        <CardDescription>Changing it signs you out on your other devices. You stay signed in here.</CardDescription>
      </CardHeader>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <CardContent>
          <FieldGroup>
            <FormError message={formError} />
            <TextField
              label="Current password"
              type="password"
              autoComplete="current-password"
              error={errors.current_password?.message}
              {...form.register("current_password")}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="New password"
                type="password"
                autoComplete="new-password"
                description="At least 12 characters."
                error={errors.new_password?.message}
                {...form.register("new_password")}
              />
              <TextField
                label="Confirm new password"
                type="password"
                autoComplete="new-password"
                error={errors.confirm_password?.message}
                {...form.register("confirm_password")}
              />
            </div>
          </FieldGroup>
        </CardContent>
        <CardFooter className="mt-6 justify-end">
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Changing…" : "Change password"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

function AccountCard() {
  const user = useCurrentUser();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);

  async function signOutEverywhere() {
    await api.auth.logoutAll();
    queryClient.clear();
    // A full page load (not router.push) drops every in-memory trace of the session.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/login");
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Account</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <dl className="grid gap-4 sm:grid-cols-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">Email</dt>
            <dd className="truncate text-sm">{user.email}</dd>
          </div>
          <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">Organization</dt>
            <dd className="truncate text-sm">{user.organization.name}</dd>
          </div>
          <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">Role</dt>
            <dd className="text-sm">{user.roles.map((role) => ROLE_LABELS[role] ?? role).join(", ")}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-6">
          <div className="text-sm">
            <p className="font-medium">Sign out everywhere</p>
            <p className="text-muted-foreground">Signs you out on every device, including this one.</p>
          </div>
          <Button variant="outline" onClick={() => setConfirming(true)}>
            Sign out everywhere
          </Button>
        </div>
      </CardContent>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Sign out on every device?"
        confirmLabel="Sign out everywhere"
        onConfirm={signOutEverywhere}
      >
        <p>You&apos;ll need to log in again here and on your other devices.</p>
      </ConfirmDialog>
    </Card>
  );
}

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Your account and how the app looks." />
      <div className="flex max-w-2xl flex-col gap-6">
        <AppearanceCard />
        <ProfileCard />
        <PasswordCard />
        <AccountCard />
      </div>
    </>
  );
}
