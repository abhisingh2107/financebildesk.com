import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Shell, useDesk } from "@/components/shell";
import { PageHead } from "@/components/ui";
import { formatWhenTime, inr } from "@/lib/earn/format";
import { getHistory } from "@/lib/play/api";

export const Route = createFileRoute("/history")({
  component: () => (
    <Shell>
      <HistoryPage />
    </Shell>
  ),
});

type Section = "tdm" | "tournaments" | "work";

function HistoryPage() {
  const desk = useDesk();
  const history = useQuery({ queryKey: ["history", desk.userId], queryFn: () => getHistory() });
  const data = history.data;
  const [section, setSection] = useState<Section>("tdm");

  const counts = useMemo(
    () => ({
      tdm: data?.matches.length ?? 0,
      tournaments: data?.cups.length ?? 0,
      work: data?.tasks.length ?? 0,
    }),
    [data],
  );

  return (
    <div>
      <PageHead
        kicker="History"
        title="Your activity"
        lede="Pick a section to see TDM matches, classic tournaments, or work history for this account only."
      />

      <div className="mt-5 flex flex-wrap gap-2">
        {(
          [
            { id: "tdm" as const, label: "TDM matches", count: counts.tdm },
            { id: "tournaments" as const, label: "Tournaments", count: counts.tournaments },
            { id: "work" as const, label: "Work", count: counts.work },
          ] as const
        ).map((tab) => {
          const on = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-medium transition ${
                on
                  ? "border-ink bg-ink text-paper"
                  : "border-line bg-card text-muted hover:border-ink/20 hover:text-ink"
              }`}
            >
              {tab.label}
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] ${
                  on ? "bg-paper/15 text-paper" : "bg-paper text-muted"
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {history.isLoading ? <p className="mt-6 text-sm text-muted">Loading…</p> : null}

      {section === "tdm" ? (
        <section className="mt-6">
          <h2 className="font-display text-2xl">TDM matches</h2>
          <p className="mt-1 text-sm text-muted">Live 1v1 rooms, results, and payouts.</p>
          <div className="mt-3 space-y-2">
            {!data?.matches.length ? <p className="text-sm text-muted">No matches yet.</p> : null}
            {data?.matches.map((row) => (
              <Link
                key={row.id + row.at}
                to="/tdm/$matchId"
                params={{ matchId: row.id }}
                className="block rounded-2xl border border-line bg-card px-4 py-3 transition hover:border-ink/20"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{row.code}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      {statusLabel(row.status)} · {formatWhenTime(row.at)}
                    </p>
                    {row.entryCents ? (
                      <p className="mt-0.5 text-xs text-muted">Entry {inr(row.entryCents)}</p>
                    ) : null}
                  </div>
                  <ResultBadge result={row.result} rewardCents={row.rewardCents} status={row.status} />
                </div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {section === "tournaments" ? (
        <section className="mt-6">
          <h2 className="font-display text-2xl">Classic / tournaments</h2>
          <p className="mt-1 text-sm text-muted">Cups and classic squad registrations.</p>
          <div className="mt-3 space-y-2">
            {!data?.cups.length ? <p className="text-sm text-muted">No tournament registrations yet.</p> : null}
            {data?.cups.map((row) => {
              const review = (row as any).reviewStatus as string | null;
              const rank = (row as any).claimedRank as number | null;
              const prize = (row as any).prizeCents as number | null;
              let badge = "Registered";
              if (prize) badge = `Won · ${inr(prize)}`;
              else if (review === "approved") badge = rank ? `Rank #${rank} verified` : "Verified";
              else if (review === "rejected") badge = "Rejected";
              else if (rank) badge = `Claimed #${rank}`;
              else if (row.status === "completed") badge = "Completed";
              else if (row.status === "live") badge = "Live";
              return (
              <Link
                key={row.id + row.at}
                to="/tournaments/$tournamentId"
                params={{ tournamentId: row.id }}
                className="block rounded-2xl border border-line bg-card px-4 py-3 transition hover:border-ink/20"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{row.title}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      {(row.format || "Classic").toString()} · {statusLabel(row.status)} · {formatWhenTime(row.at)}
                    </p>
                    {row.entryCents ? (
                      <p className="mt-0.5 text-xs text-muted">Entry {inr(row.entryCents)}</p>
                    ) : null}
                    {rank ? (
                      <p className="mt-0.5 text-xs text-muted">
                        Your rank #{rank}
                        {review === "approved" ? " · owner approved" : review === "rejected" ? " · rejected" : " · pending review"}
                      </p>
                    ) : null}
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                    prize ? "bg-pine/15 text-pine" : review === "rejected" ? "bg-red-100 text-red-700" : "bg-paper text-muted"
                  }`}>
                    {badge}
                  </span>
                </div>
              </Link>
            );})}
          </div>
        </section>
      ) : null}

      {section === "work" ? (
        <section className="mt-6">
          <h2 className="font-display text-2xl">Work tasks</h2>
          <p className="mt-1 text-sm text-muted">Completed task history for this account.</p>
          <div className="mt-3 space-y-2">
            {!data?.tasks.length ? <p className="text-sm text-muted">No completed tasks yet.</p> : null}
            {data?.tasks.map((row) => (
              <article key={row.at + row.title} className="rounded-2xl border border-line bg-card px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{row.title}</p>
                    <p className="text-xs text-muted">{formatWhenTime(row.at)}</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
                    Completed
                  </span>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function statusLabel(status: string) {
  const key = (status || "").toUpperCase();
  const map: Record<string, string> = {
    WAITING_FOR_PLAYER: "Waiting for players",
    WAITING_FOR_ROOM: "Waiting for room",
    WAITING_FOR_ROOM_JOINED: "Confirm room joined",
    IN_PROGRESS: "In progress",
    WAITING_FOR_SCREENSHOT: "Waiting for results",
    REVIEW_IN_PROGRESS: "Review in progress",
    UNDER_ADMIN_REVIEW: "Under admin review",
    COMPLETED: "Completed",
    DISPUTED: "Disputed",
    CANCELLED: "Cancelled – Refunded",
    live: "Live",
    draft: "Draft",
    open: "Open",
    closed: "Closed",
    finished: "Finished",
  };
  return map[key] || status.replaceAll("_", " ");
}

function ResultBadge({
  result,
  rewardCents,
  status,
}: {
  result: string | null;
  rewardCents: number;
  status: string;
}) {
  const key = (status || "").toUpperCase();

  if (result === "win") {
    return (
      <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
        Winner declared{rewardCents ? ` · ${inr(rewardCents)}` : ""}
      </span>
    );
  }
  if (result === "loss") {
    return (
      <span className="shrink-0 rounded-full bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700">
        Lost · Result declared
      </span>
    );
  }
  if (result === "refund" || key === "CANCELLED") {
    return (
      <span className="shrink-0 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900">
        Cancelled · Refunded
      </span>
    );
  }
  if (result === "disputed" || key === "DISPUTED") {
    return (
      <span className="shrink-0 rounded-full bg-orange-50 px-2.5 py-1 text-[11px] font-semibold text-orange-800">
        Disputed
      </span>
    );
  }
  if (key === "COMPLETED") {
    return (
      <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
        Completed
      </span>
    );
  }
  if (key === "UNDER_ADMIN_REVIEW" || key === "REVIEW_IN_PROGRESS") {
    return (
      <span className="shrink-0 rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-800">
        Under review
      </span>
    );
  }
  return (
    <span className="shrink-0 rounded-full bg-paper px-2.5 py-1 text-[11px] font-medium text-muted">
      In progress
    </span>
  );
}
