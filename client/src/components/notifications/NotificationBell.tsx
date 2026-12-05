import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { NavLink } from "react-router";
import { getSocket } from "../../api/chat";
import { fetchNotificationCount, NOTIFICATIONS_KEY } from "../../api/notifications";
import { useAuth } from "../../auth/AuthContext";

export function NotificationBell() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: [...NOTIFICATIONS_KEY, user?.id, "count"],
    queryFn: fetchNotificationCount,
    enabled: !!user,
    refetchInterval: 30_000,
  });
  useEffect(() => {
    if (!user) return;
    const socket = getSocket();
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
    };
    socket.on("notifications:updated", refresh);
    socket.on("connect", refresh);
    return () => {
      socket.off("notifications:updated", refresh);
      socket.off("connect", refresh);
    };
  }, [user, queryClient]);
  const count = data?.count ?? 0;
  return (
    <NavLink
      to="/notifications"
      title="Notifications"
      aria-label={`Notifications${count ? `, ${count} unread` : ""}`}
      className={({ isActive }) =>
        `relative rounded-full p-2 transition-colors ${isActive ? "bg-brand-100" : "hover:bg-slate-100"}`
      }
    >
      <span aria-hidden="true" className="text-xl">
        🔔
      </span>
      {count > 0 && (
        <span
          aria-hidden="true"
          className="absolute -right-1 -top-1 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] font-bold text-white"
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </NavLink>
  );
}
