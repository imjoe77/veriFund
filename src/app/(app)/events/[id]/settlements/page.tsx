import { redirect } from "next/navigation";

export default async function EventSettlementsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/settlements?eventId=${id}`);
}
