import Link from "next/link";
import { KeyRound, ShieldCheck, UserRound } from "lucide-react";

import { cn } from "@/lib/utils";

const ITEMS = [
  { key: "profile", label: "Profile", href: "/settings", icon: UserRound, adminOnly: false },
  { key: "security", label: "Password & security", href: "/settings/security", icon: KeyRound, adminOnly: false },
  { key: "verification", label: "Integrity rules", href: "/settings/verification", icon: ShieldCheck, adminOnly: true },
] as const;

export function SettingsNav({ current, isAdmin }: { current: (typeof ITEMS)[number]["key"]; isAdmin: boolean }) {
  return (
    <div className="flex flex-wrap gap-1 rounded-xl border border-slate-200/80 bg-white p-1 shadow-card">
      {ITEMS.filter((item) => !item.adminOnly || isAdmin).map((item) => {
        const active = item.key === current;
        return (
          <Link
            key={item.key}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20",
              active
                ? "bg-primary/[0.07] font-semibold text-primary"
                : "font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900",
            )}
          >
            <item.icon className="h-3.5 w-3.5" />
            {item.label}
          </Link>
        );
      })}
    </div>
  );
}
