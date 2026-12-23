import type { Metadata } from "next";

import { EventFields } from "@/components/events/event-fields";
import { ActionForm } from "@/components/ui/action-form";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { createEventAction } from "@/lib/actions/events";
import { requireAdmin } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Create event" };

export default async function CreateEventPage() {
  await requireAdmin();

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        eyebrow="New event"
        title="Create an event"
        description="Set the envelope first. After creation you will allocate the budget across categories, assign the team and start recording contributions."
        backHref="/events"
      />

      <Alert variant="info" title="How budgets work">
        Approved expenses are recognised against the event budget. A category can never be reduced below spend that is
        already approved. Corrections are appended as new records instead of editing history.
      </Alert>

      <Card>
        <CardContent className="p-5">
          <ActionForm action={createEventAction} submitLabel="Create event & allocate budget" pendingLabel="Creating event…">
            <EventFields />
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
