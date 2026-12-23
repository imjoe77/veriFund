import type { Metadata } from "next";
import Link from "next/link";
import { Activity, ArrowRight, CalendarDays, KeyRound, Receipt, ShieldCheck, UserRound, Users } from "lucide-react";

import { SettingsNav } from "@/components/settings/settings-nav";
import { Alert } from "@/components/ui/alert";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { updateProfileAction } from "@/lib/actions/users";
import { requireUser } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/constants";
import { formatDate } from "@/lib/dates";
import { db } from "@/lib/db";
import { pluralize } from "@/lib/utils";

export const metadata: Metadata = { title: "Profile & settings" };

export default async function SettingsPage() {
  const principal = await requireUser();
  const user = await db.user.findUniqueOrThrow({
    where: { id: principal.id },
    include: {
      _count: { select: { memberships: true, expenses: true, sessions: true, auditLogs: true, settlements: true } },
    },
  });
  const isAdmin = principal.role === "ADMIN";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Account"
        title="Profile & settings"
        description="Update your identity, review your access and manage the security of your VeriFund account."
      />

      <SettingsNav current="profile" isAdmin={isAdmin} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <UserRound className="h-4 w-4" /> Profile details
            </CardTitle>
            <CardDescription>Your name appears on claims, ledger entries and audit records.</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={updateProfileAction} submitLabel="Save profile" pendingLabel="Saving…">
              <div className="space-y-1.5">
                <Label htmlFor="name">Full name</Label>
                <Input id="name" name="name" defaultValue={user.name} required maxLength={80} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="email">Email address</Label>
                <Input id="email" name="email" type="email" defaultValue={user.email} required />
                <p className="text-[11.5px] text-muted-foreground">
                  Changing your email changes the sign-in identifier immediately. It must remain unique.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="role">Role</Label>
                <Input id="role" value={ROLE_LABELS[user.role]} disabled readOnly />
                <p className="text-[11.5px] text-muted-foreground">
                  Only an administrator can change roles. Contact one if your responsibilities change.
                </p>
              </div>
            </ActionForm>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Account summary</CardTitle>
              <CardDescription>Your access at a glance.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] text-muted-foreground">Role</span>
                <StatusBadge status={user.role} />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] text-muted-foreground">Status</span>
                <Badge variant={user.isActive ? "success" : "muted"}>{user.isActive ? "Active" : "Deactivated"}</Badge>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] text-muted-foreground">Member since</span>
                <span className="text-[12.5px] font-medium">{formatDate(user.createdAt, "d MMM yyyy")}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] text-muted-foreground">Event access</span>
                <span className="text-[12.5px] font-medium">{user.role === "ADMIN" ? "All events" : pluralize(user._count.memberships, "event")}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] text-muted-foreground">Claims submitted</span>
                <span className="text-[12.5px] font-medium">{user._count.expenses}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] text-muted-foreground">Active sessions</span>
                <span className="text-[12.5px] font-medium">{user._count.sessions}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] text-muted-foreground">Audit records</span>
                <span className="text-[12.5px] font-medium">{user._count.auditLogs}</span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <KeyRound className="h-4 w-4" /> Security
              </CardTitle>
              <CardDescription>Passwords, active devices and session revocation.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <Button asChild variant="outline" size="sm" className="w-full justify-between">
                <Link href="/settings/security">
                  Password &amp; security <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
              <p className="text-[11.5px] text-muted-foreground">
                Sessions expire after 7 days. Changing your password signs every device out.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>

      {principal.role === "VIEWER" ? (
        <Alert variant="info" title="Viewer access">
          Your account can read verified income and expenditure, budget intelligence and reports. Pending or flagged claims and
          individual reimbursement records are hidden. Ask an administrator for event access if a dashboard is empty.
        </Alert>
      ) : null}

      {isAdmin ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4" /> Administrator tools
            </CardTitle>
            <CardDescription>Configuration and oversight available to your role.</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <Button asChild variant="outline" className="h-auto justify-start gap-2 py-2.5">
              <Link href="/settings/verification">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                <span className="text-left">
                  <span className="block text-[12.5px] font-medium">Integrity rules</span>
                  <span className="block text-[10.5px] text-muted-foreground">Weights and thresholds</span>
                </span>
              </Link>
            </Button>
            <Button asChild variant="outline" className="h-auto justify-start gap-2 py-2.5">
              <Link href="/users">
                <Users className="h-4 w-4 text-primary" />
                <span className="text-left">
                  <span className="block text-[12.5px] font-medium">User management</span>
                  <span className="block text-[10.5px] text-muted-foreground">Roles and access</span>
                </span>
              </Link>
            </Button>
            <Button asChild variant="outline" className="h-auto justify-start gap-2 py-2.5">
              <Link href="/audit">
                <Activity className="h-4 w-4 text-amber-600" />
                <span className="text-left">
                  <span className="block text-[12.5px] font-medium">Audit trail</span>
                  <span className="block text-[10.5px] text-muted-foreground">Every privileged action</span>
                </span>
              </Link>
            </Button>
            <Button asChild variant="outline" className="h-auto justify-start gap-2 py-2.5">
              <Link href="/reports">
                <Receipt className="h-4 w-4 text-slate-600" />
                <span className="text-left">
                  <span className="block text-[12.5px] font-medium">Reports</span>
                  <span className="block text-[10.5px] text-muted-foreground">Printable board pack</span>
                </span>
              </Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <CalendarDays className="h-4 w-4" /> Your events
            </CardTitle>
            <CardDescription>Access is granted per event by an administrator.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant="outline" size="sm">
              <Link href="/events">
                Browse my events <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
