import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, Receipt, ShieldCheck } from "lucide-react";

import { BrandMark } from "@/components/ui/brand-mark";
import { getPrincipal } from "@/lib/auth/session";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const principal = await getPrincipal();
  if (principal) redirect("/dashboard");

  return (
    <div className="grid min-h-screen bg-white lg:grid-cols-[minmax(0,1.04fr)_minmax(0,0.96fr)]">
      <aside className="relative hidden overflow-hidden bg-navy-950 text-white lg:flex lg:flex-col">
        <div className="auth-grid pointer-events-none absolute inset-0" aria-hidden />
        <div
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_55%_at_18%_8%,rgba(16,185,129,0.10),transparent_70%)]"
          aria-hidden
        />

        <div className="relative z-10 flex items-center gap-3 px-10 pt-10 xl:px-14">
          <BrandMark tone="onDark" className="h-9 w-9" />
          <div>
            <p className="text-[16px] font-semibold leading-none tracking-[-0.02em]">VeriFund</p>
            <p className="mt-1.5 text-[10px] font-medium uppercase tracking-[0.16em] text-white/40">
              Event finance
            </p>
          </div>
        </div>

        <div className="relative z-10 my-auto px-10 py-10 xl:px-14">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-300/80">
            Receipt-verified event finance
          </p>
          <h1 className="mt-4 max-w-lg text-[38px] font-semibold leading-[1.06] tracking-[-0.03em] xl:text-[44px]">
            Every rupee accounted for.
            <span className="block text-white/40">Every claim verified.</span>
          </h1>
          <p className="mt-5 max-w-md text-[14px] leading-relaxed text-white/60">
            VeriFund runs event money the way a finance team would: receipts are checked before they
            enter the books, every movement lands in an append-only ledger, and overruns surface
            while there is still time to act.
          </p>

          <div className="mt-10 max-w-[420px] rounded-2xl border border-white/10 bg-white/[0.045] p-5 shadow-[0_28px_70px_-32px_rgba(0,0,0,0.75)] backdrop-blur-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/45">
                <Receipt className="h-3.5 w-3.5" /> Receipt check
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                <CheckCircle2 className="h-3 w-3" /> Verified
              </span>
            </div>

            <div className="mt-4 rounded-xl border border-white/10 bg-navy-950/70 p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="truncate text-[13.5px] font-medium text-white">A2B Caterers · final invoice</p>
                  <p className="mt-1 text-[11.5px] text-white/45">Document scan · receipt detected</p>
                </div>
                <p className="shrink-0 font-mono text-[13px] font-medium tabular-nums text-white">₹15,000.00</p>
              </div>
              <div className="mt-4 flex items-center gap-2 border-t border-white/[0.07] pt-3">
                <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-white/45">
                  SHA-256
                </span>
                <span className="truncate font-mono text-[10.5px] text-white/40">9f2c4e71b0…c3a71b</span>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-white/45">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400/80" /> Duplicate scan clear
              </span>
              <span>Posted to ledger</span>
            </div>
          </div>

          <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[11.5px] text-white/40">
            <li>Integrity rules on every claim</li>
            <li>Role-based approvals</li>
            <li>Append-only ledger</li>
          </ul>
        </div>

        <div className="relative z-10 flex items-center justify-between gap-4 border-t border-white/[0.07] px-10 py-5 text-[11px] text-white/35 xl:px-14">
          <span>Built for event teams</span>
          <span>Amounts in INR</span>
        </div>
      </aside>

      <main className="flex flex-col bg-slate-50/70">
        <div className="flex items-center justify-between gap-4 px-5 py-5 sm:px-8 lg:px-10">
          <Link href="/" className="flex items-center gap-2.5 lg:hidden">
            <BrandMark />
            <span className="text-[15px] font-semibold tracking-[-0.02em] text-slate-900">VeriFund</span>
          </Link>
          <p className="ml-auto hidden text-[12px] text-slate-500 sm:block">
            Need access? <span className="font-medium text-slate-700">Ask your event administrator.</span>
          </p>
        </div>
        <div className="flex flex-1 items-center justify-center px-4 pb-14 pt-2 sm:px-8">
          <div className="w-full max-w-[420px] rounded-2xl border border-slate-200/80 bg-white p-6 shadow-panel sm:p-8">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
