import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, PageHead, TextArea, TextInput } from "@/components/ui";
import { errText, formatWhenTime, inr } from "@/lib/earn/format";
import {
  adminAwardTournament,
  adminCompleteTournamentResults,
  adminReviewTournamentResult,
  adminListResultSubmissions,
  adminPublishTournamentRoom,
  adminRequestTournamentRoom,
  adminSavePrizeSlots,
  adminSaveTournament,
  getTournament,
  listTournaments,
} from "@/lib/play/api";

export const Route = createFileRoute("/admin/tournaments")({ component: TourneyAdmin });

const STATUSES = ["draft", "open", "closed", "live", "completed", "cancelled"] as const;

function TourneyAdmin() {
  const queryClient = useQueryClient();
  const cups = useQuery({ queryKey: ["cups", "admin"], queryFn: () => listTournaments() });
  const [selected, setSelected] = useState("");
  const detail = useQuery({ queryKey: ["cup", selected, "admin"], queryFn: () => getTournament({ data: { id: selected } }), enabled: Boolean(selected) });
  return (
    <div>
      <PageHead kicker="Admin" title="Tournaments" lede="Create, publish, close registration, record the result, and pay a registered player into the Auric wallet." />
      {!selected || detail.data ? (
        <Editor
          key={detail.data?.id || "new"}
          initial={detail.data}
          onSaved={async (id) => {
            setSelected(id);
            await queryClient.invalidateQueries({ queryKey: ["cups"] });
            await queryClient.invalidateQueries({ queryKey: ["cup", id] });
          }}
        />
      ) : (
        <p className="text-sm text-muted">Loading tournament…</p>
      )}
      <h2 className="mt-8 font-display text-2xl">All tournaments</h2>
      <div className="mt-3 space-y-2">
        <button type="button" onClick={() => setSelected("")} className="text-sm text-copper">New tournament</button>
        {cups.data?.map((row) => (
          <button key={row.id} type="button" onClick={() => setSelected(row.id)} className="block w-full rounded-2xl border border-line bg-card px-4 py-3 text-left">
            <span className="font-medium">{row.title}</span>
            <span className="mt-1 block text-xs text-muted">{row.status} · {row.joined}/{row.maxPlayers} · entry {inr(row.entryFee)}</span>
          </button>
        ))}
      </div>
      {selected && detail.data ? (
        <RoomDesk tournamentId={selected} detail={detail.data} />
      ) : null}
      {selected && detail.data ? (
        <ResultsDesk tournamentId={selected} />
      ) : null}
      {detail.data?.roster ? (
        <section className="mt-8">
          <h2 className="font-display text-2xl">Registrations</h2>
          <div className="mt-3 space-y-3">
            {detail.data.roster.map((player) => (
              <AwardRow key={player.userId} tournamentId={detail.data!.id} userId={player.userId} ign={player.ign} uid={player.uid} paid={player.paid} />
            ))}
            {detail.data.roster.length === 0 ? <p className="text-sm text-muted">No one registered.</p> : null}
          </div>
          {detail.data.awards.length ? (
            <div className="mt-4 space-y-2">
              {detail.data.awards.map((award) => (
                <p key={award.publicId} className="text-sm">{award.publicId} · {inr(award.amountCents)} · {award.note}</p>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function Editor({
  initial,
  onSaved,
}: {
  initial?: {
    id: string; title: string; description: string; format: string; mapName: string; entryFee: number; prizePool: number;
    prizeNotes: string; rules: string; startsAt: string | null; maxPlayers: number; status: string; resultNotes: string;
  } | null;
  onSaved: (id: string) => Promise<void>;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [format, setFormat] = useState(initial?.format ?? "Squad");
  const [mapName, setMapName] = useState(initial?.mapName ?? "");
  const [entryFee, setEntryFee] = useState(initial ? String(initial.entryFee / 100) : "0");
  const [prizePool, setPrizePool] = useState(initial ? String(initial.prizePool / 100) : "0");
  const [prizeNotes, setPrizeNotes] = useState(initial?.prizeNotes ?? "");
  const [rules, setRules] = useState(initial?.rules ?? "");
  const [resultNotes, setResultNotes] = useState(initial?.resultNotes ?? "");
  const [maxPlayers, setMaxPlayers] = useState(String(initial?.maxPlayers ?? 100));
  const [startsAt, setStartsAt] = useState(initial?.startsAt ? initial.startsAt.slice(0, 16) : "");
  const [status, setStatus] = useState(initial?.status ?? "draft");
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="space-y-4 rounded-3xl border border-line bg-card p-5"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        void adminSaveTournament({
          data: {
            id: initial?.id ?? "",
            title, description, format, mapName, entryFee: Number(entryFee), prizePool: Number(prizePool),
            prizeNotes, rules, resultNotes, maxPlayers: Number(maxPlayers), startsAt, status,
          },
        })
          .then(async (saved) => {
            toast.success(status === "cancelled" ? "Tournament cancelled and entries refunded" : "Tournament saved");
            await onSaved(saved.id);
          })
          .catch((error) => toast.error(errText(error)))
          .finally(() => setBusy(false));
      }}
    >
      <h2 className="font-display text-2xl">{initial ? "Edit tournament" : "New tournament"}</h2>
      {initial?.startsAt ? <p className="text-xs text-muted">Scheduled {formatWhenTime(initial.startsAt)}</p> : null}
      <Field label="Title"><TextInput value={title} onChange={(e) => setTitle(e.target.value)} required /></Field>
      <Field label="Description"><TextArea value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Format"><TextInput value={format} onChange={(e) => setFormat(e.target.value)} /></Field>
        <Field label="Map"><TextInput value={mapName} onChange={(e) => setMapName(e.target.value)} /></Field>
        <Field label="Entry fee (₹)"><TextInput inputMode="decimal" value={entryFee} onChange={(e) => setEntryFee(e.target.value)} /></Field>
        <Field label="Prize pool (₹)"><TextInput inputMode="decimal" value={prizePool} onChange={(e) => setPrizePool(e.target.value)} /></Field>
        <Field label="Max players"><TextInput inputMode="numeric" value={maxPlayers} onChange={(e) => setMaxPlayers(e.target.value)} /></Field>
        <Field label="Starts"><TextInput type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} /></Field>
      </div>
      <Field label="Prize notes"><TextArea value={prizeNotes} onChange={(e) => setPrizeNotes(e.target.value)} /></Field>
      <Field label="Match rules"><TextArea value={rules} onChange={(e) => setRules(e.target.value)} /></Field>
      <Field label="Result notes"><TextArea value={resultNotes} onChange={(e) => setResultNotes(e.target.value)} /></Field>
      <div className="flex flex-wrap gap-2">
        {STATUSES.map((item) => (
          <button key={item} type="button" onClick={() => setStatus(item)} className={`min-h-11 rounded-full px-3 text-sm capitalize ${status === item ? "bg-ink text-paper" : "border border-line"}`}>{item}</button>
        ))}
      </div>
      <Button type="submit" disabled={busy}>{busy ? "Saving…" : initial ? "Save changes" : "Create draft"}</Button>
    </form>
  );
}


function RoomDesk({ tournamentId, detail }: { tournamentId: string; detail: any }) {
  const qc = useQueryClient();
  const [roomId, setRoomId] = useState(detail?.pendingRoom?.roomId || detail?.room?.roomId || "");
  const [password, setPassword] = useState(detail?.pendingRoom?.password || detail?.room?.password || "");
  const [busy, setBusy] = useState(false);

  return (
    <section className="mt-6 rounded-3xl border border-line bg-card p-5">
      <h2 className="font-display text-2xl">Room ID & password</h2>
      <p className="mt-1 text-sm text-muted">
        Match time pe credentials publish karo — registered players ko tournament page pe highlighted Room ID / Password dikhega.
      </p>
      {detail?.room?.roomId ? (
        <p className="mt-2 rounded-2xl bg-pine/10 px-3 py-2 text-sm text-pine">
          Live: {detail.room.roomId} / {detail.room.password}
        </p>
      ) : null}
      {detail?.pendingRoom?.roomId ? (
        <p className="mt-2 rounded-2xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Player submitted: {detail.pendingRoom.roomId} / {detail.pendingRoom.password} — review karke Publish dabao.
        </p>
      ) : null}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Room ID"><TextInput value={roomId} onChange={(e) => setRoomId(e.target.value)} /></Field>
        <Field label="Password"><TextInput value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void adminPublishTournamentRoom({ data: { tournamentId, roomId, roomPassword: password } })
              .then(async () => {
                toast.success("Room is live for all registered players");
                await qc.invalidateQueries({ queryKey: ["cup", tournamentId] });
              })
              .catch((e) => toast.error(errText(e)))
              .finally(() => setBusy(false));
          }}
        >
          Publish room for all players
        </Button>
      </div>
      <div className="mt-6 border-t border-line pt-4">
        <p className="text-sm font-medium">Room nahi hai? Ek registered player ko create karne ko bolo</p>
        <p className="text-xs text-muted">Unhe notification jayegi. Wo Room ID/password submit karenge. Aap publish karoge — tab sabko dikhega.</p>
        <div className="mt-2 space-y-2">
          {(detail?.roster ?? []).map((player: any) => (
            <div key={player.userId} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line px-3 py-2 text-sm">
              <span>{player.ign} · UID {player.uid}</span>
              <Button
                type="button"
                variant="quiet"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void adminRequestTournamentRoom({ data: { tournamentId, userId: player.userId } })
                    .then(async (r) => {
                      toast.success(`Asked ${r.ign} to create the room`);
                      await qc.invalidateQueries({ queryKey: ["cup", tournamentId] });
                    })
                    .catch((e) => toast.error(errText(e)))
                    .finally(() => setBusy(false));
                }}
              >
                Notify to create room
              </Button>
            </div>
          ))}
          {!detail?.roster?.length ? <p className="text-sm text-muted">No registered players yet.</p> : null}
        </div>
      </div>
    </section>
  );
}


function ResultsDesk({ tournamentId }: { tournamentId: string }) {
  const queryClient = useQueryClient();
  const results = useQuery({
    queryKey: ["cup-results", tournamentId],
    queryFn: () => adminListResultSubmissions({ data: { tournamentId } }),
  });
  const [fromRank, setFromRank] = useState("1");
  const [toRank, setToRank] = useState("1");
  const [amount, setAmount] = useState("");
  const [slots, setSlots] = useState<{ fromRank: number; toRank: number; amountRupees: number }[]>([]);
  const [busy, setBusy] = useState(false);

  // hydrate slots from server when loaded
  const serverSlots = results.data?.slots ?? [];
  const displaySlots = slots.length ? slots : serverSlots.map((s) => ({
    fromRank: s.fromRank,
    toRank: s.toRank,
    amountRupees: s.amountCents / 100,
  }));

  return (
    <section className="mt-8 space-y-4 rounded-3xl border border-line bg-card p-5">
      <h2 className="font-display text-2xl">Prize slots & result proofs</h2>
      <p className="text-sm text-muted">
        Set how much each finishing range gets. When match is <strong>live</strong>, players wait 10 minutes then upload rank + screenshot.
        Confirm to auto-pay matching ranks and delete all screenshots.
      </p>

      <div className="flex flex-wrap items-end gap-2">
        <Field label="From rank"><TextInput value={fromRank} onChange={(e) => setFromRank(e.target.value)} className="max-w-24" /></Field>
        <Field label="To rank"><TextInput value={toRank} onChange={(e) => setToRank(e.target.value)} className="max-w-24" /></Field>
        <Field label="Amount ₹"><TextInput value={amount} onChange={(e) => setAmount(e.target.value)} className="max-w-28" /></Field>
        <Button
          type="button"
          variant="quiet"
          onClick={() => {
            const fr = Number(fromRank);
            const tr = Number(toRank);
            const am = Number(amount);
            if (!fr || !tr || tr < fr || !Number.isFinite(am) || am < 0) {
              toast.error("Invalid slot");
              return;
            }
            setSlots((prev) => {
              const base = prev.length ? prev : serverSlots.map((s) => ({ fromRank: s.fromRank, toRank: s.toRank, amountRupees: s.amountCents / 100 }));
              return [...base, { fromRank: fr, toRank: tr, amountRupees: am }];
            });
            setAmount("");
          }}
        >
          Add slot
        </Button>
        <Button
          type="button"
          disabled={busy}
          onClick={() => {
            const payload = displaySlots;
            if (!payload.length) {
              toast.error("Add at least one slot");
              return;
            }
            setBusy(true);
            void adminSavePrizeSlots({ data: { tournamentId, slots: payload } })
              .then(async () => {
                toast.success("Prize slots saved");
                setSlots([]);
                await queryClient.invalidateQueries({ queryKey: ["cup-results", tournamentId] });
              })
              .catch((e) => toast.error(errText(e)))
              .finally(() => setBusy(false));
          }}
        >
          Save prize slots
        </Button>
      </div>

      <div className="space-y-1 text-sm">
        {displaySlots.map((s, i) => (
          <p key={i}>
            Rank {s.fromRank === s.toRank ? `#${s.fromRank}` : `#${s.fromRank}–#${s.toRank}`} → ₹{s.amountRupees}
          </p>
        ))}
        {!displaySlots.length ? <p className="text-muted">No prize slots yet.</p> : null}
      </div>

      <h3 className="font-display text-xl">Submitted results (rank order — verify each)</h3>
      <p className="text-sm text-muted">Open every screenshot. Approve only if the rank is real. Reject fake claims → player gets a warning and is removed from prize list.</p>
      <div className="space-y-3">
        {(results.data?.submissions ?? []).map((s) => (
          <div key={s.userId} className="rounded-2xl border border-line p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">
                #{s.claimedRank} · {s.ign} · UID {s.uid}
              </p>
              <span className="rounded-full border border-line px-2.5 py-1 text-xs font-medium capitalize">
                {s.reviewStatus || "pending"}
              </span>
            </div>
            <p className="text-xs text-muted">{s.submittedAt ? formatWhenTime(s.submittedAt) : ""}</p>
            {s.reviewNote ? <p className="mt-1 text-xs text-muted">{s.reviewNote}</p> : null}
            {s.image ? (
              <img src={s.image} alt={`Rank ${s.claimedRank}`} className="mt-2 max-h-64 rounded-xl border border-line" />
            ) : (
              <p className="mt-1 text-xs text-muted">Screenshot removed / not available</p>
            )}
            {(s.reviewStatus || "pending") === "pending" ? (
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setBusy(true);
                    void adminReviewTournamentResult({
                      data: { tournamentId, userId: s.userId, decision: "approved" },
                    })
                      .then(async () => {
                        toast.success(`Approved #${s.claimedRank} · ${s.ign}`);
                        await queryClient.invalidateQueries({ queryKey: ["cup-results", tournamentId] });
                      })
                      .catch((e) => toast.error(errText(e)))
                      .finally(() => setBusy(false));
                  }}
                >
                  Approve
                </Button>
                <Button
                  type="button"
                  variant="quiet"
                  disabled={busy}
                  onClick={() => {
                    if (!confirm(`Reject ${s.ign} as fake/invalid? They get a warning and no prize.`)) return;
                    setBusy(true);
                    void adminReviewTournamentResult({
                      data: {
                        tournamentId,
                        userId: s.userId,
                        decision: "rejected",
                        note: `Fake or invalid proof for rank #${s.claimedRank}`,
                      },
                    })
                      .then(async () => {
                        toast.success(`Rejected ${s.ign} · warning issued`);
                        await queryClient.invalidateQueries({ queryKey: ["cup-results", tournamentId] });
                      })
                      .catch((e) => toast.error(errText(e)))
                      .finally(() => setBusy(false));
                  }}
                >
                  Reject + warning
                </Button>
              </div>
            ) : null}
          </div>
        ))}
        {!results.data?.submissions?.length ? <p className="text-sm text-muted">No proofs uploaded yet.</p> : null}
      </div>

      <Button
        type="button"
        disabled={busy}
        onClick={() => {
          if (!confirm("Only APPROVED players get paid. Then tournament completes and all screenshots are deleted. Continue?")) return;
          setBusy(true);
          void adminCompleteTournamentResults({ data: { tournamentId } })
            .then(async (r) => {
              toast.success(`Completed. Paid ${r.paid} player(s). Screenshots cleared.`);
              await queryClient.invalidateQueries({ queryKey: ["cup-results", tournamentId] });
              await queryClient.invalidateQueries({ queryKey: ["cups"] });
              await queryClient.invalidateQueries({ queryKey: ["cup", tournamentId] });
            })
            .catch((e) => toast.error(errText(e)))
            .finally(() => setBusy(false));
        }}
      >
        Confirm approved & complete tournament
      </Button>
    </section>
  );
}

function AwardRow({ tournamentId, userId, ign, uid, paid }: { tournamentId: string; userId: string; ign: string; uid: string; paid: number }) {
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("Winner");
  const [busy, setBusy] = useState(false);
  return (
    <div className="rounded-2xl border border-line bg-card p-4">
      <p className="font-medium">{ign} · UID {uid}</p>
      <p className="text-xs text-muted">Paid entry {inr(paid)}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <TextInput className="max-w-32" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="₹" />
        <TextInput className="max-w-48" value={note} onChange={(e) => setNote(e.target.value)} />
        <Button
          type="button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void adminAwardTournament({ data: { tournamentId, userId, amount: Number(amount), note } })
              .then((result) => toast.success(`Paid ${result.publicId}`))
              .catch((error) => toast.error(errText(error)))
              .finally(() => setBusy(false));
          }}
        >
          Pay winnings
        </Button>
      </div>
    </div>
  );
}
