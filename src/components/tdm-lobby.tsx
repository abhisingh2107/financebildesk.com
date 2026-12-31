import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { errText, formatWhenTime, inr } from "@/lib/earn/format";
import { acceptRules, createMatch, getLobby, getPlayState, joinMatch } from "@/lib/play/api";
import { useDesk } from "./shell";
import { Button, PageHead } from "./ui";

const STAKES = [20, 30, 50, 100, 250, 500];

export function TdmLobby() {
  const desk = useDesk();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const play = useQuery({ queryKey: ["play", desk.userId], queryFn: () => getPlayState() });
  const lobby = useQuery({ queryKey: ["lobby", desk.userId], queryFn: () => getLobby(), refetchInterval: 5000 });
  const [fee, setFee] = useState(20);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const rulesOk = play.data?.rulesAccepted || accepted;
  const tdmRule = play.data?.rules.find((rule) => rule.slug === "tdm");

  async function ensureRules() {
    if (play.data?.rulesAccepted) return;
    if (!accepted) throw new Error("Accept the TDM rules first.");
    await acceptRules();
  }

  async function openMatch() {
    setBusy(true);
    try {
      await ensureRules();
      const created = await createMatch({ data: { entryFee: fee } });
      toast.success("Match opened. Entry reserved from your wallet.");
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      await navigate({ to: "/tdm/$matchId", params: { matchId: created.matchId } });
    } catch (error) {
      toast.error(errText(error));
    } finally {
      setBusy(false);
    }
  }

  async function takeSeat(matchId: string) {
    setBusy(true);
    try {
      await ensureRules();
      const joined = await joinMatch({ data: { matchId } });
      toast.success("Seat taken. Entry reserved from your wallet.");
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      await navigate({ to: "/tdm/$matchId", params: { matchId: joined.matchId } });
    } catch (error) {
      toast.error(errText(error));
    } finally {
      setBusy(false);
    }
  }

  const pool = fee * 2;
  return (
    <div>
      <PageHead kicker="Play with Champ" title="Live 1v1 room" lede="Each player pays the entry from the Auric wallet. If a player brings the room card, the winner gets 90%. If staff creates the room, the winner gets 85%. Nothing else is deducted." />
      {lobby.data?.activeMatchId ? (
        <Link to="/tdm/$matchId" params={{ matchId: lobby.data.activeMatchId }} className="mb-4 flex min-h-11 items-center justify-between rounded-3xl bg-ink px-5 text-sm text-paper">
          <span>You are already in a match</span>
          <span>Open</span>
        </Link>
      ) : null}
      <section className="rounded-3xl border border-line bg-card p-5">
        <h2 className="font-display text-2xl">Rules before entry</h2>
        <p className="mt-3 text-sm leading-relaxed whitespace-pre-wrap text-muted">{tdmRule?.body}</p>
        {!play.data?.rulesAccepted ? (
          <label className="mt-4 flex min-h-11 items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
            I accept TDM rules v{play.data?.ruleVersion ?? 1}
          </label>
        ) : (
          <p className="mt-3 text-sm text-pine">Rules v{play.data.ruleVersion} already accepted.</p>
        )}
      </section>
      <section className="mt-4 rounded-3xl border border-line bg-card p-5">
        <h2 className="font-display text-2xl">Open a match</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {STAKES.map((stake) => (
            <button key={stake} type="button" onClick={() => setFee(stake)} className={`min-h-11 rounded-full px-4 text-sm ${fee === stake ? "bg-ink text-paper" : "border border-line"}`}>
              {inr(stake * 100)} each
            </button>
          ))}
        </div>
        <p className="mt-3 text-sm text-muted">
          Prize pool {inr(pool * 100)}. Own room card pays {inr(pool * 90)} to the winner. Admin room pays {inr(pool * 85)}.
        </p>
        <Button className="mt-4" type="button" disabled={busy || !rulesOk || Boolean(lobby.data?.activeMatchId) || desk.status !== "active"} onClick={() => void openMatch()}>
          {busy ? "Working…" : "Create match"}
        </Button>
      </section>
      <h2 className="mt-8 font-display text-2xl">Waiting matches</h2>
      <div className="mt-3 space-y-3">
        {lobby.data?.waiting.length === 0 ? <p className="text-sm text-muted">No one is waiting. Open a match.</p> : null}
        {lobby.data?.waiting.map((row) => (
          <article key={row.id} className="rounded-3xl border border-line bg-card p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-display text-2xl">{row.hostIgn}</p>
              <p className="font-display text-2xl text-copper">{inr(row.entryFee)} entry</p>
            </div>
            <p className="text-sm text-muted">UID {row.hostUid} · {row.code} · {formatWhenTime(row.createdAt)}</p>
            {row.hostUserId === desk.userId ? (
              <Link to="/tdm/$matchId" params={{ matchId: row.id }} className="mt-3 inline-flex min-h-11 items-center text-sm text-copper">Back to your match</Link>
            ) : (
              <Button className="mt-3" type="button" variant="quiet" disabled={busy || !rulesOk || Boolean(lobby.data?.activeMatchId)} onClick={() => void takeSeat(row.id)}>
                Join
              </Button>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
