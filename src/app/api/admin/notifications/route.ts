import { NextResponse } from "next/server";

import { getPrincipal } from "@/lib/auth/session";
import {
  clearNotifications,
  getUnreadNotificationCount,
  listNotifications,
  markAllNotificationsRead,
} from "@/lib/notifications";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireAdmin() {
  const principal = await getPrincipal();
  if (!principal) {
    return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  if (principal.role !== "ADMIN") {
    return { response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { principal };
}

export async function GET() {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;

  const [notifications, unreadCount] = await Promise.all([
    listNotifications(auth.principal),
    getUnreadNotificationCount(auth.principal),
  ]);

  return NextResponse.json({ notifications, unreadCount });
}

export async function PATCH() {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;

  const result = await markAllNotificationsRead(auth.principal);
  return NextResponse.json({ ok: true, updated: result.count });
}

export async function DELETE() {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;

  const result = await clearNotifications(auth.principal);
  return NextResponse.json({ ok: true, deleted: result.count });
}
