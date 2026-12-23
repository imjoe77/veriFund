"use client";

import { useMemo, useState } from "react";
import { Plus, Search, Trash2, UserPlus, Users, X } from "lucide-react";

import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { ActionResult } from "@/lib/actions/types";

type MemberRow = { key: string; userId: string; role: "ORGANIZER" | "VIEWER" };

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

export function TeamEditor({
  eventId,
  action,
  users,
  members,
}: {
  eventId: string;
  action: (formData: FormData) => Promise<ActionResult>;
  users: Array<{ id: string; name: string; email: string; role: string }>;
  members: Array<{ userId: string; role: "ORGANIZER" | "VIEWER"; name: string; email: string }>;
}) {
  const [rows, setRows] = useState<MemberRow[]>(
    members.map((member) => ({ key: member.userId, userId: member.userId, role: member.role })),
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");

  const assigned = useMemo(() => new Set(rows.map((row) => row.userId)), [rows]);
  const available = useMemo(() => users.filter((user) => !assigned.has(user.id)), [users, assigned]);
  const filteredAvailable = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return available;
    return available.filter(
      (user) => user.name.toLowerCase().includes(term) || user.email.toLowerCase().includes(term),
    );
  }, [available, query]);

  function addUser(user: (typeof users)[number]) {
    setRows((previous) => [
      ...previous,
      {
        key: `${user.id}-${Date.now()}`,
        userId: user.id,
        role: user.role === "VIEWER" ? "VIEWER" : "ORGANIZER",
      },
    ]);
    setPickerOpen(false);
    setQuery("");
  }

  function togglePicker() {
    setPickerOpen((open) => {
      if (open) setQuery("");
      return !open;
    });
  }

  return (
    <ActionForm action={action} submitLabel="Save event team" pendingLabel="Saving team…" className="space-y-4">
      <input type="hidden" name="eventId" value={eventId} />

      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          No organizers or viewers are assigned to this event yet. Click &ldquo;Add member&rdquo; to pick people from the list.
        </p>
      ) : (
        <div className="space-y-2.5">
          {rows.map((row) => {
            const user = users.find((candidate) => candidate.id === row.userId);
            return (
              <div key={row.key} className="flex flex-col gap-2 rounded-lg border bg-white p-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium">{user?.name ?? "Unknown user"}</p>
                  <p className="truncate text-[11.5px] text-muted-foreground">{user?.email}</p>
                </div>
                <Select
                  name="memberRole"
                  value={row.role}
                  onChange={(event) =>
                    setRows((previous) =>
                      previous.map((item) =>
                        item.key === row.key
                          ? { ...item, role: event.target.value === "VIEWER" ? "VIEWER" : "ORGANIZER" }
                          : item,
                      ),
                    )
                  }
                  className="sm:w-40"
                >
                  <option value="ORGANIZER">Organizer</option>
                  <option value="VIEWER">Viewer</option>
                </Select>
                <input type="hidden" name="memberUserId" value={row.userId} />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setRows((previous) => previous.filter((item) => item.key !== row.key))}
                  aria-label="Remove member"
                >
                  <Trash2 className="h-4 w-4 text-muted-foreground" />
                </Button>
              </div>
            );
          })}
        </div>
      )}

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={togglePicker}
            disabled={!pickerOpen && available.length === 0}
            aria-expanded={pickerOpen}
            aria-controls="available-members-panel"
          >
            {pickerOpen ? (
              <>
                <X className="h-3.5 w-3.5" /> Close list
              </>
            ) : (
              <>
                <UserPlus className="h-3.5 w-3.5" /> Add member
              </>
            )}
          </Button>
          <span className="text-[11.5px] text-muted-foreground">
            <Users className="mr-1 inline h-3.5 w-3.5" />
            {rows.length} assigned · {available.length} available
          </span>
        </div>

        {pickerOpen ? (
          <div id="available-members-panel" className="rounded-xl border bg-white p-3 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12.5px] font-semibold">Select a person to add to this event</p>
              <span className="text-[11px] text-muted-foreground">
                Click a person to add them
              </span>
            </div>

            <div className="relative mt-2.5">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search users by name or email…"
                aria-label="Search available users"
                className="pl-8"
              />
            </div>

            {available.length === 0 ? (
              <p className="mt-3 rounded-lg border border-dashed px-3 py-6 text-center text-[12px] text-muted-foreground">
                Every active organizer and viewer is already assigned to this event.
              </p>
            ) : filteredAvailable.length === 0 ? (
              <p className="mt-3 rounded-lg border border-dashed px-3 py-6 text-center text-[12px] text-muted-foreground">
                No available users match &ldquo;{query.trim()}&rdquo;.
              </p>
            ) : (
              <ul className="mt-2.5 max-h-72 space-y-1 overflow-y-auto pr-1" aria-label="Available users">
                {filteredAvailable.map((user) => (
                  <li key={user.id}>
                    <button
                      type="button"
                      onClick={() => addUser(user)}
                      className="flex w-full items-center gap-3 rounded-lg border border-transparent px-2.5 py-2 text-left transition-colors hover:border-primary/30 hover:bg-primary/5 focus-visible:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary">
                        {initials(user.name) || "?"}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium">{user.name}</span>
                        <span className="block truncate text-[11.5px] text-muted-foreground">{user.email}</span>
                      </span>
                      <Badge variant={user.role === "VIEWER" ? "muted" : "info"}>
                        {user.role.toLowerCase()}
                      </Badge>
                      <Plus className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <p className="mt-2 text-[11px] text-muted-foreground">
              Only active organizers and viewers are listed. Administrators always have review access and do not need to be assigned.
            </p>
          </div>
        ) : null}
      </div>

      <p className="text-[11.5px] text-muted-foreground">
        Organizers can submit expenses, record contributions and request budget reallocations. Viewers see approved financials only.
        Administrators always have review access and do not need to be assigned.
      </p>
    </ActionForm>
  );
}
