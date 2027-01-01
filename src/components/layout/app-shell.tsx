"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  LayoutDashboard,
  Menu,
  Receipt,
  ScanSearch,
  Settings,
  ShieldCheck,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";

import { NotificationBell } from "@/components/layout/notification-bell";
import { Avatar } from "@/components/ui/avatar";
import { BrandMark } from "@/components/ui/brand-mark";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ROLE_LABELS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { logoutAction } from "@/lib/actions/auth";

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  roles: Array<"ADMIN" | "ORGANIZER" | "VIEWER">;
  exact?: boolean;
};

const NAV_SECTIONS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: "Overview",
    items: [
      { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard, roles: ["ADMIN", "ORGANIZER", "VIEWER"], exact: true },
      { label: "Events", href: "/events", icon: CalendarDays, roles: ["ADMIN", "ORGANIZER", "VIEWER"] },
    ],
  },
  {
    title: "Finance",
    items: [
      { label: "Expenses", href: "/expenses", icon: Receipt, roles: ["ADMIN", "ORGANIZER", "VIEWER"] },
      { label: "Integrity review", href: "/review", icon: ScanSearch, roles: ["ADMIN"], exact: true },
      { label: "Ledger", href: "/ledger", icon: FileSpreadsheet, roles: ["ADMIN", "ORGANIZER", "VIEWER"] },
      { label: "Settlements", href: "/settlements", icon: ArrowLeftRight, roles: ["ADMIN", "ORGANIZER"] },
    ],
  },
  {
    title: "Intelligence",
    items: [
      { label: "Budget intelligence", href: "/intelligence", icon: BarChart3, roles: ["ADMIN"] },
      { label: "Reports", href: "/reports", icon: Activity, roles: ["ADMIN", "ORGANIZER", "VIEWER"] },
    ],
  },
  {
    title: "Administration",
    items: [
      { label: "User management", href: "/users", icon: Users, roles: ["ADMIN"] },
      { label: "Audit trail", href: "/audit", icon: ShieldCheck, roles: ["ADMIN"] },
      { label: "Settings", href: "/settings", icon: Settings, roles: ["ADMIN", "ORGANIZER", "VIEWER"] },
    ],
  },
];

export function AppShell({
  children,
  user,
}: {
  children: React.ReactNode;
  user: { name: string; email: string; role: "ADMIN" | "ORGANIZER" | "VIEWER" };
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  const sections = NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => item.roles.includes(user.role)),
  })).filter((section) => section.items.length > 0);

  const isActive = (item: NavItem) =>
    item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);

  const activeSection = sections.find((section) => section.items.some((item) => isActive(item)));
  const activeItem = activeSection?.items.find((item) => isActive(item));

  const sidebar = (
    <div className="flex h-full flex-col bg-white">
      <div className="flex h-16 items-center justify-between border-b border-slate-200/80 px-4">
        <Link
          href="/dashboard"
          className="flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
        >
          <BrandMark />
          <span>
            <span className="block text-[15px] font-semibold leading-none tracking-[-0.02em] text-slate-900">
              VeriFund
            </span>
            <span className="mt-1 block text-[9.5px] font-semibold uppercase tracking-[0.15em] text-slate-400">
              Event finance
            </span>
          </span>
        </Link>
        <button
          type="button"
          className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-5" aria-label="Primary">
        {sections.map((section) => (
          <div key={section.title}>
            <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.13em] text-slate-400">
              {section.title}
            </p>
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const active = isActive(item);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "group relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20",
                        active
                          ? "bg-primary/[0.06] font-semibold text-primary"
                          : "font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900",
                      )}
                    >
                      <span
                        className={cn(
                          "absolute inset-y-1.5 left-0 w-[3px] rounded-r-full bg-primary transition-opacity",
                          active ? "opacity-100" : "opacity-0",
                        )}
                        aria-hidden
                      />
                      <item.icon
                        className={cn(
                          "h-4 w-4 shrink-0 transition-colors",
                          active ? "text-primary" : "text-slate-400 group-hover:text-slate-600",
                        )}
                      />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-slate-200/80 p-3">
        <Link
          href="/settings"
          className="group flex items-center gap-2.5 rounded-lg p-2 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
        >
          <Avatar name={user.name} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[12.5px] font-medium leading-tight text-slate-900">
              {user.name}
            </span>
            <span className="mt-0.5 block truncate text-[11px] leading-tight text-slate-500">
              {ROLE_LABELS[user.role]}
            </span>
          </span>
          <Settings className="h-3.5 w-3.5 shrink-0 text-slate-300 transition-colors group-hover:text-slate-500" />
        </Link>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-background">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] border-r border-slate-200/80 bg-white lg:block">
        {sidebar}
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-navy-950/45 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
            aria-hidden
          />
          <aside className="absolute inset-y-0 left-0 w-[280px] border-r border-slate-200/80 bg-white shadow-panel">
            {sidebar}
          </aside>
        </div>
      ) : null}

      <div className="lg:pl-[248px]">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200/80 bg-white/85 px-4 backdrop-blur-md sm:px-6 lg:px-7 no-print">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 lg:hidden"
            aria-label="Open navigation"
          >
            <Menu className="h-4 w-4" />
          </button>

          <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-[12.5px] sm:flex">
            {activeSection ? (
              <>
                <span className="text-slate-500">{activeSection.title}</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300" />
              </>
            ) : null}
            <span className="truncate font-medium text-slate-900">{activeItem?.label ?? "VeriFund"}</span>
          </nav>
          <span className="truncate text-[13.5px] font-semibold text-slate-900 sm:hidden">
            {activeItem?.label ?? "VeriFund"}
          </span>

          <div className="ml-auto flex items-center gap-2">
            {user.role !== "VIEWER" ? <NotificationBell role={user.role} /> : null}
            {user.role !== "VIEWER" ? (
              <>
                <Button asChild size="sm" variant="emerald" className="hidden sm:inline-flex">
                  <Link href="/expenses/new">
                    <Receipt className="h-3.5 w-3.5" /> Submit expense
                  </Link>
                </Button>
                <Button asChild size="icon" variant="emerald" className="sm:hidden" aria-label="Submit expense">
                  <Link href="/expenses/new">
                    <Receipt />
                  </Link>
                </Button>
              </>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white py-1 pl-1 pr-2 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20">
                  <Avatar name={user.name} className="h-7 w-7" />
                  <span className="hidden sm:block">
                    <span className="block max-w-[130px] truncate text-[12.5px] font-medium leading-tight text-slate-900">
                      {user.name}
                    </span>
                    <span className="mt-0.5 block text-[10.5px] leading-tight text-slate-500">
                      {ROLE_LABELS[user.role]}
                    </span>
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel>Signed in</DropdownMenuLabel>
                <div className="px-2 pb-2">
                  <p className="truncate text-[12.5px] font-medium">{user.email}</p>
                  <p className="text-[11px] text-muted-foreground">{ROLE_LABELS[user.role]} account</p>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/settings">Profile &amp; settings</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/settings/security">Password &amp; security</Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <form action={logoutAction}>
                  <button type="submit" className="w-full">
                    <DropdownMenuItem className="text-red-700 focus:bg-red-50 focus:text-red-800">
                      Sign out
                    </DropdownMenuItem>
                  </button>
                </form>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 sm:py-8 lg:px-7">{children}</main>
        <footer className="mx-auto w-full max-w-[1400px] px-4 pb-8 text-[11px] leading-relaxed text-slate-400 sm:px-6 lg:px-7 no-print">
          VeriFund · Financial integrity and budget intelligence for event teams. Amounts shown in INR.
        </footer>
      </div>
    </div>
  );
}
