import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, PageHead, TextInput } from "@/components/ui";
import { errText, formatWhenTime, inr } from "@/lib/earn/format";
import { adminActDeposit, adminDepositShot, adminListDeposits } from "@/lib/play/api";

export const Route = createFileRoute("/admin/deposits")({ component: DepositsAdmin });

function DepositsAdmin() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<"pending" | "approved" | "rejected" | "all">("pending");
  const [reason, setReason] = useState("");
  const [shot, setShot] = useState<string | null>(null);
  const rows = useQuery({ queryKey: ["admin", "deposits", status], queryFn: () => adminListDeposits({ data: status }) });

  async function act(id: string, action: "approve" | "reject") {
    try {
      const result = await adminActDeposit({ data: { id, action, reason } });
      toast.success(action === "approve" ? `Credited ${result.publicId ?? ""}` : "Deposit rejected");
      setShot(null);
      await queryClient.invalidateQueries({ queryKey: ["admin", "deposits"] });
    } catch (error) {
      toast.error(errText(error));
    }
  }

  return (
    <div>
      <PageHead kicker="Admin" title="Deposit verification" lede="Approve only after the UTR matches. The screenshot is deleted after the wallet credit commits. Rejection keeps the screenshot." />
      <div className="mb-4 flex flex-wrap gap-2">
        {(["pending", "approved", "rejected", "all"] as const).map((item) => (
          <button key={item} type="button" onClick={() => setStatus(item)} className={`min-h-11 rounded-full px-3 text-sm capitalize ${status === item ? "bg-ink text-paper" : "border border-line bg-card"}`}>{item}</button>
        ))}
      </div>
      <div className="space-y-3">
        {rows.data?.map((row) => (
          <article key={row.id} className="rounded-3xl border border-line bg-card p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-display text-2xl">{row.name}</p>
              <p className="font-display text-2xl tabular-nums">{inr(row.amountCents)}</p>
            </div>
            <p className="text-sm text-muted">{row.email}</p>
            <p className="text-sm">UTR {row.utr}</p>
            {row.paidUpi ? <p className="text-sm">Paid to {row.paidUpi}</p> : null}
            <p className="text-xs text-muted capitalize">{row.status} · {formatWhenTime(row.createdAt)}{row.publicId ? ` · ${row.publicId}` : ""}</p>
            {row.rejectionReason ? <p className="mt-1 text-sm">{row.rejectionReason}</p> : null}
            {row.hasShot ? (
              <Button type="button" variant="quiet" className="mt-3" onClick={() => void adminDepositShot({ data: row.id }).then((data) => setShot(data.image)).catch((error) => toast.error(errText(error)))}>View screenshot</Button>
            ) : <p className="mt-2 text-xs text-muted">Screenshot removed after approval.</p>}
            {row.status === "pending" ? (
              <div className="mt-3 space-y-3">
                <Field label="Rejection reason"><TextInput value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={() => void act(row.id, "approve")}>Approve</Button>
                  <Button type="button" variant="quiet" onClick={() => void act(row.id, "reject")}>Reject</Button>
                </div>
              </div>
            ) : null}
          </article>
        ))}
        {rows.data?.length === 0 ? <p className="text-sm text-muted">Nothing in this filter.</p> : null}
      </div>
      {shot ? (
        <div className="fixed inset-0 z-40 grid place-items-center bg-ink/70 p-4" onClick={() => setShot(null)}>
          <img src={shot} alt="Payment screenshot" className="max-h-[80vh] max-w-full rounded-2xl" />
        </div>
      ) : null}
    </div>
  );
}
