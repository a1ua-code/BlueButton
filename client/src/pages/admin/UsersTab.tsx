// Find users, change account status, view their activity (SRS FR-12, FR-13, FR-138). OWNER: A
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import {
  fetchUserActivity,
  fetchUsers,
  setUserStatus,
  type AdminUser,
  type UserStatus,
} from "../../api/admin";
import { errorMessage } from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  ErrorBox,
  Input,
  LoadingBlock,
  useToast,
} from "../../components/ui";
import { formatDate, formatDateTime } from "../../lib/format";

const STATUS_TONE: Record<UserStatus, "green" | "amber" | "red" | "gray"> = {
  ACTIVE: "green",
  SUSPENDED: "amber",
  BANNED: "red",
  DEACTIVATED: "gray",
  DELETED: "gray",
};

type Change = { user: AdminUser; status: Exclude<UserStatus, "DELETED"> };

const ACTION_COPY: Record<Change["status"], { verb: string; done: string; body: string }> = {
  SUSPENDED: {
    verb: "Suspend",
    done: "suspended",
    body: "They are logged out and cannot log in until reactivated.",
  },
  BANNED: {
    verb: "Ban",
    done: "banned",
    body: "They are logged out and cannot log in. Use for serious or repeated abuse.",
  },
  DEACTIVATED: {
    verb: "Deactivate",
    done: "deactivated",
    body: "The account is switched off, as if the user deactivated it themselves.",
  },
  ACTIVE: { verb: "Reactivate", done: "reactivated", body: "They can log in again." },
};

export function UsersTab() {
  const { user: me } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<UserStatus | "">("");
  const [change, setChange] = useState<Change | null>(null);
  const [activityFor, setActivityFor] = useState<AdminUser | null>(null);

  const users = useQuery({
    queryKey: ["admin", "users", q, status],
    queryFn: () => fetchUsers(q, status || undefined),
  });

  const apply = useMutation({
    mutationFn: (c: Change) => setUserStatus(c.user.id, c.status),
    onSuccess: (_d, c) => {
      toast.success(`${c.user.nickname} was ${ACTION_COPY[c.status].done}`);
      setChange(null);
      queryClient.invalidateQueries({ queryKey: ["admin"] });
    },
    onError: (err) => {
      setChange(null);
      toast.error(errorMessage(err));
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <div className="min-w-56 flex-1">
          <Input
            placeholder="Search nickname or email"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search users"
          />
        </div>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as UserStatus | "")}
          aria-label="Filter by status"
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All statuses</option>
          {(Object.keys(STATUS_TONE) as UserStatus[]).map((s) => (
            <option key={s} value={s}>
              {s.charAt(0) + s.slice(1).toLowerCase()}
            </option>
          ))}
        </select>
      </div>

      <Card className="p-0">
        {users.isPending ? (
          <LoadingBlock />
        ) : users.error ? (
          <div className="p-4">
            <ErrorBox error={users.error} />
          </div>
        ) : users.data.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">No users found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2">User</th>
                  <th className="px-4 py-2">Status</th>
                  <th className="px-4 py-2">Joined</th>
                  <th className="px-4 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.data.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-2">
                      <Link to={`/users/${u.id}`} className="font-medium hover:text-brand-700">
                        {u.nickname}
                      </Link>
                      {u.role === "ADMIN" && (
                        <span className="ml-2">
                          <Badge tone="blue">admin</Badge>
                        </span>
                      )}
                      <div className="text-xs text-slate-500">{u.email}</div>
                    </td>
                    <td className="px-4 py-2">
                      <Badge tone={STATUS_TONE[u.status]}>{u.status.toLowerCase()}</Badge>
                    </td>
                    <td className="px-4 py-2 text-slate-500">{formatDate(u.createdAt)}</td>
                    <td className="px-4 py-2">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" onClick={() => setActivityFor(u)}>
                          Activity
                        </Button>
                        {u.id !== me?.id &&
                          u.status !== "DELETED" &&
                          (u.status === "ACTIVE" ? (
                            <>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setChange({ user: u, status: "SUSPENDED" })}
                              >
                                Suspend
                              </Button>
                              <Button
                                size="sm"
                                variant="danger"
                                onClick={() => setChange({ user: u, status: "BANNED" })}
                              >
                                Ban
                              </Button>
                            </>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setChange({ user: u, status: "ACTIVE" })}
                            >
                              Reactivate
                            </Button>
                          ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={!!change}
        title={change ? `${ACTION_COPY[change.status].verb} ${change.user.nickname}?` : ""}
        confirmLabel={change ? ACTION_COPY[change.status].verb : ""}
        danger={change?.status === "BANNED" || change?.status === "SUSPENDED"}
        loading={apply.isPending}
        onConfirm={() => change && apply.mutate(change)}
        onClose={() => setChange(null)}
      >
        {change && ACTION_COPY[change.status].body}
      </ConfirmDialog>

      {activityFor && <ActivityDialog user={activityFor} onClose={() => setActivityFor(null)} />}
    </div>
  );
}

const EVENT_LABEL: Record<string, string> = {
  "user.registered": "Signed up",
  "user.login": "Logged in",
  "user.profile_updated": "Edited profile",
  "user.deactivated": "Deactivated account",
  "user.deleted": "Deleted account",
  "party.created": "Created party",
  "party.updated": "Edited party",
  "party.cancelled": "Cancelled party",
  "party.search": "Searched parties",
  "party.view": "Viewed party",
  "member.joined": "Joined party",
  "member.left": "Left party",
  "member.no_show": "Marked as no-show",
  "report.created": "Sent a report",
};

function ActivityDialog({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const activity = useQuery({
    queryKey: ["admin", "activity", user.id],
    queryFn: () => fetchUserActivity(user.id),
  });
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 sm:items-center"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="activity-title"
        className="flex max-h-[80vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 p-4">
          <h2 id="activity-title" className="font-semibold">
            Activity: {user.nickname}
          </h2>
          <Button size="sm" variant="ghost" onClick={onClose} autoFocus>
            Close
          </Button>
        </div>
        <div className="overflow-y-auto p-4">
          {activity.isPending ? (
            <LoadingBlock />
          ) : activity.error ? (
            <ErrorBox error={activity.error} />
          ) : activity.data.length === 0 ? (
            <p className="text-sm text-slate-500">No activity recorded yet.</p>
          ) : (
            <ol className="space-y-2 text-sm">
              {activity.data.map((a) => (
                <li key={a.id} className="flex justify-between gap-4">
                  <span>
                    {EVENT_LABEL[a.eventType] ?? a.eventType}
                    {a.partyTitle && (
                      <>
                        {": "}
                        <Link
                          to={`/parties/${a.partyId}`}
                          className="text-brand-700 hover:underline"
                        >
                          {a.partyTitle}
                        </Link>
                      </>
                    )}
                  </span>
                  <time className="whitespace-nowrap text-xs text-slate-400">
                    {formatDateTime(a.createdAt)}
                  </time>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}
