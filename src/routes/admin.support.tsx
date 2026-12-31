import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, PageHead, TextArea } from "@/components/ui";
import { errText, formatWhenTime } from "@/lib/earn/format";
import { adminListSupport, adminReplySupport, adminSetSupportStatus, adminSupportThread } from "@/lib/play/api";

export const Route = createFileRoute("/admin/support")({ component: SupportAdmin });

function SupportAdmin() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<"pending" | "replied" | "closed" | "all">("pending");
  const [threadId, setThreadId] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const rows = useQuery({
    queryKey: ["admin", "support", status],
    queryFn: () => adminListSupport({ data: { status } }),
  });
  const thread = useQuery({
    queryKey: ["admin", "support-thread", threadId],
    queryFn: () => adminSupportThread({ data: { threadId: threadId! } }),
    enabled: Boolean(threadId),
  });

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["admin", "support"] });
    await queryClient.invalidateQueries({ queryKey: ["admin", "support-thread"] });
  }

  return (
    <div>
      <PageHead kicker="Admin" title="Support inbox" lede="Player messages stay on one conversation. Replies are visible only to that player." />
      <div className="mb-4 flex flex-wrap gap-2">
        {(["pending", "replied", "closed", "all"] as const).map((item) => (
          <button key={item} type="button" onClick={() => setStatus(item)} className={`min-h-11 rounded-full px-3 text-sm capitalize ${status === item ? "bg-ink text-paper" : "border border-line bg-card"}`}>{item}</button>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="space-y-3">
          {rows.isLoading ? <p className="text-sm text-muted">Loading…</p> : null}
          {rows.data?.length === 0 ? <p className="text-sm text-muted">Nothing in this filter.</p> : null}
          {rows.data?.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => setThreadId(row.id)}
              className={`w-full rounded-3xl border p-4 text-left ${threadId === row.id ? "border-copper bg-card" : "border-line bg-card"}`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-medium">{row.name}</p>
                <span className="text-xs uppercase tracking-wide text-muted">{row.status}</span>
              </div>
              <p className="text-xs text-muted">{row.email}</p>
              <p className="mt-2 line-clamp-2 text-sm">{row.preview || "No message yet"}</p>
              <p className="mt-1 text-xs text-muted">{formatWhenTime(row.updatedAt)}</p>
            </button>
          ))}
        </div>
        <div className="rounded-3xl border border-line bg-card p-5">
          {!threadId ? <p className="text-sm text-muted">Open a conversation.</p> : null}
          {thread.isLoading && threadId ? <p className="text-sm text-muted">Loading conversation…</p> : null}
          {thread.data ? (
            <div className="space-y-4">
              <div>
                <p className="font-display text-2xl">{thread.data.name}</p>
                <p className="text-sm text-muted">{thread.data.email}</p>
                <p className="mt-1 text-xs uppercase tracking-wide text-muted">{thread.data.status}</p>
              </div>
              <div className="max-h-[28rem] space-y-3 overflow-y-auto">
                {thread.data.messages.map((row) => (
                  <article key={row.id} className={`rounded-2xl px-4 py-3 ${row.role === "admin" ? "bg-[#0b1f3a] text-white" : "bg-paper"}`}>
                    <p className="text-xs font-semibold uppercase tracking-wide opacity-70">{row.role === "admin" ? "Staff" : "Player"}</p>
                    <p className="mt-1 text-sm leading-relaxed">{row.body}</p>
                    <p className="mt-1 text-xs opacity-60">{formatWhenTime(row.at)}</p>
                  </article>
                ))}
                {thread.data.messages.length === 0 ? <p className="text-sm text-muted">No messages yet.</p> : null}
              </div>
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!threadId) return;
                  setBusy(true);
                  void adminReplySupport({ data: { threadId, message: reply, clientToken: crypto.randomUUID() } })
                    .then(async () => {
                      setReply("");
                      toast.success("Reply sent");
                      await refresh();
                    })
                    .catch((error) => toast.error(errText(error)))
                    .finally(() => setBusy(false));
                }}
              >
                <Field label="Reply">
                  <TextArea value={reply} onChange={(e) => setReply(e.target.value)} required minLength={1} maxLength={800} placeholder="Reply to this player" />
                </Field>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={busy || !reply.trim()}>{busy ? "Sending…" : "Send reply"}</Button>
                  {thread.data.status !== "closed" ? (
                    <Button
                      type="button"
                      variant="quiet"
                      disabled={busy}
                      onClick={() => {
                        setBusy(true);
                        void adminSetSupportStatus({ data: { threadId: thread.data.id, status: "closed" } })
                          .then(refresh)
                          .catch((error) => toast.error(errText(error)))
                          .finally(() => setBusy(false));
                      }}
                    >
                      Close
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="quiet"
                      disabled={busy}
                      onClick={() => {
                        setBusy(true);
                        void adminSetSupportStatus({ data: { threadId: thread.data.id, status: "pending" } })
                          .then(refresh)
                          .catch((error) => toast.error(errText(error)))
                          .finally(() => setBusy(false));
                      }}
                    >
                      Reopen
                    </Button>
                  )}
                </div>
              </form>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}