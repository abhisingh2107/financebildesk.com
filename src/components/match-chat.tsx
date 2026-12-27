import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { errText, formatWhenTime } from "@/lib/earn/format";
import { listMatchChat, postMatchChat } from "@/lib/play/api";
import { useDesk } from "./shell";
import { Button, TextInput } from "./ui";

/** Private chat between the two TDM match players. Last 15 messages; purged when match ends. */
export function MatchChat({ matchId, closed }: { matchId: string; closed?: boolean }) {
  const desk = useDesk();
  const queryClient = useQueryClient();
  const chat = useQuery({
    queryKey: ["match-chat", matchId],
    queryFn: () => listMatchChat({ data: { matchId } }),
    refetchInterval: closed ? false : 3000,
  });
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSend(event: FormEvent) {
    event.preventDefault();
    if (closed) return;
    const text = body.trim();
    if (!text) return;
    setBusy(true);
    try {
      await postMatchChat({ data: { matchId, body: text } });
      setBody("");
      await queryClient.invalidateQueries({ queryKey: ["match-chat", matchId] });
    } catch (error) {
      toast.error(errText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-3xl border border-line bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-2xl">Match chat</h2>
        <p className="text-xs text-muted">{closed ? "Closed" : "Last 15 · private"}</p>
      </div>
      <div className="mt-3 max-h-64 space-y-2 overflow-y-auto rounded-2xl bg-paper p-3">
        {chat.isLoading ? <p className="text-sm text-muted">Loading…</p> : null}
        {!chat.isLoading && !(chat.data?.length) ? (
          <p className="text-sm text-muted">{closed ? "Chat history cleared." : "No messages yet."}</p>
        ) : null}
        {chat.data?.map((msg) => {
          const mine = msg.userId === desk.userId;
          return (
            <div
              key={msg.id}
              className={`rounded-2xl px-3 py-2 text-sm ${mine ? "bg-yellow-100" : "border border-line bg-card"}`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-medium">{msg.name}</p>
                <p className="text-[10px] text-muted">{formatWhenTime(msg.at)}</p>
              </div>
              <p className="mt-0.5 leading-relaxed">{msg.body}</p>
            </div>
          );
        })}
      </div>
      {!closed ? (
        <form onSubmit={(e) => void onSend(e)} className="mt-3 flex gap-2">
          <TextInput
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Message opponent…"
            maxLength={280}
            className="flex-1"
          />
          <Button type="submit" disabled={busy || !body.trim()}>
            {busy ? "…" : "Send"}
          </Button>
        </form>
      ) : null}
    </section>
  );
}
