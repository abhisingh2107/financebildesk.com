import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, PageHead, TextArea, TextInput } from "@/components/ui";
import { errText, formatWhenTime } from "@/lib/earn/format";
import { adminCheatEvidence, adminListCheatReports, adminReviewCheat } from "@/lib/play/api";

export const Route = createFileRoute("/admin/reports")({ component: ReportsAdmin });

function ReportsAdmin() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<"pending" | "verified" | "dismissed" | "all">("pending");
  const [shot, setShot] = useState<string | null>(null);
  const rows = useQuery({ queryKey: ["admin", "reports", status], queryFn: () => adminListCheatReports({ data: status }) });

  return (
    <div>
      <PageHead kicker="Admin" title="Cheating reports" lede="Verify evidence before anyone is suspended. Dismissing does not touch the wallet or the account." />
      <div className="mb-4 flex flex-wrap gap-2">
        {(["pending", "verified", "dismissed", "all"] as const).map((item) => (
          <button key={item} type="button" onClick={() => setStatus(item)} className={`min-h-11 rounded-full px-3 text-sm capitalize ${status === item ? "bg-ink text-paper" : "border border-line bg-card"}`}>{item}</button>
        ))}
      </div>
      <div className="space-y-3">
        {rows.data?.map((row) => (
          <ReportCard
            key={row.id}
            row={row}
            onShot={(id) => void adminCheatEvidence({ data: id }).then((data) => setShot(data.image)).catch((error) => toast.error(errText(error)))}
            onDone={async () => {
              await queryClient.invalidateQueries({ queryKey: ["admin", "reports"] });
            }}
          />
        ))}
        {rows.data?.length === 0 ? <p className="text-sm text-muted">Nothing in this filter.</p> : null}
      </div>
      {shot ? (
        <div className="fixed inset-0 z-40 grid place-items-center bg-ink/70 p-4" onClick={() => setShot(null)}>
          <img src={shot} alt="Cheating evidence" className="max-h-[80vh] max-w-full rounded-2xl" />
        </div>
      ) : null}
    </div>
  );
}

function ReportCard({
  row,
  onShot,
  onDone,
}: {
  row: Awaited<ReturnType<typeof adminListCheatReports>>[number];
  onShot: (id: string) => void;
  onDone: () => Promise<void>;
}) {
  const [note, setNote] = useState(row.reviewNote ?? "");
  const [accused, setAccused] = useState(row.accusedUserId ?? "");
  const [busy, setBusy] = useState(false);

  async function act(decision: "verify" | "dismiss") {
    setBusy(true);
    try {
      await adminReviewCheat({ data: { id: row.id, decision, note, accusedUserId: accused } });
      toast.success(decision === "verify" ? "Evidence verified" : "Report dismissed");
      await onDone();
    } catch (error) {
      toast.error(errText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="rounded-3xl border border-line bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-display text-2xl">{row.reporterName}</p>
        <p className="text-sm capitalize">{row.status}</p>
      </div>
      <p className="mt-2 text-sm">{row.message}</p>
      <p className="mt-1 text-xs text-muted">
        {row.accusedName ? `About ${row.accusedName}` : "Accused not set"}
        {row.code ? ` · match ${row.code}` : ""}
        {" · "}
        {formatWhenTime(row.createdAt)}
      </p>
      {row.reviewNote ? <p className="mt-1 text-sm text-muted">{row.reviewNote}</p> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="quiet" onClick={() => onShot(row.id)}>View evidence</Button>
        {row.matchId ? <Link to="/tdm/$matchId" params={{ matchId: row.matchId }} className="inline-flex min-h-11 items-center text-sm text-copper">Open match</Link> : null}
      </div>
      {row.status === "pending" ? (
        <div className="mt-3 space-y-3">
          <Field label="Accused user ID" hint="Filled when the reporter was in that match. Otherwise paste the account ID.">
            <TextInput value={accused} onChange={(event) => setAccused(event.target.value)} />
          </Field>
          <Field label="Review note">
            <TextArea value={note} onChange={(event) => setNote(event.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy} onClick={() => void act("verify")}>Verify evidence</Button>
            <Button type="button" variant="quiet" disabled={busy} onClick={() => void act("dismiss")}>Dismiss</Button>
          </div>
        </div>
      ) : null}
    </article>
  );
}
