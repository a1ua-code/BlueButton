import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { errorMessage } from "../../api/client";
import { addBookmark, fetchBookmarks, removeBookmark } from "../../api/parties";
import type { PartySummary } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import { useBookmarks } from "../../hooks/useBookmarks";
import { Button, ButtonLink, useToast } from "../ui";

export function BookmarkButton({ party }: { party: PartySummary }) {
  const { user } = useAuth();
  const bookmarks = useBookmarks();
  const queryClient = useQueryClient();
  const toast = useToast();
  const queryKey = ["bookmarks", user?.id];
  const mutationKey = ["bookmark", user?.id, party.id];
  const saving = useIsMutating({ mutationKey }) > 0;
  const isBookmarked = !!bookmarks.data?.parties.some((p) => p.id === party.id);

  const toggle = useMutation({
    mutationKey,
    mutationFn: () => (isBookmarked ? removeBookmark(party.id) : addBookmark(party.id)),
    onSuccess: async ({ bookmarked }) => {
      // Stop an older response from overwriting the newly saved state.
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<Awaited<ReturnType<typeof fetchBookmarks>>>(queryKey, (old) => {
        if (!old) return old;
        const others = old.parties.filter((p) => p.id !== party.id);
        return {
          parties: bookmarked
            ? [{ ...party, bookmarkedAt: new Date().toISOString() }, ...others]
            : others,
        };
      });
      toast.success(bookmarked ? "Party bookmarked." : "Bookmark removed.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey }),
        queryClient.invalidateQueries({ queryKey: ["party", party.id] }),
      ]);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  if (user?.role === "ADMIN") return null; // admin accounts are for moderation only

  if (!user) {
    return (
      <ButtonLink variant="secondary" size="sm" to={`/login?next=/parties/${party.id}`}>
        Log in to bookmark
      </ButtonLink>
    );
  }

  if (bookmarks.isError && !bookmarks.data) {
    return (
      <Button variant="secondary" size="sm" onClick={() => void bookmarks.refetch()}>
        Retry loading bookmarks
      </Button>
    );
  }

  return (
    <Button
      variant="secondary"
      size="sm"
      aria-pressed={isBookmarked}
      aria-label={`${isBookmarked ? "Remove bookmark for" : "Bookmark"} ${party.title}`}
      disabled={bookmarks.isPending || saving}
      loading={saving}
      onClick={() => toggle.mutate()}
    >
      <span aria-hidden="true">{isBookmarked ? "🔖" : "＋"}</span>
      {bookmarks.isPending ? "Loading bookmark…" : isBookmarked ? "Bookmarked" : "Bookmark"}
    </Button>
  );
}
