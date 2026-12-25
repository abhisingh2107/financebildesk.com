import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { Shell, useDesk } from "@/components/shell";
import { PageHead } from "@/components/ui";
import { listNotifications, markNotificationsRead } from "@/lib/earn/api";
import { formatWhenTime } from "@/lib/earn/format";

export const Route = createFileRoute("/notifications")({
  component: () => (
    <Shell>
      <NotesPage />
    </Shell>
  ),
});

function NotesPage() {
  const desk = useDesk();
  const queryClient = useQueryClient();
  const notes = useQuery({
    queryKey: ["notes", desk.userId],
    queryFn: () => listNotifications(),
    refetchInterval: 8000,
  });

  useEffect(() => {
    if (desk.unread > 0) {
      void markNotificationsRead().then(() => {
        queryClient.invalidateQueries({ queryKey: ["me"] });
        queryClient.invalidateQueries({ queryKey: ["notes", desk.userId] });
        queryClient.invalidateQueries({ queryKey: ["user-alerts", desk.userId] });
      });
    }
  }, [desk.unread, queryClient, desk.userId]);

  return (
    <div>
      <PageHead
        kicker="Notifications"
        title="Your alerts"
        lede="Match joins, rewards, deposits, results, and support replies — saved in your desk."
      />
      <div className="space-y-3">
        {notes.isLoading ? <p className="text-sm text-muted">Loading…</p> : null}
        {notes.data?.length === 0 ? <p className="text-sm text-muted">Nothing yet.</p> : null}
        {notes.data?.map((note) => (
          <article
            key={note.id}
            className={`rounded-3xl border border-line p-4 ${note.read ? "bg-card" : "bg-yellow-50 border-yellow-200"}`}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="font-medium">{note.title}</p>
              {!note.read ? (
                <span className="shrink-0 rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-semibold text-white">
                  New
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-sm leading-relaxed text-muted">{note.body}</p>
            <p className="mt-2 text-xs text-muted">{formatWhenTime(note.createdAt)}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
