import type { ReactNode } from "react";
import { Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

export function EventFilter({
  events,
  eventId,
  allLabel,
  children,
}: {
  events: Array<{ id: string; name: string }>;
  eventId?: string;
  allLabel?: string;
  children?: ReactNode;
}) {
  return (
    <form method="get" className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      <Select name="eventId" defaultValue={eventId ?? ""} className="sm:w-64" aria-label="Filter by event">
        {allLabel ? <option value="">{allLabel}</option> : null}
        {!allLabel && !eventId ? <option value="">Select an event</option> : null}
        {events.map((event) => (
          <option key={event.id} value={event.id}>
            {event.name}
          </option>
        ))}
      </Select>
      {children}
      <Button type="submit" variant="outline" size="sm">
        <Search className="h-3.5 w-3.5" /> Apply
      </Button>
    </form>
  );
}

export function SearchInput({ defaultValue, placeholder = "Search…" }: { defaultValue?: string; placeholder?: string }) {
  return (
    <div className="relative sm:w-72">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input name="search" defaultValue={defaultValue} placeholder={placeholder} className="pl-8" />
    </div>
  );
}
