import type { Metadata } from "next";
import Link from "next/link";

import { DemoLogin } from "@/components/auth/demo-login";
import { PasswordInput } from "@/components/auth/password-input";
import { ActionForm } from "@/components/ui/action-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { loginAction } from "@/lib/actions/auth";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <div>
      <div className="mb-7">
        <h2 className="text-[24px] font-semibold tracking-[-0.025em] text-slate-900">Sign in to VeriFund</h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-slate-500">
          Use your organizer, viewer or administrator account.
        </p>
      </div>

      <ActionForm
        action={loginAction}
        submitLabel="Sign in"
        pendingLabel="Signing in…"
        fullWidthSubmit
        className="space-y-4"
      >
        <div className="space-y-1.5">
          <Label htmlFor="email">Email address</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@college.edu"
            required
            className="h-10"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="password">Password</Label>
          <PasswordInput
            id="password"
            name="password"
            autoComplete="current-password"
            placeholder="••••••••"
            className="h-10"
          />
        </div>
      </ActionForm>

      <div className="mt-7">
        <DemoLogin />
      </div>

      <p className="mt-6 text-center text-[12.5px] text-slate-500">
        New to VeriFund?{" "}
        <Link href="/register" className="font-semibold text-primary underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}
