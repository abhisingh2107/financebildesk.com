import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { BgmiGate } from "@/components/bgmi-gate";
import { Shell, useDesk } from "@/components/shell";
import { Badge, Button, Field, TextInput } from "@/components/ui";
import { errText, fileToImage, formatWhenTime, inr } from "@/lib/earn/format";
import { getPlayState, getTournament, inviteTournamentTeammate, joinTournament, setTournamentTeamName, listMyTournamentInvites, respondTournamentInvite, submitTournamentResult, submitTournamentRoom } from "@/lib/play/api";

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
      {row.winners && row.winners.length > 0 ? (
        <div className="mt-4 space-y-2">
          <p className="font-medium">Prize winners</p>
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

      {row.mine && (row.teamMaxSize ?? 1) > 1 ? (
        <TeamPanel
          tournamentId={row.id}
          teamMaxSize={row.teamMaxSize ?? 4}
          teamMinSize={(row as any).teamMinSize ?? 2}
          myTeam={row.myTeam ?? []}
          myTeamName={(row as any).myTeamName ?? ""}
          canInvite={Boolean(row.canInviteTeammate)}
          isCaptain={Boolean((row as any).isCaptain)}
          teamNeedsMore={Boolean((row as any).teamNeedsMore)}
          status={row.status}
          onChanged={async () => {
            await queryClient.invalidateQueries({ queryKey: ["cup", tournamentId] });
          }}
        />
      ) : null}

      <PendingInvites
        tournamentId={row.id}
        mine={Boolean(row.mine)}
        status={row.status}
        onChanged={async () => {
          await queryClient.invalidateQueries({ queryKey: ["cup", tournamentId] });
          await queryClient.invalidateQueries({ queryKey: ["me"] });
        }}
      />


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


      {row.prizeSlots && row.prizeSlots.length > 0 ? (
        <section className="rounded-3xl border border-line bg-card p-5">
          <h2 className="font-display text-2xl">Prize structure</h2>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {row.prizeSlots.map((s) => (
              <div key={`${s.fromRank}-${s.toRank}`} className="rounded-2xl border border-line px-4 py-3 text-sm">
                Rank {s.fromRank === s.toRank ? `#${s.fromRank}` : `#${s.fromRank}–#${s.toRank}`}
                <span className="ml-2 font-semibold">{inr(s.amountCents)}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {row.mine && row.status === "live" && row.resultUploadOpensAt && !row.myResult && !row.canSubmitResult ? (
        <section className="rounded-3xl border border-amber-300 bg-amber-50 p-5">
          <h2 className="font-display text-2xl">Result upload opens soon</h2>
          <p className="mt-1 text-sm text-muted">
            Match is live. You can upload your finishing number and screenshot after 10 minutes
            (opens {formatWhenTime(row.resultUploadOpensAt)}).
          </p>
        </section>
      ) : null}

      {row.myResult ? (
        <section className={`rounded-3xl border p-5 ${
          row.myResult.reviewStatus === "approved"
            ? "border-pine/40 bg-pine/5"
            : row.myResult.reviewStatus === "rejected"
              ? "border-red-300 bg-red-50"
              : "border-amber-300 bg-amber-50"
        }`}>
          <h2 className="font-display text-2xl">
            {row.myResult.reviewStatus === "approved"
              ? row.status === "completed"
                ? "You are a winner"
                : "Result verified"
              : row.myResult.reviewStatus === "rejected"
                ? "Result rejected"
                : "Your result submitted"}
          </h2>
          <p className="mt-1 text-sm">
            {row.myResult.reviewStatus === "approved"
              ? row.status === "completed"
                ? <>Rank <strong>#{row.myResult.claimedRank}</strong> confirmed. Prize is credited to your wallet (see winners below).</>
                : <>Owner verified rank <strong>#{row.myResult.claimedRank}</strong>. Prize pays when the tournament is completed.</>
              : row.myResult.reviewStatus === "rejected"
                ? <>Your claimed rank <strong>#{row.myResult.claimedRank}</strong> was rejected as invalid. A warning was issued.</>
                : <>You claimed rank <strong>#{row.myResult.claimedRank}</strong>. Waiting for owner confirmation.</>}
          </p>
        </section>
      ) : null}

      {row.verifiedPlacements && row.verifiedPlacements.length > 0 ? (
        <section className="rounded-3xl border border-line bg-card p-5">
          <h2 className="font-display text-2xl">
            {row.status === "completed" ? "Final standings" : "Verified placements"}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {row.status === "completed" ? "Owner-confirmed ranks for this tournament." : "Ranks approved by owner so far."}
          </p>
          <div className="mt-3 space-y-2">
            {row.verifiedPlacements.map((p) => (
              <p key={p.userId + "-" + p.rank} className="rounded-2xl border border-line px-4 py-3 text-sm">
                <span className="font-semibold">#{p.rank}</span> · {p.ign}
                {row.winners?.find((w) => w.ign === p.ign) ? (
                  <span className="text-pine"> · {inr(row.winners.find((w) => w.ign === p.ign)!.amountCents)} paid</span>
                ) : null}
              </p>
            ))}
          </div>
        </section>
      ) : null}

      {row.canSubmitResult ? (
        <ResultUploadForm tournamentId={row.id} onDone={async () => { await queryClient.invalidateQueries({ queryKey: ["cup", tournamentId] }); }} />
      ) : null}

      {row.canProvideRoom ? (
        <ProvideRoomForm
          tournamentId={row.id}
          onDone={async () => {
            await queryClient.invalidateQueries({ queryKey: ["cup", tournamentId] });
          }}
        />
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


function ResultUploadForm({ tournamentId, onDone }: { tournamentId: string; onDone: () => Promise<void> }) {
  const [rank, setRank] = useState("");
  const [shot, setShot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <section className="rounded-3xl border border-line bg-card p-5">
      <h2 className="font-display text-2xl">Upload your result</h2>
      <p className="mt-1 text-sm text-muted">
        Enter the number (spot) you finished at, and upload a screenshot of the result screen.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Your finishing number / spot">
          <TextInput
            type="number"
            min={1}
            max={256}
            value={rank}
            onChange={(e) => setRank(e.target.value)}
            placeholder="e.g. 3"
          />
        </Field>
        <Field label="Result screenshot">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="block w-full text-sm"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              void fileToImage(file).then(setShot).catch((err) => toast.error(errText(err)));
            }}
          />
        </Field>
      </div>
      {shot ? <p className="mt-2 text-xs text-pine">Screenshot ready</p> : null}
      <Button
        type="button"
        className="mt-3"
        disabled={busy || !rank || !shot}
        onClick={() => {
          if (!shot) return;
          setBusy(true);
          void submitTournamentResult({ data: { tournamentId, rank: Number(rank), image: shot } })
            .then(async () => {
              toast.success("Result submitted");
              await onDone();
            })
            .catch((e) => toast.error(errText(e)))
            .finally(() => setBusy(false));
        }}
      >
        {busy ? "Submitting…" : "Submit rank + proof"}
      </Button>
    </section>
  );
}



function TeamPanel({
  tournamentId,
  teamMaxSize,
  teamMinSize,
  myTeam,
  myTeamName,
  canInvite,
  isCaptain,
  teamNeedsMore,
  status,
  onChanged,
}: {
  tournamentId: string;
  teamMaxSize: number;
  teamMinSize: number;
  myTeam: { userId: string; ign: string; uid: string; isCaptain: boolean }[];
  myTeamName: string;
  canInvite: boolean;
  isCaptain: boolean;
  teamNeedsMore: boolean;
  status: string;
  onChanged: () => Promise<void>;
}) {
  const [uid, setUid] = useState("");
  const [teamName, setTeamName] = useState(myTeamName || "");
  const [busy, setBusy] = useState(false);
  const count = myTeam.length || 1;

  return (
    <section className="rounded-3xl border border-line bg-card p-5">
      <h2 className="font-display text-2xl">Your team / squad</h2>
      <p className="mt-1 text-sm text-muted">
        {isCaptain
          ? <>Squad: minimum <strong>{teamMinSize}</strong>, up to <strong>{teamMaxSize}</strong>. Invite teammates by BGMI UID.</>
          : <>You joined this squad via invite. Teammates are listed below.</>}
      </p>

      {myTeamName ? (
        <p className="mt-2 text-sm">
          Team name: <span className="font-semibold">{myTeamName}</span>
        </p>
      ) : null}

      {isCaptain && teamNeedsMore ? (
        <p className="mt-2 rounded-2xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          You need at least {teamMinSize} players in your squad (currently {count}). Invite a teammate.
        </p>
      ) : null}

      {isCaptain ? (
      <div className="mt-3">
        <Field label="Mention your team name (optional)">
          <div className="flex flex-wrap gap-2">
            <TextInput
              className="max-w-xs"
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              placeholder="Squad name / team name"
              maxLength={40}
            />
            <Button
              type="button"
              variant="quiet"
              disabled={busy || status === "completed" || status === "cancelled"}
              onClick={() => {
                setBusy(true);
                void setTournamentTeamName({ data: { tournamentId, teamName: teamName.trim() } })
                  .then(async () => {
                    toast.success(teamName.trim() ? "Team name saved" : "Team name cleared");
                    await onChanged();
                  })
                  .catch((e) => toast.error(errText(e)))
                  .finally(() => setBusy(false));
              }}
            >
              Save name
            </Button>
          </div>
        </Field>
      </div>
      ) : null}

      <div className="mt-3 space-y-2">
        <p className="text-xs font-semibold tracking-wide text-muted uppercase">Members ({count}/{teamMaxSize})</p>
        {myTeam.length ? (
          myTeam.map((m) => (
            <p key={m.userId} className="rounded-2xl border border-line px-4 py-3 text-sm">
              {m.ign} · UID {m.uid}
              {m.isCaptain ? <span className="ml-2 text-xs text-copper">Captain</span> : null}
            </p>
          ))
        ) : (
          <p className="text-sm text-muted">Only you so far — invite at least one teammate for squad.</p>
        )}
      </div>

      {canInvite && status === "open" ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <TextInput
            className="max-w-xs"
            value={uid}
            onChange={(e) => setUid(e.target.value)}
            placeholder="Friend BGMI UID"
          />
          <Button
            type="button"
            disabled={busy || !uid.trim()}
            onClick={() => {
              setBusy(true);
              void inviteTournamentTeammate({ data: { tournamentId, bgmiUid: uid.trim() } })
                .then(async (r) => {
                  toast.success(`Invite sent to ${r.toIgn}`);
                  setUid("");
                  await onChanged();
                })
                .catch((e) => toast.error(errText(e)))
                .finally(() => setBusy(false));
            }}
          >
            {busy ? "Sending…" : "Invite teammate"}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function PendingInvites({
  tournamentId,
  mine,
  status,
  onChanged,
}: {
  tournamentId: string;
  mine: boolean;
  status: string;
  onChanged: () => Promise<void>;
}) {
  const invites = useQuery({
    queryKey: ["cup-invites", tournamentId],
    queryFn: () => listMyTournamentInvites({ data: { tournamentId } }),
  });
  const [busy, setBusy] = useState(false);
  if (!invites.data?.length) return null;
  return (
    <section className="rounded-3xl border border-amber-300 bg-amber-50 p-5">
      <h2 className="font-display text-2xl">Team invites</h2>
      <div className="mt-3 space-y-3">
        {invites.data.map((inv) => (
          <div key={inv.id} className="rounded-2xl border border-line bg-card px-4 py-3">
            <p className="text-sm font-medium">{inv.fromIgn} invited you to their team</p>
            {!mine && status === "open" ? (
              <p className="mt-1 text-xs text-muted">Accept, then register (pay entry) to join their squad.</p>
            ) : null}
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void respondTournamentInvite({ data: { inviteId: inv.id, action: "accept" } })
                    .then(async (r) => {
                      toast.success((r as any).message || "Joined the team. Entry fee deducted if required.");
                      await onChanged();
                      await invites.refetch();
                    })
                    .catch((e) => toast.error(errText(e)))
                    .finally(() => setBusy(false));
                }}
              >
                Accept
              </Button>
              <Button
                type="button"
                variant="quiet"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void respondTournamentInvite({ data: { inviteId: inv.id, action: "decline" } })
                    .then(async () => {
                      toast.success("Invite declined");
                      await invites.refetch();
                    })
                    .catch((e) => toast.error(errText(e)))
                    .finally(() => setBusy(false));
                }}
              >
                Decline
              </Button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function ProvideRoomForm({ tournamentId, onDone }: { tournamentId: string; onDone: () => Promise<void> }) {
  const [roomId, setRoomId] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <section className="rounded-3xl border border-amber-300 bg-amber-50 p-5">
      <h2 className="font-display text-2xl">Create room for staff</h2>
      <p className="mt-1 text-sm text-muted">
        Owner/admin asked you to create the custom room. Open BGMI, create the room, then enter Room ID and password here and submit.
        Staff will publish it for all registered players.
      </p>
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
