import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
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

function HistoryPage() {
  const desk = useDesk();
  const history = useQuery({ queryKey: ["history", desk.userId], queryFn: () => getHistory() });
  const data = history.data;

  return (
    <div>
      <PageHead
        kicker="History"
        title="Your activity"
        lede="Classic tournaments, TDM matches, results, and rewards for this account only."
      />
      {history.isLoading ? <p className="text-sm text-muted">Loading…</p> : null}

      <section className="mt-6">
        <h2 className="font-display text-2xl">TDM matches</h2>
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
                    {row.status.replaceAll("_", " ")} · {formatWhenTime(row.at)}
                  </p>
                  {row.entryCents ? (
                    <p className="mt-0.5 text-xs text-muted">Entry {inr(row.entryCents)}</p>
                  ) : null}
                </div>
                <ResultBadge result={row.result} rewardCents={row.rewardCents} />
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section className="mt-8">
        <h2 className="font-display text-2xl">Classic / tournaments</h2>
        <div className="mt-3 space-y-2">
          {!data?.cups.length ? <p className="text-sm text-muted">No tournament registrations yet.</p> : null}
          {data?.cups.map((row) => (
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
                    {(row.format || "Classic").toString()} · {row.status} · {formatWhenTime(row.at)}
                  </p>
                  {row.entryCents ? (
                    <p className="mt-0.5 text-xs text-muted">Entry {inr(row.entryCents)}</p>
                  ) : null}
                </div>
                <span className="shrink-0 rounded-full bg-paper px-2.5 py-1 text-[11px] font-medium text-muted">
                  Registered
                </span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section className="mt-8">
        <h2 className="font-display text-2xl">Work tasks</h2>
        <div className="mt-3 space-y-2">
          {!data?.tasks.length ? <p className="text-sm text-muted">No completed tasks yet.</p> : null}
          {data?.tasks.map((row) => (
            <article key={row.at + row.title} className="rounded-2xl border border-line bg-card px-4 py-3">
              <p className="font-medium">{row.title}</p>
              <p className="text-xs text-muted">{formatWhenTime(row.at)}</p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

function ResultBadge({ result, rewardCents }: { result: string | null; rewardCents: number }) {
  if (result === "win") {
    return (
      <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
        Won{rewardCents ? ` · ${inr(rewardCents)}` : ""}
      </span>
    );
  }
  if (result === "loss") {
    return (
      <span className="shrink-0 rounded-full bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700">
        Lost
      </span>
    );
  }
  return (
    <span className="shrink-0 rounded-full bg-paper px-2.5 py-1 text-[11px] font-medium text-muted">
      In progress
    </span>
  );
}
