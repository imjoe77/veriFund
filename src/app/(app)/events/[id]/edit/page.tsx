import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { EventFields } from "@/components/events/event-fields";
import { ActionForm } from "@/components/ui/action-form";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { updateEventAction } from "@/lib/actions/events";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";

export const metadata: Metadata = { title: "Edit event" };

export default async function EditEventPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const event = await db.event.findUnique({ where: { id } });
  if (!event) notFound();

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        eyebrow="Event settings"
        title={`Edit ${event.name}`}
        description="Change the envelope, dates, location or lifecycle status. The budget cannot be reduced below approved expenditure."
        backHref={`/events/${id}`}
      />

      <Alert variant="info" title="Status lifecycle">
        Draft events can be prepared before launch. Active events accept claims and contributions. Archived events are
        strictly read-only, while completed events remain reviewable and feed historical forecasts.
      </Alert>

      <Card>
        <CardContent className="p-5">
          <ActionForm action={updateEventAction} submitLabel="Save event details" pendingLabel="Saving…">
            <input type="hidden" name="eventId" value={id} />
            <EventFields event={event} />
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
