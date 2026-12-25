import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { useDesk } from "@/components/shell";
import { Button, PageHead } from "@/components/ui";
import { formatWhenTime, inr } from "@/lib/earn/format";
import { adminListTdm, resolveTdmTimeouts } from "@/lib/play/api";

export const Route = createFileRoute("/admin/tdm")({ component: TdmAdmin });

function TdmAdmin() {
  const desk = useDesk();
  const queryClient = useQueryClient();
  const rows = useQuery({ queryKey: ["admin", "tdm"], queryFn: () => adminListTdm(), refetchInterval: 8000 });
  return (
    <div>
      <PageHead kicker="Admin" title="TDM matches" lede="Room requests, screenshots, and winner payouts. Timeouts are settled on the server, including a five-minute cron." />
      <Button type="button" variant="quiet" className="mb-4" onClick={() => void resolveTdmTimeouts().then((result) => { toast.success(`${result.settled} timeout${result.settled === 1 ? "" : "s"} settled`); return queryClient.invalidateQueries({ queryKey: ["admin", "tdm"] }); })}>Settle screenshot timeouts</Button>
      <div className="space-y-3">
        {rows.data?.map((row) => (
          <Link key={row.id} to="/tdm/$matchId" params={{ matchId: row.id }} className="block rounded-3xl border border-line bg-card p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-display text-2xl">{row.code}</p>
              <p className="text-sm">{row.status.replaceAll("_", " ")}</p>
            </div>
            <p className="mt-1 text-sm text-muted">Entry {inr(row.entryFee)} · pool {inr(row.prizePool)}{row.feePercent ? ` · ${row.feePercent}%` : ""}{row.roomSource ? ` · ${row.roomSource} room` : ""}</p>
            <p className="text-xs text-muted">
              {row.notified ? "Staff called · " : ""}
              {row.assignedAdminId ? (row.assignedAdminId === desk.userId ? "Assigned to you · " : "Assigned · ") : ""}
              {formatWhenTime(row.updatedAt)}
            </p>
          </Link>
        ))}
        {rows.data?.length === 0 ? <p className="text-sm text-muted">No matches yet.</p> : null}
      </div>
    </div>
  );
}