import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { BgmiGate } from "@/components/bgmi-gate";
import { Shell, useDesk } from "@/components/shell";
import { Badge, Button, Field, TextInput } from "@/components/ui";
import { errText, formatWhenTime, inr } from "@/lib/earn/format";
import { getPlayState, getTournament, joinTournament, submitTournamentRoom } from "@/lib/play/api";

export const Route = createFileRoute("/tournaments/$tournamentId")({
  component: () => (
    <Shell>
      <BgmiGate>
        <Cup />
      </BgmiGate>
    </Shell>
  ),
});

function Cup() {
  const { tournamentId } = Route.useParams();
  const desk = useDesk();
  const queryClient = useQueryClient();
  const cup = useQuery({ queryKey: ["cup", tournamentId, desk.userId], queryFn: () => getTournament({ data: { id: tournamentId } }) });
  const play = useQuery({ queryKey: ["play", desk.userId], queryFn: () => getPlayState() });
  const [busy, setBusy] = useState(false);
  const row = cup.data;
  if (cup.isLoading) return <p className="text-sm text-muted">Loading tournament…</p>;
  if (!row) return <p className="text-sm text-muted">This tournament is not published.</p>;

  async function register() {
    setBusy(true);
    try {
      await joinTournament({ data: { id: row!.id } });
      toast.success("Registered with your saved BGMI profile");
      await queryClient.invalidateQueries({ queryKey: ["cup", tournamentId] });
      await queryClient.invalidateQueries({ queryKey: ["me"] });
    } catch (error) {
      toast.error(errText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Link to="/tournaments" className="text-sm text-copper">All tournaments</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="font-display text-4xl">{row.title}</h1>
        <Badge tone={row.mine ? "pine" : "ink"}>{row.status}</Badge>
      </div>
      <p className="text-sm leading-relaxed text-muted">{row.description}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Tile label="Entry" value={inr(row.entryFee)} />
        <Tile label="Prize" value={inr(row.prizePool)} />
        <Tile label="Players" value={`${row.joined}/${row.maxPlayers}`} />
      </div>
      <article className="rounded-3xl border border-line bg-card p-5 text-sm">
        <p>Format {row.format}{row.mapName ? ` · ${row.mapName}` : ""}</p>
        <p className="mt-1">{row.startsAt ? `Starts ${formatWhenTime(row.startsAt)}` : "Start time will be announced."}</p>
        {row.prizeNotes ? <p className="mt-3 whitespace-pre-wrap text-muted">{row.prizeNotes}</p> : null}
        {row.rules ? <p className="mt-3 whitespace-pre-wrap text-muted">{row.rules}</p> : null}
        {row.resultNotes ? <p className="mt-3">Result: {row.resultNotes}</p> : null}
      {row.winners?.length ? (
        <div className="mt-4 space-y-2">
          <p className="font-medium">Winners</p>
          {row.winners.map((winner) => (
            <p key={winner.publicId} className="text-sm">
              {winner.ign} · {inr(winner.amountCents)} · {winner.publicId}
              {winner.note ? ` · ${winner.note}` : ""}
            </p>
          ))}
        </div>
      ) : null}
      </article>
      {play.data?.bgmi ? <p className="text-sm">You play as <span className="font-medium">{play.data.bgmi.ign}</span> · UID {play.data.bgmi.uid}</p> : null}
      {row.status === "open" && !row.mine ? (
        <Button type="button" disabled={busy || desk.status !== "active"} onClick={() => void register()}>
          {busy ? "Registering…" : row.entryFee ? `Register · ${inr(row.entryFee)}` : "Register free"}
        </Button>
      ) : null}
      {row.mine ? <p className="text-sm text-pine">You are registered. The desk will not ask for your UID again.</p> : null}

      {row.room?.roomId ? (
        <section className="rounded-3xl border-2 border-yellow-400 bg-ink px-5 py-5 text-paper shadow-lg">
          <p className="text-xs tracking-[0.16em] text-yellow-300 uppercase">Live room · join now</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <p className="text-xs text-paper/60">Room ID</p>
              <p className="font-display text-3xl tracking-wide">{row.room.roomId}</p>
              <Button type="button" className="mt-2" variant="quiet" onClick={() => void navigator.clipboard.writeText(row.room!.roomId).then(() => toast.success("Room ID copied"))}>Copy</Button>
            </div>
            <div>
              <p className="text-xs text-paper/60">Password</p>
              <p className="font-display text-3xl tracking-wide">{row.room.password}</p>
              <Button type="button" className="mt-2" variant="quiet" onClick={() => void navigator.clipboard.writeText(row.room!.password).then(() => toast.success("Password copied"))}>Copy</Button>
            </div>
          </div>
        </section>
      ) : null}

      {row.canProvideRoom ? (
        <ProvideRoomForm tournamentId={row.id} onDone={async () => { await queryClient.invalidateQueries({ queryKey: ["cup", tournamentId] }); }} />
      ) : null}

      {row.roster ? (
        <section>
          <h2 className="font-display text-2xl">Registered players</h2>
          <div className="mt-3 space-y-2">
            {row.roster.map((player) => (
              <p key={player.userId} className="rounded-2xl border border-line bg-card px-4 py-3 text-sm">
                {player.ign} · UID {player.uid} · paid {inr(player.paid)}
              </p>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function ProvideRoomForm({ tournamentId, onDone }: { tournamentId: string; onDone: () => Promise<void> }) {
  const [roomId, setRoomId] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <section className="rounded-3xl border border-amber-300 bg-amber-50 p-5">
      <h2 className="font-display text-2xl">Create room for staff</h2>
      <p className="mt-1 text-sm text-muted">Staff asked you to create the custom room. Enter Room ID and password after you create it in BGMI.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Room ID"><TextInput value={roomId} onChange={(e) => setRoomId(e.target.value)} placeholder="e.g. qwert" /></Field>
        <Field label="Password"><TextInput value={password} onChange={(e) => setPassword(e.target.value)} placeholder="e.g. 12345" /></Field>
      </div>
      <Button
        type="button"
        className="mt-3"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void submitTournamentRoom({ data: { tournamentId, roomId, roomPassword: password } })
            .then(async () => {
              toast.success("Room submitted. Staff will publish it for everyone.");
              await onDone();
            })
            .catch((e) => toast.error(errText(e)))
            .finally(() => setBusy(false));
        }}
      >
        {busy ? "Submitting…" : "Submit room to staff"}
      </Button>
    </section>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-3xl border border-line bg-card px-4 py-4">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 font-display text-2xl">{value}</p>
    </div>
  );
}
