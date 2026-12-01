"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDownIcon, MoonIcon, SettingsIcon, SunIcon, TruckIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { HeaderSearch } from "@/components/search/search-panel";
import * as api from "@/lib/api/endpoints";
import type { Permission } from "@/lib/api/types";
import { useCan, useCurrentUser } from "@/lib/auth";
import { queries } from "@/lib/queries";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

type Can = (p: Permission) => boolean;
type NavItem = { href: string; label: string | ((can: Can) => string); show: (can: Can) => boolean };

const NAV: NavItem[] = [
  // Everyone has loads: all of the organization's, or a driver's own.
  {
    href: "/loads",
    label: (can) => (can("loads.view_all") ? "Loads" : "My loads"),
    show: () => true,
  },
  // Everyone who uploads has a Documents page: it's where documents are deleted.
  { href: "/documents", label: "Documents", show: (can) => can("documents.upload") },
  { href: "/drivers", label: "Drivers", show: (can) => can("drivers.manage") },
  { href: "/trucks", label: "Trucks", show: (can) => can("trucks.manage") },
  { href: "/join-requests", label: "Join requests", show: (can) => can("members.manage") },
  { href: "/organization", label: "Organization", show: (can) => can("organization.manage") },
  // Dispatchers who also drive see their record in Drivers.
  { href: "/me", label: "My profile", show: (can) => !can("drivers.manage") },
];

function PendingCount() {
  const { data } = useQuery(queries.joinRequests());
  if (!data?.length) return null;
  return (
    <Badge className="ml-1.5 h-5 min-w-5 px-1.5" aria-label={`${data.length} pending`}>
      {data.length}
    </Badge>
  );
}

function UserMenu() {
  const user = useCurrentUser();
  const queryClient = useQueryClient();

  async function signOut(everywhere: boolean) {
    try {
      await (everywhere ? api.auth.logoutAll() : api.auth.logout());
    } catch {
      if (everywhere) {
        toast.error("Could not sign out of your other devices. Try again.");
        return;
      }
      // Signing out of this device still clears local state below.
    }
    queryClient.clear();
    // A full page load (not router.push) drops every in-memory trace of the session.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/login");
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="gap-1">
          <span className="max-w-40 truncate">{user.full_name}</span>
          <ChevronDownIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="truncate">{user.full_name}</span>
          <span className="truncate text-xs font-normal text-muted-foreground">{user.email}</span>
          <span className="truncate text-xs font-normal text-muted-foreground">
            {user.organization.name}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <SettingsIcon /> Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => signOut(false)}>Log out</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => signOut(true)}>Log out of all devices</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Quick switch between light and dark; Settings also offers "System". */
function ThemeToggle() {
  const { setTheme } = useTheme();
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Toggle dark mode"
      title="Toggle dark mode"
      onClick={() => setTheme(document.documentElement.classList.contains("dark") ? "light" : "dark")}
    >
      {/* CSS picks the icon, so it is right before hydration too. */}
      <MoonIcon className="dark:hidden" />
      <SunIcon className="hidden dark:block" />
    </Button>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const can = useCan();
  const pathname = usePathname();
  const items = NAV.filter((item) => item.show(can));

  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b bg-background">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
          <Link href="/" className="flex items-center gap-2 font-semibold">
            <TruckIcon className="size-5" />
            <span className="hidden sm:inline">Dispatch Assistant</span>
          </Link>
          <nav aria-label="Main" className="flex flex-1 gap-1 overflow-x-auto">
            {items.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex shrink-0 items-center rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                    active && "bg-muted text-foreground",
                  )}
                >
                  {typeof item.label === "string" ? item.label : item.label(can)}
                  {item.href === "/join-requests" && <PendingCount />}
                </Link>
              );
            })}
          </nav>
          <HeaderSearch />
          <ThemeToggle />
          <UserMenu />
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </div>
  );
}
