import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { BgmiGate } from "@/components/bgmi-gate";
import { Shell, useDesk } from "@/components/shell";
import { Badge, PageHead } from "@/components/ui";
import { formatWhenTime, inr } from "@/lib/earn/format";
import { listTournaments } from "@/lib/play/api";

export const Route = createFileRoute("/tournaments/")({
  component: () => (
    <Shell>
      <BgmiGate>
        <Cups />
      </BgmiGate>
    </Shell>
  ),
});

function Cups() {
  const desk = useDesk();
  const cups = useQuery({ queryKey: ["cups", desk.userId], queryFn: () => listTournaments() });
  const rows = cups.data ?? [];
  const live = rows.filter((row) => row.status === "open" || row.status === "live" || row.status === "closed");
  const done = rows.filter((row) => row.status === "completed" || row.status === "cancelled");
  return (
    <div>
      <PageHead kicker="Tournament" title="BGMI" lede="Cups use your saved UID. Live 1v1 is a separate room-card match with the same wallet." />
      <Link to="/tdm" className="mb-6 block rounded-3xl bg-ink px-5 py-5 text-paper">
        <p className="text-xs tracking-[0.16em] text-paper/60 uppercase">Live</p>
        <p className="mt-1 font-display text-3xl">TDM 1v1</p>
        <p className="mt-1 text-sm text-paper/75">Room card or staff room. Winner takes 90% or 85%.</p>
      </Link>
      {cups.isLoading ? <p className="text-sm text-muted">Loading tournaments…</p> : null}
      <h2 className="font-display text-2xl">Upcoming and live</h2>
      <List rows={live} empty="No open tournaments yet." />
      <h2 className="mt-8 font-display text-2xl">History</h2>
      <List rows={done} empty="No finished tournaments yet." />
    </div>
  );
}

function List({ rows, empty }: { rows: { id: string; title: string; status: string; entryFee: number; prizePool: number; startsAt: string | null; joined: number; maxPlayers: number; mine: boolean; mapName: string }[]; empty: string }) {
  if (!rows.length) return <p className="mt-3 text-sm text-muted">{empty}</p>;
  return (
    <div className="mt-3 space-y-3">
      {rows.map((row) => (
        <Link key={row.id} to="/tournaments/$tournamentId" params={{ tournamentId: row.id }} className="block rounded-3xl border border-line bg-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-2xl">{row.title}</h3>
              <p className="mt-1 text-sm text-muted">{row.mapName || "BGMI"} · {row.joined}/{row.maxPlayers} registered</p>
            </div>
            <Badge tone={row.mine ? "pine" : "ink"}>{row.status}</Badge>
          </div>
          <p className="mt-3 text-sm">Entry {inr(row.entryFee)} · Prize {inr(row.prizePool)}{row.startsAt ? ` · ${formatWhenTime(row.startsAt)}` : ""}</p>
        </Link>
      ))}
    </div>
  );
}
