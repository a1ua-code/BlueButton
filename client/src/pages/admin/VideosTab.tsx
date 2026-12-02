// Rule-video moderation (SRS FR-133). OWNER: A (UI) — uses B's API in modules/videos.
// Pick a game, then approve, hide, pin or replace its "How to play" videos.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api, errorMessage } from "../../api/client";
import { fetchGames } from "../../api/parties";
import type { RuleVideo, RuleVideosResponse } from "../../api/videos";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Input,
  LoadingBlock,
  SelectField,
  useToast,
} from "../../components/ui";

type Moderation = { status?: RuleVideo["moderationStatus"]; pinned?: boolean };

const moderate = (id: string, body: Moderation) =>
  api<{ video: RuleVideo }>(`/admin/videos/${id}`, { method: "PATCH", body });
const replace = (id: string, youtubeId: string) =>
  api<{ video: RuleVideo }>(`/admin/videos/${id}/replace`, { method: "POST", body: { youtubeId } });

const STATUS_TONE = { AUTO: "gray", APPROVED: "green", HIDDEN: "red" } as const;
const STATUS_LABEL = { AUTO: "auto", APPROVED: "approved", HIDDEN: "hidden" } as const;

export function VideosTab() {
  const games = useQuery({ queryKey: ["games"], queryFn: fetchGames });
  const [gameId, setGameId] = useState("");
  const videos = useQuery({
    queryKey: ["admin", "videos", gameId],
    queryFn: () => api<RuleVideosResponse>(`/admin/videos/games/${gameId}`),
    enabled: !!gameId,
  });

  return (
    <div className="space-y-4">
      <div className="max-w-sm">
        <SelectField
          label="Game"
          required
          value={gameId}
          onChange={(e) => setGameId(e.target.value)}
        >
          <option value="">{games.isPending ? "Loading games..." : "Choose a game"}</option>
          {games.data?.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </SelectField>
      </div>

      {!gameId ? (
        <p className="text-sm text-slate-500">
          Choose a game to see its rule videos. Hidden videos are never shown to users; the pinned
          video is shown first.
        </p>
      ) : videos.isPending ? (
        <LoadingBlock label="Loading videos..." />
      ) : videos.error ? (
        <ErrorBox error={videos.error} />
      ) : videos.data.videos.length === 0 ? (
        <EmptyState title="No videos for this game yet">
          Videos are fetched from YouTube the first time someone opens a party with this game.
        </EmptyState>
      ) : (
        <div className="space-y-3">
          {videos.data.videos.map((v) => (
            <VideoRow key={v.id} video={v} gameId={gameId} />
          ))}
        </div>
      )}
    </div>
  );
}

function VideoRow({ video: v, gameId }: { video: RuleVideo; gameId: string }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [replacing, setReplacing] = useState(false);
  const [newId, setNewId] = useState("");

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["admin", "videos", gameId] });
  const update = useMutation({
    mutationFn: (body: Moderation) => moderate(v.id, body),
    onSuccess: () => {
      toast.success("Video updated");
      refresh();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const swap = useMutation({
    mutationFn: () => replace(v.id, newId.trim()),
    onSuccess: () => {
      toast.success("Video replaced");
      setReplacing(false);
      setNewId("");
      refresh();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  function onReplace(e: FormEvent) {
    e.preventDefault();
    if (newId.trim()) swap.mutate();
  }

  return (
    <Card className="flex flex-wrap items-center gap-4 p-3">
      <a href={v.url} target="_blank" rel="noreferrer" className="shrink-0">
        <img src={v.thumbnail} alt="" className="h-16 w-28 rounded-md object-cover" />
      </a>
      <div className="min-w-0 flex-1">
        <a
          href={v.url}
          target="_blank"
          rel="noreferrer"
          className="line-clamp-1 font-medium hover:text-brand-700"
        >
          {v.title}
        </a>
        <p className="text-xs text-slate-500">
          {v.channel} · {v.language}
        </p>
        <div className="mt-1 flex gap-1">
          <Badge tone={STATUS_TONE[v.moderationStatus]}>{STATUS_LABEL[v.moderationStatus]}</Badge>
          {v.pinned && <Badge tone="blue">📌 pinned</Badge>}
        </div>
      </div>
      <div className="flex flex-wrap gap-1">
        {v.moderationStatus !== "APPROVED" && (
          <Button
            size="sm"
            variant="secondary"
            loading={update.isPending}
            onClick={() => update.mutate({ status: "APPROVED" })}
          >
            Approve
          </Button>
        )}
        {v.moderationStatus !== "HIDDEN" ? (
          <Button
            size="sm"
            variant="secondary"
            loading={update.isPending}
            onClick={() => update.mutate({ status: "HIDDEN" })}
          >
            Hide
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            loading={update.isPending}
            onClick={() => update.mutate({ status: "AUTO" })}
          >
            Unhide
          </Button>
        )}
        {v.moderationStatus !== "HIDDEN" && (
          <Button
            size="sm"
            variant="secondary"
            loading={update.isPending}
            onClick={() => update.mutate({ pinned: !v.pinned })}
          >
            {v.pinned ? "Unpin" : "Pin"}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => setReplacing((r) => !r)}>
          Replace
        </Button>
      </div>
      {replacing && (
        <form onSubmit={onReplace} className="flex w-full gap-2">
          <Input
            placeholder="New YouTube video ID (11 characters, e.g. dQw4w9WgXcQ)"
            value={newId}
            onChange={(e) => setNewId(e.target.value)}
            maxLength={11}
            aria-label="New YouTube video ID"
          />
          <Button
            type="submit"
            size="sm"
            loading={swap.isPending}
            disabled={newId.trim().length !== 11}
          >
            Replace
          </Button>
        </form>
      )}
    </Card>
  );
}
