import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Shell, useDesk } from "@/components/shell";
import { PageHead } from "@/components/ui";
import { getPlayState } from "@/lib/play/api";

export const Route = createFileRoute("/rules")({
  component: () => (
    <Shell>
      <RulesPage />
    </Shell>
  ),
});

function RulesPage() {
  const desk = useDesk();
  const play = useQuery({ queryKey: ["play", desk.userId], queryFn: () => getPlayState() });
  return (
    <div>
      <PageHead kicker="Rules" title="How Auric plays" lede="Work, tournaments, TDM, wallet, deposits, and suspensions. Updated text from the desk replaces what you see here." />
      {play.isLoading ? <p className="text-sm text-muted">Loading rules…</p> : null}
      <div className="space-y-4">
        {play.data?.rules.map((rule) => (
          <article key={rule.slug} className="rounded-3xl border border-line bg-card p-5">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="font-display text-2xl">{rule.title}</h2>
              <p className="text-xs text-muted">v{rule.version}</p>
            </div>
            <p className="mt-3 text-sm leading-relaxed whitespace-pre-wrap text-muted">{rule.body}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
