"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, Loader2, ShieldCheck, UserCog } from "lucide-react";
import { toast } from "sonner";

import { demoLoginAction } from "@/lib/actions/auth";

const ACCOUNTS = [
  {
    role: "admin" as const,
    label: "Administrator",
    email: "admin@verifund.dev",
    icon: ShieldCheck,
  },
  {
    role: "organizer" as const,
    label: "Organizer",
    email: "priya@verifund.dev",
    icon: UserCog,
  },
  {
    role: "viewer" as const,
    label: "Viewer",
    email: "viewer@verifund.dev",
    icon: Eye,
  },
];

export function DemoLogin() {
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function signIn(role: (typeof ACCOUNTS)[number]["role"]) {
    startTransition(async () => {
      const result = await demoLoginAction(role);
      if (result.ok) {
        toast.success(result.message ?? "Signed in.");
        router.push(result.redirectTo ?? "/dashboard");
      } else {
        toast.error(result.message ?? "Demo login failed.");
      }
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <span className="h-px flex-1 bg-slate-200" />
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-slate-400">
          or use a demo account
        </span>
        <span className="h-px flex-1 bg-slate-200" />
      </div>

      <div className="space-y-1.5">
        {ACCOUNTS.map((account) => (
          <button
            key={account.role}
            type="button"
            onClick={() => signIn(account.role)}
            disabled={pending}
            className="group flex w-full items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-left transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 disabled:opacity-60"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500 transition-colors group-hover:bg-primary/[0.07] group-hover:text-primary">
              {pending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <account.icon className="h-4 w-4" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium leading-tight text-slate-900">
                {account.label}
              </span>
              <span className="mt-1 block truncate font-mono text-[11px] leading-tight text-slate-500">
                {account.email}
              </span>
            </span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-300 transition-all group-hover:translate-x-0.5 group-hover:text-slate-600" />
          </button>
        ))}
      </div>

      <p className="text-center text-[11px] leading-relaxed text-slate-400">
        Passwords: <span className="font-mono text-slate-500">Admin@1234</span> ·{" "}
        <span className="font-mono text-slate-500">Organizer@1234</span> ·{" "}
        <span className="font-mono text-slate-500">Viewer@1234</span>
      </p>
    </div>
  );
}
