import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PageHead } from "@/components/ui";
import { formatWhenTime } from "@/lib/earn/format";
import { ackStaff, staffFeed } from "@/lib/play/api";

export const Route = createFileRoute("/admin/alerts")({ component: AlertsAdmin });

function AlertsAdmin() {
  const queryClient = useQueryClient();
  const feed = useQuery({ queryKey: ["staff-feed"], queryFn: () => staffFeed(), refetchInterval: 5000 });
  const notes = feed.data?.notes ?? [];
  return (
    <div>
      <PageHead
        kicker="Admin"
        title="Notifications"
        lede="Room requests and screenshot reviews stay here until you mark them, including ones that arrived while you were away."
      />
      <div className="space-y-3">
        {feed.isLoading ? <p className="text-sm text-muted">Loading alerts…</p> : null}
        {!feed.isLoading && notes.length === 0 ? <p className="text-sm text-muted">No match alerts yet.</p> : null}
        {notes.map((note) => (
          <article key={note.id} className="rounded-3xl border border-line bg-card p-4">
            <p className="font-medium">{note.title}</p>
            <p className="mt-1 text-sm leading-relaxed text-muted">{note.body}</p>
            <p className="mt-1 text-xs text-muted">
              {note.code} · {formatWhenTime(note.createdAt)}
              {note.ackedAt ? " · read" : " · unread"}
            </p>
            <div className="mt-3 flex gap-3">
              <Link to="/tdm/$matchId" params={{ matchId: note.matchId }} className="text-sm font-medium text-copper">
                Open match
              </Link>
              {!note.ackedAt ? (
                <button
                  type="button"
                  className="text-sm text-muted"
                  onClick={() => {
                    void ackStaff({ data: { id: note.id } }).then(() => queryClient.invalidateQueries({ queryKey: ["staff-feed"] }));
                  }}
                >
                  Mark read
                </button>
              ) : null}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
