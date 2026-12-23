import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { EVENT_STATUS_LABELS } from "@/lib/constants";
import { toDateInputValue } from "@/lib/dates";
import { paiseToRupeeString } from "@/lib/money";

export function EventFields({
  event,
}: {
  event?: {
    name: string;
    description: string;
    location: string;
    startDate: Date;
    endDate: Date;
    totalBudgetPaise: number;
    status: string;
  };
}) {
  const today = new Date();
  const defaultStart = toDateInputValue(new Date(today.getFullYear(), today.getMonth() + 1, today.getDate()));
  const defaultEnd = toDateInputValue(new Date(today.getFullYear(), today.getMonth() + 1, today.getDate() + 2));

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor="name">Event name</Label>
        <Input id="name" name="name" defaultValue={event?.name} placeholder="e.g. TechnoVerve 2027" required maxLength={120} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="location">Venue / location</Label>
        <Input id="location" name="location" defaultValue={event?.location} placeholder="e.g. Main Auditorium, Pune" required maxLength={160} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="status">Status</Label>
        <Select id="status" name="status" defaultValue={event?.status ?? "DRAFT"}>
          {Object.entries(EVENT_STATUS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="startDate">Start date</Label>
        <Input id="startDate" name="startDate" type="date" defaultValue={event ? toDateInputValue(event.startDate) : defaultStart} required />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="endDate">End date</Label>
        <Input id="endDate" name="endDate" type="date" defaultValue={event ? toDateInputValue(event.endDate) : defaultEnd} required />
      </div>

      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor="totalBudget">Total event budget (₹)</Label>
        <Input
          id="totalBudget"
          name="totalBudget"
          defaultValue={event ? paiseToRupeeString(event.totalBudgetPaise) : ""}
          placeholder="e.g. 10,00,000"
          inputMode="decimal"
          required
        />
        <p className="text-[11.5px] text-muted-foreground">
          Stored as integer paise. Category allocations are set on the next step and can never exceed this amount.
        </p>
      </div>

      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor="description">Description</Label>
        <Textarea
          id="description"
          name="description"
          defaultValue={event?.description}
          rows={4}
          required
          maxLength={2000}
          placeholder="Purpose of the event, expected audience and any finance notes for reviewers."
        />
      </div>
    </div>
  );
}
