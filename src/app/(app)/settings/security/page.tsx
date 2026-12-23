import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { Clock, KeyRound, Laptop, LogOut, ShieldCheck } from "lucide-react";

import { SettingsNav } from "@/components/settings/settings-nav";
import { Alert } from "@/components/ui/alert";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import { changePasswordAction, revokeOtherSessionsAction } from "@/lib/actions/users";
import { SESSION_COOKIE, hashSessionToken, requireUser } from "@/lib/auth/session";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { db } from "@/lib/db";
import { pluralize } from "@/lib/utils";

export const metadata: Metadata = { title: "Password & security" };

export default async function SecuritySettingsPage() {
  const principal = await requireUser();
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  const currentHash = token ? hashSessionToken(token) : null;

  const [sessions, activity] = await Promise.all([
    db.session.findMany({
      where: { userId: principal.id },
      orderBy: { createdAt: "desc" },
    }),
    db.auditLog.findMany({
      where: { actorId: principal.id, action: { in: ["USER_LOGIN", "PASSWORD_CHANGED", "SESSIONS_REVOKED"] } },
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
  ]);

  const now = Date.now();
  const activeSessions = sessions.filter((session) => session.expiresAt.getTime() > now);
  const otherActive = activeSessions.filter((session) => session.tokenHash !== currentHash);
  const isAdmin = principal.role === "ADMIN";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Account security"
        title="Password & security"
        description="Change your password, review active sessions and revoke devices you no longer use. Session tokens are hashed in the database."
      />

      <SettingsNav current="security" isAdmin={isAdmin} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <KeyRound className="h-4 w-4" /> Change password
            </CardTitle>
            <CardDescription>Use at least 8 characters with a letter and a number.</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={changePasswordAction} submitLabel="Change password" pendingLabel="Updating…">
              <div className="space-y-1.5">
                <Label htmlFor="currentPassword">Current password</Label>
                <Input id="currentPassword" name="currentPassword" type="password" required autoComplete="current-password" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="newPassword">New password</Label>
                <Input id="newPassword" name="newPassword" type="password" required minLength={8} autoComplete="new-password" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="confirmPassword">Confirm new password</Label>
                <Input id="confirmPassword" name="confirmPassword" type="password" required minLength={8} autoComplete="new-password" />
              </div>
            </ActionForm>
            <Alert variant="warning" className="mt-4" title="All sessions are signed out">
              A successful password change revokes every session, including this one. You will be asked to sign in again.
            </Alert>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <Laptop className="h-4 w-4" /> Active sessions
              </CardTitle>
              <CardDescription>
                {pluralize(activeSessions.length, "active session")}, {otherActive.length} other than this device.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {sessions.length === 0 ? (
                <p className="text-[12.5px] text-muted-foreground">No sessions recorded.</p>
              ) : (
                <ul className="divide-y">
                  {sessions.map((session) => {
                    const isCurrent = session.tokenHash === currentHash;
                    const expired = session.expiresAt.getTime() <= now;
                    return (
                      <li key={session.id} className="flex items-start justify-between gap-2 py-2.5">
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 text-[12.5px] font-medium">
                            {isCurrent ? "This device" : "Signed-in device"}
                            {isCurrent ? <Badge variant="success">Current</Badge> : null}
                            {expired ? <Badge variant="muted">Expired</Badge> : null}
                          </p>
                          <p className="text-[11px] text-muted-foreground">Started {formatDateTime(session.createdAt)}</p>
                          <p className="text-[11px] text-muted-foreground">Expires {formatDateTime(session.expiresAt)}</p>
                        </div>
                        <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      </li>
                    );
                  })}
                </ul>
              )}
              {otherActive.length > 0 ? (
                <ActionForm action={revokeOtherSessionsAction} submitLabel="Revoke other sessions" submitVariant="destructive" className="pt-2">
                  <p className="text-[12px] text-muted-foreground">
                    Revoke {pluralize(otherActive.length, "other active session")}. This device stays signed in.
                  </p>
                </ActionForm>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4" /> Security policy
              </CardTitle>
              <CardDescription>How VeriFund protects your account.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-[12px] leading-relaxed text-muted-foreground">
              <p>Passwords are hashed with bcrypt and never stored or logged in plain text.</p>
              <p>Session cookies are HTTP-only, same-site and expire after 7 days.</p>
              <p>Role changes, password changes and session revocations are written to the audit trail.</p>
              <Button asChild variant="ghost" size="sm" className="px-0">
                <Link href="/audit">
                  <LogOut className="h-3.5 w-3.5" /> View my audit activity
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent security activity</CardTitle>
          <CardDescription>Sign-ins, password changes and session revocations on your account.</CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          {activity.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-muted-foreground">No security events recorded yet.</p>
          ) : (
            <ul className="divide-y">
              {activity.map((entry) => (
                <li key={entry.id} className="flex items-start justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-medium">{entry.description}</p>
                    <p className="text-[11px] text-muted-foreground">{entry.action.replaceAll("_", " ").toLowerCase()}</p>
                  </div>
                  <span className="shrink-0 text-[11px] text-muted-foreground">{formatRelative(entry.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
