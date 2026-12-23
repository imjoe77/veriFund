import type { Metadata } from "next";
import { Plus, ShieldCheck, UserCheck, UserCog, UserRound, Users, UserX } from "lucide-react";

import { ActionDialog } from "@/components/ui/action-dialog";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { StatCard } from "@/components/ui/stat-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createUserAction, toggleUserActiveAction, updateUserRoleAction } from "@/lib/actions/users";
import { requireAdmin } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/constants";
import { db } from "@/lib/db";
import { pluralize } from "@/lib/utils";

export const metadata: Metadata = { title: "User management" };

const ROLES = ["ADMIN", "ORGANIZER", "VIEWER"] as const;

export default async function UsersPage() {
  const admin = await requireAdmin();

  const users = await db.user.findMany({
    include: { _count: { select: { memberships: true, expenses: true, sessions: true } } },
    orderBy: [{ role: "asc" }, { name: "asc" }],
  });

  const active = users.filter((user) => user.isActive).length;
  const admins = users.filter((user) => user.role === "ADMIN").length;
  const organizers = users.filter((user) => user.role === "ORGANIZER").length;
  const viewers = users.filter((user) => user.role === "VIEWER").length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="User management"
        description="Create accounts, assign roles and deactivate access. Roles are enforced on the server for every page, action and export."
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total accounts" value={users.length} hint={`${active} active`} icon={<Users className="h-4 w-4" />} accent="indigo" />
        <StatCard label="Administrators" value={admins} hint="Full review and configuration rights" icon={<ShieldCheck className="h-4 w-4" />} accent="emerald" />
        <StatCard label="Organizers" value={organizers} hint="Can submit claims and record income" icon={<UserRound className="h-4 w-4" />} accent="amber" />
        <StatCard label="Viewers" value={viewers} hint="Read-only verified finances" icon={<UserCog className="h-4 w-4" />} accent="slate" />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <div>
              <CardTitle>Accounts</CardTitle>
              <CardDescription>Role changes and deactivations are recorded in the audit trail.</CardDescription>
            </div>
            <Badge variant="outline">{pluralize(users.length, "user")}</Badge>
          </CardHeader>
          <CardContent className="pt-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="px-3 first:pl-5">Person</TableHead>
                  <TableHead className="px-3">Role</TableHead>
                  <TableHead className="px-3">Access</TableHead>
                  <TableHead className="px-3">Status</TableHead>
                  <TableHead className="px-3 text-right last:pr-5">Manage</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user) => {
                  const isSelf = user.id === admin.id;
                  return (
                    <TableRow key={user.id} className={user.isActive ? undefined : "opacity-60"}>
                      <TableCell className="px-3 first:pl-5">
                        <p className="font-medium">
                          {user.name}
                          {isSelf ? <span className="ml-1.5 text-[10.5px] font-normal text-muted-foreground">(you)</span> : null}
                        </p>
                        <p className="text-[11px] text-muted-foreground">{user.email}</p>
                      </TableCell>
                      <TableCell className="px-3">
                        <StatusBadge status={user.role} />
                      </TableCell>
                      <TableCell className="px-3 text-[12px] text-muted-foreground">
                        <p className="text-slate-700">{user.role === "ADMIN" ? "All events" : pluralize(user._count.memberships, "event")}</p>
                        <p className="text-[11px]">{pluralize(user._count.expenses, "claim")}</p>
                      </TableCell>
                      <TableCell className="px-3">
                        <Badge variant={user.isActive ? "success" : "muted"}>{user.isActive ? "Active" : "Deactivated"}</Badge>
                      </TableCell>
                      <TableCell className="px-3 text-right last:pr-5">
                        {isSelf ? (
                          <span className="text-[11px] text-muted-foreground">Manage in settings</span>
                        ) : (
                          <div className="flex items-center justify-end gap-1">
                            <ActionDialog
                              trigger={
                                <Button variant="outline" size="sm">
                                  <UserCog className="h-3.5 w-3.5" /> Role
                                </Button>
                              }
                              title={`Change role for ${user.name}`}
                              description="Administrators can review and configure everything. Organizers can submit claims and record income. Viewers can only read verified finances."
                              action={updateUserRoleAction}
                              submitLabel="Update role"
                            >
                              <input type="hidden" name="userId" value={user.id} />
                              <div className="space-y-1.5">
                                <Label htmlFor={`role-${user.id}`}>Role</Label>
                                <Select id={`role-${user.id}`} name="role" defaultValue={user.role}>
                                  {ROLES.map((role) => (
                                    <option key={role} value={role}>
                                      {ROLE_LABELS[role]}
                                    </option>
                                  ))}
                                </Select>
                              </div>
                            </ActionDialog>
                            <ActionDialog
                              trigger={
                                <Button variant="ghost" size="sm" className={user.isActive ? "text-red-700 hover:bg-red-50 hover:text-red-800" : undefined}>
                                  {user.isActive ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                                  {user.isActive ? "Deactivate" : "Activate"}
                                </Button>
                              }
                              title={`${user.isActive ? "Deactivate" : "Activate"} ${user.name}?`}
                              description={
                                user.isActive
                                  ? "The account will be signed out and blocked from signing in. Existing records are retained and attributed to the user."
                                  : "The account will be able to sign in again with its existing password."
                              }
                              action={toggleUserActiveAction}
                              submitLabel={user.isActive ? "Deactivate" : "Activate"}
                              submitVariant={user.isActive ? "destructive" : "emerald"}
                            >
                              <input type="hidden" name="userId" value={user.id} />
                            </ActionDialog>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <Plus className="h-4 w-4" /> Add a user
            </CardTitle>
            <CardDescription>Passwords are hashed with bcrypt. The user can change it later.</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={createUserAction} submitLabel="Create user" pendingLabel="Creating…" resetOnSuccess>
              <div className="space-y-1.5">
                <Label htmlFor="name">Full name</Label>
                <Input id="name" name="name" required maxLength={80} placeholder="e.g. Ananya Rao" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <Input id="email" name="email" type="email" required placeholder="name@college.edu" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password">Temporary password</Label>
                <Input id="password" name="password" type="password" required minLength={8} placeholder="At least 8 characters" autoComplete="new-password" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="role">Role</Label>
                <Select id="role" name="role" defaultValue="ORGANIZER">
                  {ROLES.map((role) => (
                    <option key={role} value={role}>
                      {ROLE_LABELS[role]}
                    </option>
                  ))}
                </Select>
              </div>
            </ActionForm>
            <div className="mt-4 rounded-lg bg-muted/60 p-3 text-[11.5px] leading-relaxed text-muted-foreground">
              Event access is granted separately from the global role. Add organizers and viewers to an event from its team
              page.
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
