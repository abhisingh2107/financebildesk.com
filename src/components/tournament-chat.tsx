import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { errText, formatWhenTime } from "@/lib/earn/format";
import { listTournamentChat, postTournamentChat } from "@/lib/play/api";
import { useDesk } from "./shell";
import { Button, TextInput } from "./ui";

/** BGMI Tournament section chat — last 15 messages; older rows pruned server-side. */
export function TournamentChat() {
  const desk = useDesk();
  const queryClient = useQueryClient();
  const chat = useQuery({
    queryKey: ["tournament-chat"],
    queryFn: () => listTournamentChat(),
    refetchInterval: 4000,
  });
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSend(event: FormEvent) {
    event.preventDefault();
    const text = body.trim();
    if (!text) return;
    setBusy(true);
    try {
      await postTournamentChat({ data: { body: text } });
      setBody("");
      await queryClient.invalidateQueries({ queryKey: ["tournament-chat"] });
    } catch (error) {
      toast.error(errText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-8 rounded-3xl border border-line bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-2xl">Tournament chat</h2>
        <p className="text-xs text-muted">Last 15 messages</p>
      </div>
      <div className="mt-3 max-h-72 space-y-2 overflow-y-auto rounded-2xl bg-paper p-3">
        {chat.isLoading ? <p className="text-sm text-muted">Loading…</p> : null}
        {!chat.isLoading && !(chat.data?.length) ? (
          <p className="text-sm text-muted">No messages yet. Say hi to other players.</p>
        ) : null}
        {chat.data?.map((msg) => {
          const mine = msg.userId === desk.userId;
          return (
            <div
              key={msg.id}
              className={`rounded-2xl px-3 py-2 text-sm ${mine ? "bg-yellow-100" : "bg-card border border-line"}`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-medium">{msg.name}</p>
                <p className="text-[10px] text-muted">{formatWhenTime(msg.at)}</p>
              </div>
              <p className="mt-0.5 leading-relaxed text-ink">{msg.body}</p>
            </div>
          );
        })}
      </div>
      <form onSubmit={(e) => void onSend(e)} className="mt-3 flex gap-2">
        <TextInput
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write a message…"
          maxLength={280}
          className="flex-1"
        />
        <Button type="submit" disabled={busy || !body.trim()}>
          {busy ? "…" : "Send"}
        </Button>
      </form>
    </section>
  );
}
