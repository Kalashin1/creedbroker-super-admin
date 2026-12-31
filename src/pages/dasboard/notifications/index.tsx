import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Bell,
  CheckCheck,
  Loader2,
  Trash2,
  DollarSign,
  TrendingUp,
  ShieldCheck,
  Info,
  Sparkles,
  Check,
} from "lucide-react";
import DashboardLayout from "../components/Layout";
import { useNotifications } from "../../../context/NotificationContext";
import type {
  Notification,
  NotificationCategory,
} from "../../../types/notification.types";

const CATEGORIES: Array<NotificationCategory | "all"> = [
  "all",
  "security",
  "transaction",
  "investment",
  "account",
  "support",
  "system",
  "promo",
];

const iconMap: Record<string, { icon: React.ElementType; classes: string }> = {
  transaction: {
    icon: DollarSign,
    classes: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  },
  investment: {
    icon: TrendingUp,
    classes: "bg-cyan-500/10 text-cyan-400 border-cyan-500/20",
  },
  security: {
    icon: ShieldCheck,
    classes: "bg-amber-500/10 text-amber-400 border-amber-500/20",
  },
  account: {
    icon: Check,
    classes: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  },
  system: {
    icon: Sparkles,
    classes: "bg-violet-500/10 text-violet-400 border-violet-500/20",
  },
};

const AdminNotifications: React.FC = () => {
  const navigate = useNavigate();
  const {
    notifications,
    unreadCount,
    loading,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    clearAll,
  } = useNotifications();
  const [category, setCategory] = useState<NotificationCategory | "all">("all");
  const [readFilter, setReadFilter] = useState<"all" | "unread" | "read">("all");

  const filtered = useMemo(() => {
    return notifications.filter((notification) => {
      if (category !== "all" && notification.category !== category) return false;
      if (readFilter === "unread" && notification.read) return false;
      if (readFilter === "read" && !notification.read) return false;
      return true;
    });
  }, [notifications, category, readFilter]);

  const handleOpen = async (notification: Notification) => {
    if (!notification.read) {
      await markAsRead(notification.id);
    }
    if (notification.actionUrl?.startsWith("/")) {
      navigate(notification.actionUrl);
    }
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-500/20 bg-emerald-500/10">
              <Bell className="h-5 w-5 text-emerald-400" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
                Notifications
              </h1>
              <p className="mt-0.5 text-sm text-slate-400">
                {unreadCount} unread of {notifications.length} total
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => void markAllAsRead()}
              disabled={unreadCount === 0}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-2.5 text-sm font-semibold text-slate-300 transition hover:bg-slate-800 disabled:opacity-50"
            >
              <CheckCheck className="h-4 w-4" />
              Mark all read
            </button>
            <button
              onClick={() => {
                if (window.confirm("Clear all notifications?")) {
                  void clearAll();
                }
              }}
              disabled={notifications.length === 0}
              className="inline-flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm font-semibold text-red-400 transition hover:bg-red-500/20 disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" />
              Clear all
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {(["all", "unread", "read"] as const).map((value) => (
            <button
              key={value}
              onClick={() => setReadFilter(value)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition ${
                readFilter === value
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-slate-900/50 text-slate-400 hover:text-white"
              }`}
            >
              {value}
            </button>
          ))}
          {CATEGORIES.map((value) => (
            <button
              key={value}
              onClick={() => setCategory(value)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition ${
                category === value
                  ? "bg-cyan-500/15 text-cyan-300"
                  : "bg-slate-900/50 text-slate-400 hover:text-white"
              }`}
            >
              {value}
            </button>
          ))}
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/50">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-20">
              <Loader2 className="h-8 w-8 animate-spin text-emerald-400" />
              <p className="mt-3 text-sm text-slate-400">Loading notifications...</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <p className="text-sm text-slate-400">No notifications to show.</p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-800">
              {filtered.map((notification) => {
                const icon = iconMap[notification.category] || {
                  icon: Info,
                  classes: "bg-slate-500/10 text-slate-400 border-slate-500/20",
                };
                const Icon = icon.icon;
                return (
                  <li
                    key={notification.id}
                    className={`flex items-start gap-4 px-5 py-4 ${
                      notification.read ? "bg-transparent" : "bg-emerald-500/5"
                    }`}
                  >
                    <div
                      className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${icon.classes}`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <button
                      onClick={() => void handleOpen(notification)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-sm font-semibold text-white">
                          {notification.title}
                        </p>
                        <span className="shrink-0 text-[11px] text-slate-500">
                          {notification.createdAt.toLocaleString()}
                        </span>
                      </div>
                      <p className="mt-1 text-sm leading-relaxed text-slate-400">
                        {notification.message}
                      </p>
                    </button>
                    <button
                      onClick={() => void deleteNotification(notification.id)}
                      className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-800 hover:text-red-400"
                      aria-label="Delete notification"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
};

export default AdminNotifications;
