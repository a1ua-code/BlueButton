import { api } from "./client";

export type Notification = {
  id: string;
  kind: string;
  title: string;
  body: string;
  href: string;
  createdAt: string;
  readAt: string | null;
};

export const NOTIFICATIONS_KEY = ["notifications"];
export const fetchNotificationCount = () =>
  api<{ count: number }>("/me/notifications/unread-count");
export const fetchNotifications = (page: number, unreadOnly: boolean) =>
  api<{
    notifications: Notification[];
    total: number;
    unreadCount: number;
    page: number;
    pageSize: number;
  }>(`/me/notifications?page=${page}&unread=${unreadOnly}`);
export const markNotificationRead = (id: string) =>
  api<void>(`/me/notifications/${id}/read`, { method: "POST" });
export const markAllNotificationsRead = () =>
  api<void>("/me/notifications/read-all", { method: "POST" });
