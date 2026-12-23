import type { Metadata } from "next";
import Link from "next/link";

import { PasswordInput } from "@/components/auth/password-input";
import { ActionForm } from "@/components/ui/action-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { registerAction } from "@/lib/actions/auth";

export const metadata: Metadata = { title: "Create account" };

export default function RegisterPage() {
  return (
    <div>
      <div className="mb-7">
        <h2 className="text-[24px] font-semibold tracking-[-0.025em] text-slate-900">Create your account</h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-slate-500">
          Join an event team. An administrator will assign you to events.
        </p>
      </div>

      <ActionForm
        action={registerAction}
        submitLabel="Create account"
        pendingLabel="Creating account…"
        fullWidthSubmit
        className="space-y-4"
      >
        <div className="space-y-1.5">
          <Label htmlFor="name">Full name</Label>
          <Input
            id="name"
            name="name"
            placeholder="Priya Sharma"
            autoComplete="name"
            required
            minLength={2}
            maxLength={80}
            className="h-10"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="email">Email address</Label>
          <Input
            id="email"
            name="email"
            type="email"
            placeholder="you@college.edu"
            autoComplete="email"
            required
            className="h-10"
          />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="password">Password</Label>
            <PasswordInput
              id="password"
              name="password"
              autoComplete="new-password"
              placeholder="Min. 8 characters"
              className="h-10"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirmPassword">Confirm password</Label>
            <PasswordInput
              id="confirmPassword"
              name="confirmPassword"
              autoComplete="new-password"
              placeholder="Repeat password"
              className="h-10"
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="role">How will you use VeriFund?</Label>
          <Select id="role" name="role" defaultValue="ORGANIZER" className="h-10">
            <option value="ORGANIZER">Organizer — submit and track expenses</option>
            <option value="VIEWER">Viewer — read-only summaries</option>
          </Select>
          <p className="text-[11.5px] leading-relaxed text-slate-500">
            Administrator accounts are created by an existing administrator.
          </p>
        </div>
        <p className="text-[11.5px] leading-relaxed text-slate-500">
          By creating an account you agree to keep financial records accurate. VeriFund records all
          financial actions in an audit trail.
        </p>
      </ActionForm>

      <p className="mt-6 text-center text-[12.5px] text-slate-500">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-primary underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
