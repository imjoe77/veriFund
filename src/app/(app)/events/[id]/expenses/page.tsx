import { redirect } from "next/navigation";

export default async function EventExpensesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/expenses?eventId=${id}`);
}
