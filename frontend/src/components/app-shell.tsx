"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2Icon,
  ChevronDownIcon,
  FileTextIcon,
  IdCardIcon,
  LogOutIcon,
  MenuIcon,
  MoonIcon,
  PackageIcon,
  SettingsIcon,
  SunIcon,
  TruckIcon,
  UserPlusIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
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
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { HeaderSearch } from "@/components/search/search-panel";
import * as api from "@/lib/api/endpoints";
import type { Permission } from "@/lib/api/types";
import { useCan, useCurrentUser } from "@/lib/auth";
import { queries } from "@/lib/queries";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

type Can = (p: Permission) => boolean;
type NavItem = {
  href: string;
  label: string | ((can: Can) => string);
  icon: LucideIcon;
  show: (can: Can) => boolean;
};

const NAV: NavItem[] = [
  // Everyone has loads: all of the organization's, or a driver's own.
  {
    href: "/loads",
    label: (can) => (can("loads.view_all") ? "Loads" : "My loads"),
    icon: PackageIcon,
    show: () => true,
  },
  // Everyone who uploads has a Documents page: it's where documents are deleted.
  { href: "/documents", label: "Documents", icon: FileTextIcon, show: (can) => can("documents.upload") },
  { href: "/drivers", label: "Drivers", icon: UsersIcon, show: (can) => can("drivers.manage") },
  { href: "/trucks", label: "Trucks", icon: TruckIcon, show: (can) => can("trucks.manage") },
  { href: "/join-requests", label: "Join requests", icon: UserPlusIcon, show: (can) => can("members.manage") },
  { href: "/organization", label: "Organization", icon: Building2Icon, show: (can) => can("organization.manage") },
  // Dispatchers who also drive see their record in Drivers.
  { href: "/me", label: "My profile", icon: IdCardIcon, show: (can) => !can("drivers.manage") },
];

function labelOf(item: NavItem, can: Can) {
  return typeof item.label === "string" ? item.label : item.label(can);
}

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

async function signOut(everywhere: boolean, clear: () => void) {
  try {
    await (everywhere ? api.auth.logoutAll() : api.auth.logout());
  } catch {
    if (everywhere) {
      toast.error("Could not sign out of your other devices. Try again.");
      return;
    }
    // Signing out of this device still clears local state below.
  }
  clear();
  // A full page load (not router.push) drops every in-memory trace of the session.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/login");
}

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
  const clear = () => queryClient.clear();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="gap-1 px-1.5" aria-label={`Account: ${user.full_name}`}>
          <span
            aria-hidden
            className="flex size-6 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground"
          >
            {initials(user.full_name)}
          </span>
          <ChevronDownIcon className="hidden sm:block" />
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
        <DropdownMenuItem onSelect={() => signOut(false, clear)}>Log out</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => signOut(true, clear)}>Log out of all devices</DropdownMenuItem>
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

/** The navigation drawer for small screens (below lg), opened by the menu button. */
function MobileNav({ items, open, onOpenChange }: { items: NavItem[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  const can = useCan();
  const user = useCurrentUser();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const close = () => onOpenChange(false);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left">
        <div className="flex h-14 items-center gap-2 border-b px-4">
          <TruckIcon className="size-5" />
          <SheetTitle>Dispatch Assistant</SheetTitle>
        </div>
        <nav aria-label="Main" className="flex flex-1 flex-col gap-1 overflow-y-auto p-3">
          {items.map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={close}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                  active && "bg-muted text-foreground",
                )}
              >
                <Icon className="size-4" />
                {labelOf(item, can)}
                {item.href === "/join-requests" && <PendingCount />}
              </Link>
            );
          })}
        </nav>
        <div className="flex flex-col gap-1 border-t p-3">
          <div className="px-3 py-2">
            <p className="truncate text-sm font-medium">{user.full_name}</p>
            <SheetDescription className="truncate text-xs">
              {user.email} · {user.organization.name}
            </SheetDescription>
          </div>
          <Link
            href="/settings"
            onClick={close}
            className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <SettingsIcon className="size-4" /> Settings
          </Link>
          <button
            type="button"
            onClick={() => signOut(false, () => queryClient.clear())}
            className="flex items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <LogOutIcon className="size-4" /> Log out
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const can = useCan();
  const pathname = usePathname();
  const items = NAV.filter((item) => item.show(can));
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4 lg:gap-4">
          <Button
            variant="ghost"
            size="icon"
            className="-ml-2 lg:hidden"
            aria-label="Open menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
          >
            <MenuIcon />
          </Button>
          <Link href="/" className="flex min-w-0 items-center gap-2 font-semibold">
            <TruckIcon className="size-5 shrink-0" />
            <span className="truncate lg:hidden xl:inline">Dispatch Assistant</span>
          </Link>
          <nav aria-label="Main" className="hidden flex-1 gap-1 lg:flex">
            {items.map((item) => {
              const active = isActive(pathname, item.href);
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
                  {labelOf(item, can)}
                  {item.href === "/join-requests" && <PendingCount />}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-1 lg:ml-0 lg:gap-2">
            <HeaderSearch />
            <ThemeToggle />
            <UserMenu />
          </div>
        </div>
      </header>
      <MobileNav items={items} open={menuOpen} onOpenChange={setMenuOpen} />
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
    <div className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
