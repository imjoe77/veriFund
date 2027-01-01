import "server-only";

import type { Notification, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { Principal } from "@/lib/auth/session";

type DbClient = Prisma.TransactionClient | typeof db;

export type NotificationInput = {
  type: string;
  title: string;
  message: string;
  href?: string | null;
  eventId?: string | null;
  actorId?: string | null;
  /** Null/omitted = administrator broadcast feed; set = direct user notification. */
  recipientId?: string | null;
  entityType?: string | null;
  entityId?: string | null;
};

/**
 * Record a notification. Notifications are only created for events that happen
 * after this feature ships, so existing audit history is never backfilled.
 */
export async function recordNotification(client: DbClient, input: NotificationInput) {
  return client.notification.create({
    data: {
      type: input.type,
      title: input.title,
      message: input.message,
      href: input.href ?? null,
      eventId: input.eventId ?? null,
      actorId: input.actorId ?? null,
      recipientId: input.recipientId ?? null,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
    },
  });
}

/**
 * The feed a principal may read:
 * - Administrators read the shared broadcast feed (`recipientId: null`).
 * - Organizers read only notifications addressed directly to them.
 * - Viewers have no notification feed.
 */
export function notificationScope(principal: Principal): Prisma.NotificationWhereInput | null {
  if (principal.role === "ADMIN") return { recipientId: null };
  if (principal.role === "ORGANIZER") return { recipientId: principal.id };
  return null;
}

export type NotificationItem = Pick<
  Notification,
  "id" | "type" | "title" | "message" | "href" | "eventId" | "entityType" | "entityId" | "readAt" | "createdAt"
>;

const NOTIFICATION_SELECT = {
  id: true,
  type: true,
  title: true,
  message: true,
  href: true,
  eventId: true,
  entityType: true,
  entityId: true,
  readAt: true,
  createdAt: true,
} satisfies Prisma.NotificationSelect;

export async function listNotifications(principal: Principal, limit = 50): Promise<NotificationItem[]> {
  const scope = notificationScope(principal);
  if (!scope) return [];
  return db.notification.findMany({
    where: scope,
    select: NOTIFICATION_SELECT,
    orderBy: { createdAt: "desc" },
    take: limit,
  });
}

export async function getUnreadNotificationCount(principal: Principal): Promise<number> {
  const scope = notificationScope(principal);
  if (!scope) return 0;
  return db.notification.count({ where: { ...scope, readAt: null } });
}

export async function markAllNotificationsRead(principal: Principal) {
  const scope = notificationScope(principal);
  if (!scope) return { count: 0 };
  return db.notification.updateMany({
    where: { ...scope, readAt: null },
    data: { readAt: new Date() },
  });
}

export async function clearNotifications(principal: Principal) {
  const scope = notificationScope(principal);
  if (!scope) return { count: 0 };
  return db.notification.deleteMany({ where: scope });
}
