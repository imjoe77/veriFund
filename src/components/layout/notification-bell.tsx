"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  Banknote,
  Bell,
  BellOff,
  CheckCircle2,
  FileText,
  FileWarning,
  PencilLine,
  Receipt,
  ShieldAlert,
  Trash2,
  XCircle,
  type LucideIcon,
} from "lucide-react";

import { formatRelative } from "@/lib/dates";
import { cn } from "@/lib/utils";

type NotificationItem = {
  id: string;
  type: string;
  title: string;
  message: string;
  href: string | null;
  readAt: string | null;
  createdAt: string;
};

type NotificationsResponse = {
  notifications: NotificationItem[];
  unreadCount: number;
};

const TYPE_META: Record<string, { icon: LucideIcon; className: string }> = {
  EXPENSE_SUBMITTED: { icon: Receipt, className: "bg-navy-50 text-navy-700" },
  EXPENSE_UPDATED: { icon: Receipt, className: "bg-amber-50 text-amber-700" },
  EXPENSE_APPROVED: { icon: CheckCircle2, className: "bg-emerald-50 text-emerald-700" },
  EXPENSE_REJECTED: { icon: XCircle, className: "bg-red-50 text-red-700" },
  EXPENSE_CORRECTION_REQUESTED: { icon: PencilLine, className: "bg-amber-50 text-amber-700" },
  EXPENSE_CORRECTED: { icon: Receipt, className: "bg-indigo-50 text-indigo-700" },
  RECEIPT_UPLOADED: { icon: FileText, className: "bg-indigo-50 text-indigo-700" },
  RECEIPT_REJECTED: { icon: FileWarning, className: "bg-red-50 text-red-700" },
  INTEGRITY_FLAGGED: { icon: ShieldAlert, className: "bg-red-50 text-red-700" },
  REALLOCATION_REQUESTED: { icon: ArrowLeftRight, className: "bg-emerald-50 text-emerald-700" },
  REALLOCATION_APPROVED: { icon: ArrowLeftRight, className: "bg-emerald-50 text-emerald-700" },
  REALLOCATION_REJECTED: { icon: ArrowLeftRight, className: "bg-red-50 text-red-700" },
  SETTLEMENT_APPROVED: { icon: Banknote, className: "bg-indigo-50 text-indigo-700" },
  SETTLEMENT_PAID: { icon: CheckCircle2, className: "bg-emerald-50 text-emerald-700" },
  SETTLEMENT_REJECTED: { icon: XCircle, className: "bg-red-50 text-red-700" },
};

const FALLBACK_META = { icon: Bell, className: "bg-slate-100 text-slate-600" };

export function NotificationBell({ role }: { role: "ADMIN" | "ORGANIZER" }) {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [clearing, setClearing] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const isAdmin = role === "ADMIN";
  const feedLabel = isAdmin ? "Administrator notifications" : "Your notifications";
  const feedSubtitle = isAdmin
    ? "Review activity sent to administrators"
    : "Updates about your claims, reimbursements and requests";
  const emptyCopy = isAdmin
    ? "New expense requests, receipt uploads, reallocation requests and integrity alerts will appear here."
    : "Updates about your claims, reimbursements and budget requests will appear here.";
  const clearConfirm = isAdmin
    ? "Clear all admin notifications? This cannot be undone."
    : "Clear all your notifications? This cannot be undone.";
  const footerCopy = isAdmin
    ? "Shows new review activity only — earlier history is not added."
    : "Shows updates from the moment this feature was enabled — earlier history is not added.";

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/notifications", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as NotificationsResponse;
      setNotifications(data.notifications);
      setUnreadCount(data.unreadCount);
    } catch {
      // A failed background refresh keeps the last known state.
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 30_000);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onMouseDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, [open]);

  async function openPanel() {
    setOpen(true);
    try {
      const response = await fetch("/api/notifications", { method: "PATCH" });
      if (response.ok) {
        const now = new Date().toISOString();
        setUnreadCount(0);
        setNotifications((current) =>
          current.map((item) => (item.readAt ? item : { ...item, readAt: now })),
        );
      }
      await refresh();
    } catch {
      // Keep showing the cached list if marking read fails.
    }
  }

  async function clearAll() {
    if (notifications.length === 0 || clearing) return;
    if (!window.confirm(clearConfirm)) return;
    setClearing(true);
    try {
      const response = await fetch("/api/notifications", { method: "DELETE" });
      if (response.ok) {
        setNotifications([]);
        setUnreadCount(0);
      }
    } catch {
      // Leave the list intact so the user can retry.
    } finally {
      setClearing(false);
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => (open ? setOpen(false) : void openPanel())}
        aria-label={
          unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 ? (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-semibold leading-none text-white ring-2 ring-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label={feedLabel}
          className="absolute right-0 top-full z-50 mt-2 w-[23rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-panel"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-slate-900">Notifications</p>
              <p className="text-[10.5px] text-slate-500">{feedSubtitle}</p>
            </div>
            <button
              type="button"
              onClick={() => void clearAll()}
              disabled={notifications.length === 0 || clearing}
              className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700 disabled:pointer-events-none disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {clearing ? "Clearing…" : "Clear all"}
            </button>
          </div>

          {notifications.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-5 py-8 text-center">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                <BellOff className="h-4 w-4" />
              </span>
              <p className="text-[12.5px] font-medium text-slate-700">No notifications</p>
              <p className="max-w-[17rem] text-[11.5px] leading-relaxed text-slate-500">
                {emptyCopy}
              </p>
            </div>
          ) : (
            <ul className="max-h-[22rem] divide-y divide-slate-100 overflow-y-auto">
              {notifications.map((item) => {
                const meta = TYPE_META[item.type] ?? FALLBACK_META;
                const Icon = meta.icon;
                const content = (
                  <>
                    <span
                      className={cn(
                        "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
                        meta.className,
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-2">
                        <span
                          className={cn(
                            "block text-[12px] leading-snug text-slate-900",
                            item.readAt ? "font-medium" : "font-semibold",
                          )}
                        >
                          {item.title}
                        </span>
                        {!item.readAt ? (
                          <span
                            className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                            aria-label="Unread"
                          />
                        ) : null}
                      </span>
                      <span className="mt-0.5 block text-[11.5px] leading-relaxed text-slate-600">
                        {item.message}
                      </span>
                      <span className="mt-1 block text-[10.5px] text-slate-400">
                        {formatRelative(item.createdAt)}
                      </span>
                    </span>
                  </>
                );
                const rowClass = "flex gap-2.5 px-3.5 py-2.5";
                return (
                  <li key={item.id}>
                    {item.href ? (
                      item.href.startsWith("/api/") ? (
                        <a
                          href={item.href}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => setOpen(false)}
                          className={cn(rowClass, "transition-colors hover:bg-slate-50")}
                        >
                          {content}
                        </a>
                      ) : (
                        <Link
                          href={item.href}
                          onClick={() => setOpen(false)}
                          className={cn(
                            rowClass,
                            "transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/20",
                          )}
                        >
                          {content}
                        </Link>
                      )
                    ) : (
                      <div className={rowClass}>{content}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <div className="border-t border-slate-100 bg-slate-50/70 px-3.5 py-2 text-[10.5px] text-slate-500">
            {footerCopy}
          </div>
        </div>
      ) : null}
    </div>
  );
}
