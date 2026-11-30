// OWNER: C (SRS FR-74 to FR-79)
import { PartyCard } from "../components/party/PartyCard";
import {
  Button,
  ButtonLink,
  EmptyState,
  ErrorBox,
  LoadingBlock,
  PageHeader,
} from "../components/ui";
import { useBookmarks } from "../hooks/useBookmarks";

export function BookmarksPage() {
  const { data, isPending, error, refetch, isFetching } = useBookmarks();

  if (isPending) return <LoadingBlock />;
  if (error && !data) {
    return (
      <div className="space-y-4">
        <PageHeader title="Bookmarks" />
        <ErrorBox error={error} />
        <Button variant="secondary" onClick={() => void refetch()} loading={isFetching}>
          Try again
        </Button>
      </div>
    );
  }
  if (!data) return null;

  return (
    <div>
      <PageHeader
        title="Bookmarks"
        subtitle="Saved parties, newest bookmarks first. Bookmarking a party does not reserve a seat."
        actions={<ButtonLink to="/">Find a party</ButtonLink>}
      />
      {error && <ErrorBox error={error} />}
      {data.parties.length === 0 ? (
        <EmptyState
          title="No bookmarks yet"
          action={<ButtonLink to="/">Browse parties</ButtonLink>}
        >
          Bookmark a party to keep it here while you decide. You can remove it whenever you like.
        </EmptyState>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.parties.map((party) => (
            <PartyCard key={party.id} party={party} />
          ))}
        </div>
      )}
    </div>
  );
}
