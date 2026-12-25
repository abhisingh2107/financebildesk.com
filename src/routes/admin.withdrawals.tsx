import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, PageHead, TextInput } from "@/components/ui";
import { adminActWithdrawal, adminListWithdrawals } from "@/lib/earn/api";
import { errText, formatWhenTime, inr, withdrawalLabel } from "@/lib/earn/format";

export const Route = createFileRoute("/admin/withdrawals")({
  component: WithdrawalsAdmin,
});

function WithdrawalsAdmin() {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const rows = useQuery({
    queryKey: ["admin", "withdrawals", search],
    queryFn: () => adminListWithdrawals({ data: search }),
    refetchInterval: 10000,
  });

  async function act(id: string, action: "approve" | "processing" | "paid" | "reject", note: string, utr: string) {
    try {
      await adminActWithdrawal({ data: { id, action, note, utr } });
      toast.success("Withdrawal updated");
      await queryClient.invalidateQueries({ queryKey: ["admin", "withdrawals"] });
      await queryClient.invalidateQueries({ queryKey: ["admin", "overview"] });
    } catch (error) {
      toast.error(errText(error));
    }
  }

  return (
    <div>
      <PageHead kicker="Admin" title="Withdrawals" lede="Search by user ID, name, or email. Rejecting refunds the reserved amount. Marking paid records the UTR and does not deduct twice." />
      <form
        className="mb-4 flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setSearch(query);
        }}
      >
        <TextInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="User ID, name, or email" className="max-w-sm" />
        <Button type="submit" variant="quiet">
          Search
        </Button>
      </form>
      <div className="space-y-3">
        {rows.data?.map((row) => (
          <WithdrawalCard key={row.id} row={row} onAct={act} />
        ))}
        {rows.data?.length === 0 ? <p className="text-sm text-muted">No withdrawals match.</p> : null}
      </div>
    </div>
  );
}

function WithdrawalCard({
  row,
  onAct,
}: {
  row: Awaited<ReturnType<typeof adminListWithdrawals>>[number];
  onAct: (id: string, action: "approve" | "processing" | "paid" | "reject", note: string, utr: string) => Promise<void>;
}) {
  const [note, setNote] = useState(row.note ?? "");
  const [utr, setUtr] = useState(row.utr ?? "");
  const open = row.status === "pending" || row.status === "approved" || row.status === "processing";
  return (
    <article className="rounded-3xl border border-line bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-display text-2xl">{row.userName}</p>
          <p className="text-sm text-muted">{row.email}</p>
          <p className="text-xs break-all text-muted">{row.userId}</p>
        </div>
        <div className="text-right">
          <p className="font-display text-2xl tabular-nums">{inr(row.amountCents)}</p>
          <p className="text-sm">{withdrawalLabel(row.status)}</p>
        </div>
      </div>
      <p className="mt-3 text-sm">
        {row.method === "upi"
          ? `UPI ${row.upiId}`
          : `${row.accountHolder} · ${row.bankName ?? "Bank"} · ${row.accountNumber} · ${row.ifsc}`}
      </p>
      <p className="mt-1 text-xs text-muted">{formatWhenTime(row.createdAt)}</p>
      {open ? (
        <div className="mt-4 space-y-3">
          <Field label="Note">
            <TextInput value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <Field label="UTR / payment reference" hint="Required when you mark it paid.">
            <TextInput value={utr} onChange={(e) => setUtr(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            {row.status === "pending" ? (
              <Button type="button" onClick={() => void onAct(row.id, "approve", note, utr)}>
                Approve
              </Button>
            ) : null}
            <Button type="button" variant="quiet" onClick={() => void onAct(row.id, "processing", note, utr)}>
              Processing
            </Button>
            <Button type="button" variant="pine" onClick={() => void onAct(row.id, "paid", note, utr)}>
              Mark paid
            </Button>
            <Button type="button" variant="ghost" onClick={() => void onAct(row.id, "reject", note, utr)}>
              Reject and refund
            </Button>
          </div>
        </div>
      ) : row.utr ? (
        <p className="mt-2 text-sm">UTR {row.utr}</p>
      ) : null}
    </article>
  );
}
