// Find parties, hide or delete them (SRS FR-14). OWNER: A
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { deleteParty, fetchAdminParties, setPartyHidden, type AdminParty } from "../../api/admin";
import { errorMessage } from "../../api/client";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  ErrorBox,
  Input,
  LoadingBlock,
  StatusBadge,
  useToast,
} from "../../components/ui";
import { formatDateTime } from "../../lib/format";

export function PartiesTab() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [hiddenOnly, setHiddenOnly] = useState(false);
  const [toDelete, setToDelete] = useState<AdminParty | null>(null);

  const list = useQuery({
    queryKey: ["admin", "parties", q, hiddenOnly],
    queryFn: () => fetchAdminParties(q, hiddenOnly),
  });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["admin"] });
    queryClient.invalidateQueries({ queryKey: ["parties"] });
  };

  const hide = useMutation({
    mutationFn: (p: AdminParty) => setPartyHidden(p.id, !p.hiddenByAdminAt),
    onSuccess: (_d, p) => {
      toast.success(p.hiddenByAdminAt ? "Party visible again" : "Party hidden from everyone");
      refresh();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const remove = useMutation({
    mutationFn: (p: AdminParty) => deleteParty(p.id),
    onSuccess: () => {
      toast.success("Party deleted");
      setToDelete(null);
      refresh();
    },
    onError: (err) => {
      setToDelete(null);
      toast.error(errorMessage(err));
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <div className="min-w-56 flex-1">
          <Input
            placeholder="Search title or game"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search parties"
          />
        </div>
        <Checkbox
          label="Hidden only"
          checked={hiddenOnly}
          onChange={(e) => setHiddenOnly(e.target.checked)}
        />
      </div>

      <Card className="p-0">
        {list.isPending ? (
          <LoadingBlock />
        ) : list.error ? (
          <div className="p-4">
            <ErrorBox error={list.error} />
          </div>
        ) : list.data.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">No parties found.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {list.data.map((p) => (
              <li
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link to={`/parties/${p.id}`} className="font-medium hover:text-brand-700">
                      {p.title}
                    </Link>
                    <StatusBadge status={p.status} />
                    {p.hiddenByAdminAt && <Badge tone="gray">hidden</Badge>}
                  </div>
                  <p className="text-xs text-slate-500">
                    {p.gameName} · {formatDateTime(p.startAt)} · {p.memberCount}/{p.capacity} · host{" "}
                    <Link to={`/users/${p.hostId}`} className="hover:underline">
                      {p.hostNickname}
                    </Link>
                  </p>
                </div>
                <div className="flex gap-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={hide.isPending && hide.variables?.id === p.id}
                    onClick={() => hide.mutate(p)}
                  >
                    {p.hiddenByAdminAt ? "Unhide" : "Hide"}
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => setToDelete(p)}>
                    Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <ConfirmDialog
        open={!!toDelete}
        title={`Delete "${toDelete?.title}"?`}
        confirmLabel="Delete permanently"
        danger
        loading={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete)}
        onClose={() => setToDelete(null)}
      >
        The party, its members list and its chat are removed for good. For most problems, hiding is
        enough and can be undone.
      </ConfirmDialog>
    </div>
  );
}
