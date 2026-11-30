"use client";

// The session lives in httpOnly cookies scoped to /api, so only the browser can
// tell whether the user is signed in: AuthGate loads GET /api/auth/me and
// provides the user to the signed-in part of the app.

import { useQuery } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, type ReactNode } from "react";

import { FullPageMessage, FullPageSpinner } from "@/components/full-page";
import { Button } from "@/components/ui/button";
import { isApiError } from "@/lib/api/client";
import type { Me, Permission } from "@/lib/api/types";
import { loginUrl } from "@/lib/navigation";
import { queries } from "@/lib/queries";

const CurrentUserContext = createContext<Me | null>(null);

export function useCurrentUser(): Me {
  const user = useContext(CurrentUserContext);
  if (!user) throw new Error("useCurrentUser must be used inside <AuthGate>");
  return user;
}

/** Whether the current user holds a permission. UI only; the backend enforces it. */
export function useCan(): (permission: Permission) => boolean {
  const user = useCurrentUser();
  return (permission) => user.permissions.includes(permission);
}

export function AuthGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { data, error, isPending, refetch } = useQuery(queries.me());
  const sessionEnded = isApiError(error) && error.sessionEnded;

  useEffect(() => {
    // The global query error handler also redirects; this covers a first visit
    // with no session, before any other query runs.
    if (sessionEnded) window.location.assign(loginUrl(pathname));
  }, [sessionEnded, pathname]);

  if (isPending || sessionEnded) return <FullPageSpinner />;
  if (error) {
    return (
      <FullPageMessage title="Could not load your account">
        <p>{error.message}</p>
        <Button onClick={() => refetch()}>Try again</Button>
      </FullPageMessage>
    );
  }
  return <CurrentUserContext.Provider value={data}>{children}</CurrentUserContext.Provider>;
}

/** Render children only for users with `permission`; others go to their home page. */
export function RequirePermission({
  permission,
  children,
}: {
  permission: Permission;
  children: ReactNode;
}) {
  const can = useCan();
  const router = useRouter();
  const allowed = can(permission);

  useEffect(() => {
    if (!allowed) router.replace("/");
  }, [allowed, router]);

  return allowed ? children : null;
}

/** The page each user lands on after login. */
export function homePath(user: Me): string {
  return user.permissions.includes("drivers.manage") ? "/drivers" : "/me";
}
