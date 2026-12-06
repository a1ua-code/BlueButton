import { useQuery } from "@tanstack/react-query";
import { fetchBookmarks } from "../api/parties";
import { useAuth } from "../auth/AuthContext";

/** Share one bookmark list across cards and the bookmarks page, scoped to the user. */
export function useBookmarks() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["bookmarks", user?.id],
    queryFn: fetchBookmarks,
    enabled: !!user && user.role !== "ADMIN", // admins can't bookmark
  });
}
