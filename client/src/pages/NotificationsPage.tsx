import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { errorMessage } from "../api/client";
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  NOTIFICATIONS_KEY,
} from "../api/notifications";
import { useAuth } from "../auth/AuthContext";
import { Button, EmptyState, ErrorBox, LoadingBlock, PageHeader, useToast } from "../components/ui";
import { formatDateTime } from "../lib/format";

export function NotificationsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const { data, isPending, error } = useQuery({
    queryKey: [...NOTIFICATIONS_KEY, user?.id, { page, unreadOnly }],
    queryFn: () => fetchNotifications(page, unreadOnly),
    refetchInterval: 30_000,
  });
  const read = useMutation({
    mutationFn: (id: string | undefined) =>
      id ? markNotificationRead(id) : markAllNotificationsRead(),
    onSuccess: () => {
      if (unreadOnly) setPage(1);
      void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Notifications"
        subtitle="Updates from your parties, bookmarks, and settlements."
      />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2" aria-label="Filter notifications">
          {[false, true].map((unread) => (
            <Button
              key={String(unread)}
              size="sm"
              variant={unreadOnly === unread ? "primary" : "secondary"}
              aria-pressed={unreadOnly === unread}
              onClick={() => {
                setUnreadOnly(unread);
                setPage(1);
              }}
            >
              {unread ? `Unread${data ? ` (${data.unreadCount})` : ""}` : "All"}
            </Button>
          ))}
        </div>
        <Button
          variant="ghost"
          size="sm"
          disabled={!data?.unreadCount || read.isPending}
          onClick={() => read.mutate(undefined)}
        >
          Mark all as read
        </Button>
      </div>
      {isPending ? (
        <LoadingBlock label="Loading notifications..." />
      ) : error ? (
        <ErrorBox error={error} />
      ) : data.notifications.length === 0 ? (
        <EmptyState title={unreadOnly ? "You're all caught up" : "No notifications yet"}>
          {unreadOnly
            ? "You have no unread notifications."
            : "Party updates and payment reminders will appear here."}
        </EmptyState>
      ) : (
        <ul className="space-y-3">
          {data.notifications.map((n) => (
            <li
              key={n.id}
              className={`rounded-2xl border p-4 ${n.readAt ? "border-slate-200 bg-white" : "border-brand-200 bg-brand-50"}`}
            >
              <div className="flex items-start justify-between gap-3">
                <Link
                  to={n.href}
                  className="min-w-0 flex-1 rounded focus-visible:outline-brand-600"
                  onClick={() => {
                    if (!n.readAt) read.mutate(n.id);
                  }}
                >
                  <p className="font-semibold text-slate-900">
                    {!n.readAt && (
                      <span className="mr-2 text-brand-700" aria-label="Unread">
                        ●
                      </span>
                    )}
                    {n.title}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">
                    {n.body}
                  </p>
                  <time dateTime={n.createdAt} className="mt-2 block text-xs text-slate-500">
                    {formatDateTime(n.createdAt)}
                  </time>
                </Link>
                {!n.readAt && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={read.isPending}
                    onClick={() => read.mutate(n.id)}
                  >
                    Mark read
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {data && (page > 1 || page * data.pageSize < data.total) && (
        <div className="mt-5 flex items-center justify-center gap-4">
          <Button
            variant="secondary"
            size="sm"
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </Button>
          <span className="text-sm text-slate-600">Page {page}</span>
          <Button
            variant="secondary"
            size="sm"
            disabled={page * data.pageSize >= data.total}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
}
