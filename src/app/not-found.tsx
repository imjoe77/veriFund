import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { BrandMark } from "@/components/ui/brand-mark";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-6 text-center">
      <BrandMark className="mb-6 h-12 w-12 rounded-xl" />
      <p className="label-caps">404</p>
      <h1 className="mt-2 text-[28px] font-semibold tracking-[-0.025em] text-slate-900">
        This page could not be found
      </h1>
      <p className="mt-2.5 max-w-md text-[13.5px] leading-relaxed text-slate-500">
        The event, expense or report you are looking for may have been moved, or you may not have
        access to it.
      </p>
      <Button asChild className="mt-7">
        <Link href="/dashboard">
          <ArrowLeft className="h-4 w-4" /> Back to dashboard
        </Link>
      </Button>
    </div>
  );
}
