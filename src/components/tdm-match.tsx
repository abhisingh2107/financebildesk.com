import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { errText, fileToImage, formatWhenTime, inr } from "@/lib/earn/format";
import {
  adminDecide, adminRefund, adminSetRoom, confirmJoined, getMatch, notifyAdmin, notifyOpponent,
  rejectCancel, requestCancel, setRoomChoice, setSlide, submitCheatReport, submitResult, submitRoom, type MatchView,
} from "@/lib/play/api";
import { MatchChat } from "./match-chat";
import { useDesk } from "./shell";
import { Badge, Button, Field, TextInput } from "./ui";
import { UserPush } from "./user-push";
import { unlockNotificationAudio } from "@/lib/play/notify-client";

const STATUS: Record<string, string> = {
  WAITING_FOR_PLAYER: "Waiting for players",
  WAITING_FOR_ROOM: "Waiting for a room",
  WAITING_FOR_ROOM_JOINED: "Confirm room joined",
  IN_PROGRESS: "Waiting for results",
  WAITING_FOR_SCREENSHOT: "Waiting for results",
  REVIEW_IN_PROGRESS: "Review in progress",
  UNDER_ADMIN_REVIEW: "Under admin review",
  COMPLETED: "Completed",
  DISPUTED: "Disputed",
  CANCELLED: "Cancelled – Refunded",
};

export function TdmMatch({ matchId }: { matchId: string }) {
  const desk = useDesk();
  const queryClient = useQueryClient();
  const match = useQuery({
    queryKey: ["match", matchId, desk.userId],
    queryFn: () => getMatch({ data: { matchId } }),
    refetchInterval: (q) =>
      q.state.data?.status === "REVIEW_IN_PROGRESS" ? 1000 : 4000,
  });
  const view = match.data;
  if (match.isLoading) return <p className="text-sm text-muted">Loading match…</p>;
  if (!view) return <div><p className="font-display text-2xl">Match unavailable</p><Link to="/tdm" className="mt-3 inline-block text-sm text-copper">Back to lobby</Link></div>;
  return <MatchBody view={view} onChange={() => queryClient.invalidateQueries({ queryKey: ["match", matchId] })} />;
}

function MatchBody({ view, onChange }: { view: MatchView; onChange: () => void }) {
  const me = view.players.find((player) => player.userId === view.yourUserId) ?? null;
  const host = view.players.find((player) => player.slot === 1);
  const guest = view.players.find((player) => player.slot === 2);
  const isHost = view.yourSlot === 1;
  const isGuest = view.yourSlot === 2;
  const roomReady = Boolean(view.room);
  const openRoom = ["WAITING_FOR_PLAYER", "WAITING_FOR_ROOM"].includes(view.status) && !view.settled;
  const [roomId, setRoomId] = useState("");
  const [password, setPassword] = useState("");
  const [claim, setClaim] = useState<"win" | "not_win" | "draw">("win");
  const [image, setImage] = useState<string | null>(null);
  const [cheatEvidence, setCheatEvidence] = useState<string | null>(null);
  const [cheatMessage, setCheatMessage] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [skew, setSkew] = useState(() => Date.now() - new Date(view.serverNow).getTime());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    setSkew(Date.now() - new Date(view.serverNow).getTime());
  }, [view.serverNow]);

  async function run(action: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await action();
      toast.success(ok);
      onChange();
    } catch (error) {
      toast.error(errText(error));
    } finally {
      setBusy(false);
    }
  }

  const resultOpensAt = view.bothJoinedAt ? new Date(view.bothJoinedAt).getTime() + 3 * 60 * 1000 : null;
  const startRemaining = resultOpensAt == null ? null : Math.max(0, resultOpensAt - (now - skew));
  const responseRemaining = view.deadline ? Math.max(0, new Date(view.deadline).getTime() - (now - skew)) : null;
  const windowOpen = startRemaining === 0 && (responseRemaining == null || responseRemaining > 0);
  const showHostChoice = isHost && openRoom && !roomReady && !view.notified && host?.hasRoomCard == null;
  const showHostForm = isHost && openRoom && !roomReady && host?.hasRoomCard === true && !view.notified;
  const showGuestChoice = isGuest && openRoom && !roomReady && host?.hasRoomCard === false && !view.notified && guest?.hasRoomCard !== true;
  const showGuestForm = isGuest && openRoom && !roomReady && host?.hasRoomCard === false && guest?.hasRoomCard === true && !view.notified;
  const canConfirm = roomReady && view.status === "WAITING_FOR_ROOM_JOINED" && me && !me.roomJoinedAt;
  const canShoot = Boolean(me && !me.screenshotAt && windowOpen && (view.status === "IN_PROGRESS" || view.status === "WAITING_FOR_SCREENSHOT"));
  const winner = view.players.find((player) => player.userId === view.winnerUserId);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs tracking-[0.16em] text-copper uppercase">{view.code}</p>
          <h1 className="font-display text-4xl">{STATUS[view.status] ?? view.status}</h1>
        </div>
        <div className="flex items-center gap-3"><UserPush /><Link to="/tdm" className="text-sm text-copper">Lobby</Link></div>
      </div>
      <section className="grid gap-3 rounded-3xl border border-line bg-card p-5 sm:grid-cols-3">
        <Stat label="Entry each" value={inr(view.entryFee)} />
        <Stat label="Prize pool" value={inr(view.prizePool || view.entryFee)} />
        <Stat
          label={view.feePercent ? `Winner after ${view.feePercent}%` : "Winner share"}
          value={view.winnerPayout ? inr(view.winnerPayout) : view.roomSource === "admin" ? "85% if staff room" : "90% with a player room"}
        />
      </section>
      <section className="rounded-3xl border border-line bg-card p-5">
        <h2 className="font-display text-2xl">Players</h2>
        <div className="mt-3 space-y-3">
          {view.players.map((player) => (
            <div key={player.userId} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper px-3 py-3">
              <div>
                <p className="font-medium">{player.ign} {player.userId === view.yourUserId ? "· you" : ""}</p>
                <p className="text-xs text-muted">UID {player.uid} · slot {player.slot}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {player.roomJoinedAt ? <Badge tone="pine">Room joined</Badge> : null}
                {player.claim ? (
                  <Badge>
                    {player.claim === "win" ? "Claims win" : player.claim === "draw" ? "Draw" : "Not win"}
                  </Badge>
                ) : null}
                {player.slideOk ? <Badge>Slide ok</Badge> : null}
              </div>
            </div>
          ))}
          {view.players.length < 2 ? <p className="text-sm text-muted">Waiting for the second player.</p> : null}
        </div>
      </section>

      {showHostChoice ? (
        <Choice
          title="Do you have a room card?"
          busy={busy}
          onYes={() => void run(() => setRoomChoice({ data: { matchId: view.id, hasCard: true } }), "You will create the room")}
          onNo={() => void run(() => setRoomChoice({ data: { matchId: view.id, hasCard: false } }), "Waiting for the other player or staff")}
          yes="I have a room card"
          no="I don't have a room card"
        />
      ) : null}
      {showHostForm || showGuestForm ? (
        <form
          className="space-y-3 rounded-3xl border border-line bg-card p-5"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => submitRoom({ data: { matchId: view.id, roomId, password } }), "Room saved");
          }}
        >
          <h2 className="font-display text-2xl">Custom room</h2>
          <Field label="Room ID"><TextInput value={roomId} onChange={(e) => setRoomId(e.target.value)} required /></Field>
          <Field label="Password"><TextInput value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
          <Button type="submit" disabled={busy}>Submit room</Button>
        </form>
      ) : null}
      {showGuestChoice ? (
        <Choice
          title="Player 1 has no room card"
          busy={busy}
          onYes={() => void run(() => setRoomChoice({ data: { matchId: view.id, hasCard: true } }), "Use your room card")}
          onNo={() => void run(() => notifyAdmin({ data: { matchId: view.id } }), "Staff notified")}
          yes="Use my room card"
          no="Notify admin"
        />
      ) : null}
      {isHost && host?.hasRoomCard === false && !roomReady && !guest ? (
        <p className="rounded-3xl bg-paper px-5 py-4 text-sm">You have no room card. When player 2 joins they can bring one or call staff.</p>
      ) : null}
      {isGuest && openRoom && !roomReady && host?.hasRoomCard === true ? (
        <p className="rounded-3xl bg-paper px-5 py-4 text-sm">Player 1 is creating the custom room. You will only confirm ROOM JOINED — no room card choice and no password field.</p>
      ) : null}
      {isGuest && openRoom && !roomReady && host?.hasRoomCard == null ? (
        <p className="rounded-3xl bg-paper px-5 py-4 text-sm">Waiting for player 1 to choose whether they have a room card.</p>
      ) : null}
      {view.notified && !roomReady ? (
        <p className="rounded-3xl bg-paper px-5 py-4 text-sm">Staff has been asked to create the room. Both of you will see the same Room ID and password.</p>
      ) : null}

      {view.room && (me || view.staff) ? (
        <section className="rounded-3xl bg-ink p-5 text-paper">
          <p className="text-xs tracking-[0.16em] text-paper/60 uppercase">{view.roomSource === "admin" ? "Staff room · 15% total fee" : "Player room · 10% total fee"}</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Copy label="Room ID" value={view.room.roomId} />
            <Copy label="Password" value={view.room.password} />
          </div>
          {canConfirm ? (
            <Button className="mt-4 !bg-copper !text-white hover:!bg-copper/90" type="button" disabled={busy} onClick={() => void run(() => confirmJoined({ data: { matchId: view.id } }), "Room joined")}>
              ROOM JOINED
            </Button>
          ) : null}
          {me?.roomJoinedAt && view.status === "WAITING_FOR_ROOM_JOINED" ? (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <p className="text-sm text-paper/70">Waiting for the other player to confirm.</p>
              <Button
                type="button"
                variant="quiet"
                disabled={busy}
                onClick={() => {
                  unlockNotificationAudio();
                  void run(() => notifyOpponent({ data: { matchId: view.id } }), "Opponent notified");
                }}
              >
                Notify Opponent
              </Button>
            </div>
          ) : null}
        </section>
      ) : null}

      {me && !view.settled && view.status === "IN_PROGRESS" ? (
        <label className="flex min-h-11 items-center gap-2 rounded-3xl border border-line bg-card px-5 text-sm">
          <input
            type="checkbox"
            checked={me.slideOk}
            onChange={(e) => void run(() => setSlide({ data: { matchId: view.id, ok: e.target.checked } }), "Slide preference saved")}
          />
          I agree to slide. It is allowed only if both players agree.
        </label>
      ) : null}

      {me && !me.screenshotAt && startRemaining != null && startRemaining > 0 && view.status === "IN_PROGRESS" ? (
        <section className="rounded-3xl border border-line bg-card p-5">
          <h2 className="font-display text-2xl">Match in progress</h2>
          <p className="mt-2 text-sm text-muted">Win / Not Win aur proof submit ka option 3 minutes complete hone ke baad khulega.</p>
          <p className="mt-2 text-lg font-semibold text-copper">Result option opens in {Math.floor(startRemaining / 60000)}:{String(Math.floor((startRemaining % 60000) / 1000)).padStart(2, "0")}</p>
        </section>
      ) : null}

      {canShoot ? (
        <div className="grid items-start gap-3 md:grid-cols-2">
          <form
            className="space-y-3 rounded-3xl border border-line bg-card p-5"
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              const needsShot = claim === "win";
              if (needsShot && !image) {
                toast.error("Win claim needs a result screenshot. Tap Choose screenshot.");
                return;
              }
              void run(
                () => submitResult({ data: { matchId: view.id, claim, image: image ?? undefined } }),
                claim === "win" ? "Screenshot sent" : "Result submitted",
              );
            }}
          >
            <h2 className="font-display text-2xl">Result</h2>
            {responseRemaining != null ? (
              <p className="text-sm text-copper">Other player has {Math.ceil(responseRemaining / 1000)}s left to respond.</p>
            ) : (
              <p className="text-sm text-muted">Your first submitted result starts the opponent’s 5-minute response window.</p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setClaim("win")}
                className={`min-h-11 rounded-full px-4 text-sm ${claim === "win" ? "bg-pine text-paper" : "border border-line"}`}
              >
                Win
              </button>
              <button
                type="button"
                onClick={() => setClaim("not_win")}
                className={`min-h-11 rounded-full px-4 text-sm ${claim === "not_win" ? "bg-ink text-paper" : "border border-line"}`}
              >
                Not win
              </button>
              <button
                type="button"
                onClick={() => setClaim("draw")}
                className={`min-h-11 rounded-full px-4 text-sm ${claim === "draw" ? "bg-copper text-paper" : "border border-line"}`}
              >
                Draw
              </button>
            </div>
            {claim === "win" ? (
              <div className="space-y-2 rounded-2xl border border-dashed border-copper/50 bg-paper p-4">
                <p className="text-sm font-medium text-ink">Screenshot required for Win</p>
                <p className="text-xs text-muted">Upload the end-screen / kill feed proof of your win.</p>
                <label className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-paper">
                  {image ? "Change screenshot" : "Choose screenshot"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      void fileToImage(file)
                        .then(setImage)
                        .catch((error) => toast.error(errText(error)));
                    }}
                  />
                </label>
                {image ? (
                  <img src={image} alt="Selected screenshot" className="mt-2 max-h-40 w-full rounded-xl object-contain bg-card" />
                ) : (
                  <p className="text-xs text-copper">No file selected yet.</p>
                )}
              </div>
            ) : (
              <p className="rounded-2xl bg-paper px-3 py-2 text-xs text-muted">
                {claim === "draw"
                  ? "Draw selected — screenshot is optional. You can submit without uploading."
                  : "Not win selected — screenshot is optional. You can submit without uploading."}
              </p>
            )}
            {claim !== "win" ? (
              <div className="space-y-2">
                <label className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-full border border-line bg-card px-4 text-sm font-medium">
                  {image ? "Change screenshot (optional)" : "Choose screenshot (optional)"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      void fileToImage(file)
                        .then(setImage)
                        .catch((error) => toast.error(errText(error)));
                    }}
                  />
                </label>
                {image ? <img src={image} alt="" className="max-h-32 w-full rounded-xl object-contain bg-paper" /> : null}
              </div>
            ) : null}
            <Button type="submit" disabled={busy || (claim === "win" && !image)}>
              {busy ? "Submitting…" : claim === "win" ? "Submit with screenshot" : "Submit result"}
            </Button>
          </form>

          <form
            className="space-y-3 rounded-3xl border border-red-300/50 bg-card p-5"
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              if (!cheatEvidence) {
                toast.error("Upload cheating evidence first.");
                return;
              }
              void run(() => submitCheatReport({ data: { message: cheatMessage, matchCode: view.code, image: cheatEvidence } }), "Cheating report sent to admin");
              setCheatMessage("");
              setCheatEvidence(null);
            }}
          >
            <h2 className="font-display text-2xl">Report Cheating / Hacking</h2>
            <p className="text-sm text-muted">Report ESP, aimbot, wallhack, or other unfair play. Admin will review the evidence before taking action.</p>
            <Field label="What did you notice?">
              <textarea className="min-h-24 w-full rounded-2xl border border-line bg-paper p-3 text-sm" value={cheatMessage} onChange={(e) => setCheatMessage(e.target.value)} minLength={8} maxLength={800} required placeholder="Describe the suspected cheating…" />
            </Field>
            <Field label="Evidence screenshot">
              <label className="inline-flex min-h-12 cursor-pointer items-center justify-center rounded-full bg-ink px-5 text-sm font-semibold text-paper">
                {cheatEvidence ? "Change evidence screenshot" : "Choose evidence screenshot"}
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  void fileToImage(file).then(setCheatEvidence).catch((error) => toast.error(errText(error)));
                }} />
              </label>
              {cheatEvidence ? <img src={cheatEvidence} alt="" className="mt-2 max-h-32 w-full rounded-xl object-contain bg-paper" /> : null}
            </Field>
            {cheatEvidence ? <img src={cheatEvidence} alt="Cheating evidence preview" className="max-h-36 rounded-xl border border-line object-contain" /> : null}
            <Button type="submit" disabled={busy || cheatMessage.trim().length < 8 || !cheatEvidence}>Submit report to admin</Button>
            <a className="inline-flex min-h-11 items-center justify-center rounded-full border border-line px-4 text-sm font-medium text-copper" href={`https://t.me/Auric_Admin?text=${encodeURIComponent(`Cheating report · Match ${view.code} · ${cheatMessage || "I have evidence to share."}`)}`} target="_blank" rel="noreferrer">Message @Auric_Admin on Telegram</a>
            <p className="text-xs text-muted">The uploaded evidence is saved in the website for Admin review. Attach the original screenshot/video separately in Telegram if requested.</p>
          </form>
        </div>
      ) : null}
      {me && !me.screenshotAt && startRemaining === 0 && responseRemaining != null && responseRemaining === 0 && (view.status === "IN_PROGRESS" || view.status === "WAITING_FOR_SCREENSHOT") ? (
        <p className="rounded-3xl bg-paper px-5 py-4 text-sm">The 5-minute window has closed. If only one screenshot arrived, the server names that player the winner.</p>
      ) : null}
      {view.status === "REVIEW_IN_PROGRESS" || view.status === "UNDER_ADMIN_REVIEW" ? (
        <section className="rounded-3xl border border-line bg-card p-5">
          <h2 className="font-display text-2xl">
            {view.status === "REVIEW_IN_PROGRESS" ? "Automatic review" : "Staff verification"}
          </h2>
          <div className="mt-3 space-y-2">
            {view.players.map((player) => (
              <p key={player.userId} className="text-sm">
                <span className="font-medium">Player {player.slot}</span>
                {" · "}
                {player.ign}
                {" · "}
                {player.claim === "win" ? "WIN" : player.claim === "draw" ? "DRAW" : player.claim === "not_win" ? "NOT WIN" : "—"}

              </p>
            ))}
          </div>
          {view.status === "REVIEW_IN_PROGRESS" && view.reviewStartedAt ? (
            <ReviewCountdown startedAt={view.reviewStartedAt} now={now} skew={skew} />
          ) : null}
          {view.status === "UNDER_ADMIN_REVIEW" &&
          view.players.filter((p) => p.claim === "win").length >= 2 ? (
            <p className="mt-3 rounded-2xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
              ⚠️ Both players claimed WIN. Match is under Staff verification. Admin will declare the winner.
            </p>
          ) : view.status === "UNDER_ADMIN_REVIEW" ? (
            <p className="mt-3 text-sm text-muted">Staff is reviewing this match.</p>
          ) : null}
        </section>
      ) : null}

      {view.shots.length ? (
        <section className="space-y-3">
          <h2 className="font-display text-2xl">Screenshots</h2>
          {view.shots.map((shot) => {
            const who = view.players.find((player) => player.userId === shot.userId);
            return (
              <article key={shot.userId} className="rounded-3xl border border-line bg-card p-4">
                <p className="text-sm font-medium">{who?.ign ?? "Player"} · {shot.claim === "win" ? "Win" : shot.claim === "draw" ? "Draw" : "Not win"} · {formatWhenTime(shot.submittedAt)}</p>
                {shot.image ? <img src={shot.image} alt="" className="mt-3 max-h-80 w-full rounded-2xl object-contain bg-paper" /> : <p className="mt-2 text-xs text-muted">Screenshot hidden until staff review.</p>}
              </article>
            );
          })}
        </section>
      ) : null}

      {view.players.length >= 2 ? (
        <MatchChat matchId={view.id} closed={view.settled} />
      ) : null}

      {view.settled ? (
        <section className="rounded-3xl bg-pine-soft p-5">
          <p className="font-display text-2xl">{view.status === "CANCELLED" ? "Match cancelled – refunded" : winner ? `🏆 Winner: ${winner.ign}` : "Result recorded"}</p>
          <p className="mt-2 text-sm">{view.resultReason}</p>
          {view.winnerPayout && view.status === "COMPLETED" ? <p className="mt-2 text-sm">Paid {inr(view.winnerPayout)} to the Auric wallet.</p> : null}
        </section>
      ) : null}

      {!view.settled && view.status === "WAITING_FOR_PLAYER" && view.lobbyExpiresAt ? (
        <LobbyCountdown expiresAt={view.lobbyExpiresAt} serverNow={view.serverNow} onExpire={onChange} />
      ) : null}

      {me && !view.settled && view.cancelRequestedBy ? (
        <section className="rounded-3xl border border-amber-300 bg-amber-50 p-5">
          <h2 className="font-display text-2xl">Cancel request</h2>
          <p className="mt-1 text-sm text-muted">
            {view.cancelRequestedBy === view.yourUserId
              ? "You asked to cancel. Waiting for the other player to agree or reject (3 min)."
              : "Opponent asked to cancel. Agree or reject within 3 minutes, or the match auto-cancels and both get a refund."}
          </p>
          {view.cancelRequestedAt ? (
            <CancelCountdown expiresAt={new Date(new Date(view.cancelRequestedAt).getTime() + 3 * 60 * 1000).toISOString()} serverNow={view.serverNow} onExpire={onChange} />
          ) : null}
          {view.cancelRequestedBy !== view.yourUserId ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(() => requestCancel({ data: { matchId: view.id } }), "Match cancelled and refunded")
                }
              >
                Agree to cancel
              </Button>
              <Button
                type="button"
                variant="quiet"
                disabled={busy}
                onClick={() =>
                  void run(() => rejectCancel({ data: { matchId: view.id } }), "Cancel rejected — match continues")
                }
              >
                Reject cancel
              </Button>
            </div>
          ) : null}
        </section>
      ) : null}

      {me && !view.settled && !view.cancelRequestedBy && ["WAITING_FOR_PLAYER", "WAITING_FOR_ROOM", "WAITING_FOR_ROOM_JOINED"].includes(view.status) ? (
        <Button
          type="button"
          variant="quiet"
          disabled={busy}
          onClick={() =>
            void run(
              () => requestCancel({ data: { matchId: view.id } }),
              view.players.length < 2 ? "Match cancelled and refunded" : "Cancel requested — waiting for opponent",
            )
          }
        >
          {view.players.length < 2 ? "Cancel match (get refund)" : "Request cancel"}
        </Button>
      ) : null}

      {view.staff ? <StaffBox view={view} busy={busy} note={note} setNote={setNote} roomId={roomId} setRoomId={setRoomId} password={password} setPassword={setPassword} run={run} /> : null}
      {view.results.length ? (
        <section>
          <h2 className="font-display text-2xl">Result history</h2>
          <div className="mt-2 space-y-2">
            {view.results.map((row) => (
              <p key={row.at + row.decision} className="text-sm text-muted">{row.decision} · {row.reason} · {formatWhenTime(row.at)}</p>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}



function LobbyCountdown({
  expiresAt,
  serverNow,
  onExpire,
}: {
  expiresAt: string;
  serverNow: string;
  onExpire: () => void;
}) {
  const skew = Date.now() - new Date(serverNow).getTime();
  const [left, setLeft] = useState(() => Math.max(0, new Date(expiresAt).getTime() - (Date.now() - skew)));
  useEffect(() => {
    const t = setInterval(() => {
      const ms = Math.max(0, new Date(expiresAt).getTime() - (Date.now() - skew));
      setLeft(ms);
      if (ms <= 0) {
        clearInterval(t);
        onExpire();
      }
    }, 250);
    return () => clearInterval(t);
  }, [expiresAt, skew, onExpire]);
  const sec = Math.ceil(left / 1000);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return (
    <section className="rounded-3xl border border-line bg-card p-5">
      <p className="text-sm font-semibold text-ink">Waiting for opponent</p>
      <p className="mt-1 text-sm text-muted">
        If nobody joins in <span className="font-semibold tabular-nums">{m}:{String(s).padStart(2, "0")}</span>, this match cancels and your entry is refunded.
      </p>
    </section>
  );
}

function CancelCountdown({
  expiresAt,
  serverNow,
  onExpire,
}: {
  expiresAt: string;
  serverNow: string;
  onExpire: () => void;
}) {
  const skew = Date.now() - new Date(serverNow).getTime();
  const [left, setLeft] = useState(() => Math.max(0, new Date(expiresAt).getTime() - (Date.now() - skew)));
  useEffect(() => {
    const t = setInterval(() => {
      const ms = Math.max(0, new Date(expiresAt).getTime() - (Date.now() - skew));
      setLeft(ms);
      if (ms <= 0) {
        clearInterval(t);
        onExpire();
      }
    }, 250);
    return () => clearInterval(t);
  }, [expiresAt, skew, onExpire]);
  const sec = Math.ceil(left / 1000);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return (
    <p className="mt-2 text-sm font-semibold tabular-nums text-copper">
      Auto-cancel in {m}:{String(s).padStart(2, "0")}
    </p>
  );
}

function StaffBox({
  view, busy, note, setNote, roomId, setRoomId, password, setPassword, run,
}: {
  view: MatchView;
  busy: boolean;
  note: string;
  setNote: (value: string) => void;
  roomId: string;
  setRoomId: (value: string) => void;
  password: string;
  setPassword: (value: string) => void;
  run: (action: () => Promise<unknown>, ok: string) => Promise<void>;
}) {
  const bothNoCard = view.players.length === 2 && view.players.every((player) => player.hasRoomCard === false);
  return (
    <section className="space-y-3 rounded-3xl border border-copper/40 bg-card p-5">
      <h2 className="font-display text-2xl">Staff</h2>
      {view.notified && !view.room && bothNoCard ? (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => adminSetRoom({ data: { matchId: view.id, roomId, password } }), "Room published to both players");
          }}
        >
          <Field label="Room ID"><TextInput value={roomId} onChange={(e) => setRoomId(e.target.value)} required /></Field>
          <Field label="Password"><TextInput value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
          <Button type="submit" disabled={busy}>Save staff room</Button>
        </form>
      ) : null}
      {["UNDER_ADMIN_REVIEW", "DISPUTED"].includes(view.status) ? (
        <div className="space-y-3">
          <Field label="Decision note"><TextInput value={note} onChange={(e) => setNote(e.target.value)} placeholder="What the screenshots show" /></Field>
          <div className="flex flex-wrap gap-2">
            {view.players.map((player) => (
              <Button key={player.userId} type="button" disabled={busy} onClick={() => void run(() => adminDecide({ data: { matchId: view.id, winnerUserId: player.userId, note } }), `${player.ign} paid`)}>
                {player.ign} wins
              </Button>
            ))}
            <Button type="button" variant="quiet" disabled={busy} onClick={() => void run(() => adminDecide({ data: { matchId: view.id, dispute: true, note } }), "Marked disputed")}>Dispute</Button>
          </div>
        </div>
      ) : null}
      {!view.settled ? (
        <Button type="button" variant="quiet" disabled={busy} onClick={() => void run(() => adminRefund({ data: { matchId: view.id, note: note || "Refunded by staff" } }), "Both entries refunded")}>
          Refund both
        </Button>
      ) : null}
    </section>
  );
}

function Choice({ title, yes, no, busy, onYes, onNo }: { title: string; yes: string; no: string; busy: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <section className="rounded-3xl border border-line bg-card p-5">
      <h2 className="font-display text-2xl">{title}</h2>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" disabled={busy} onClick={onYes}>{yes}</Button>
        <Button type="button" variant="quiet" disabled={busy} onClick={onNo}>{no}</Button>
      </div>
    </section>
  );
}

function Copy({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-paper/60">{label}</p>
      <div className="mt-1 flex items-center justify-between gap-2">
        <p className="font-display text-3xl tracking-wide">{value}</p>
        <button type="button" className="rounded-full bg-paper/10 px-3 py-2 text-xs" onClick={() => { void navigator.clipboard.writeText(value); toast.success(`${label} copied`); }}>Copy</button>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 font-display text-2xl">{value}</p>
    </div>
  );
}


function ReviewCountdown({
  startedAt,
  now,
  skew,
}: {
  startedAt: string;
  now: number;
  skew: number;
}) {
  const startMs = new Date(startedAt).getTime();
  const serverAligned = now - skew;
  const ends = startMs + 10_000;
  const left = Math.max(0, Math.ceil((ends - serverAligned) / 1000));
  return (
    <div className="mt-4 rounded-2xl bg-ink px-4 py-3 text-center text-paper">
      <p className="text-xs tracking-[0.16em] uppercase text-paper/70">Auto review</p>
      <p className="mt-1 font-display text-3xl tabular-nums">{left}s</p>
      <p className="mt-1 text-xs text-paper/70">Server settles when the timer hits zero</p>
    </div>
  );
}
