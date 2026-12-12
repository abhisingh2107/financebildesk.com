import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Shell, useDesk } from "@/components/shell";
import { Button, Field, PageHead, TextInput } from "@/components/ui";
import { listActivity, requestWithdrawal } from "@/lib/earn/api";
import { errText, formatWhenTime, inr, ledgerLabel, withdrawalLabel } from "@/lib/earn/format";

export const Route = createFileRoute("/wallet")({
  component: () => (
    <Shell>
      <WalletPage />
    </Shell>
  ),
});

function WalletPage() {
  const desk = useDesk();
  const queryClient = useQueryClient();
  const activity = useQuery({ queryKey: ["activity", desk.userId], queryFn: () => listActivity() });
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"upi" | "bank">(desk.settings.paymentMethods[0] ?? "upi");
  const [upiId, setUpiId] = useState("");
  const [accountHolder, setAccountHolder] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await requestWithdrawal({ data: { amount: Number(amount), method, upiId, accountHolder, bankName, accountNumber, ifsc } });
      toast.success("Withdrawal reserved from your available balance");
      setAmount("");
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      await queryClient.invalidateQueries({ queryKey: ["activity"] });
    } catch (error) {
      toast.error(errText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHead kicker="Wallet" title="Available to withdraw" lede={`Minimum ${inr(desk.settings.minWithdrawCents)} · maximum ${inr(desk.settings.maxWithdrawCents)}. A request reserves the amount immediately. If the desk rejects it, the money returns.`} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Balance label="Available" value={inr(desk.wallet.availableCents)} strong />
        <Balance label="Pending" value={inr(desk.wallet.pendingCents)} />
        <Balance label="Total earnings" value={inr(desk.wallet.earnedCents)} />
        <Balance label="Total withdrawn" value={inr(desk.wallet.withdrawnCents)} />
      </div>
      <form className="mt-6 space-y-4 rounded-3xl border border-line bg-card p-5" onSubmit={onSubmit}>
        <h2 className="font-display text-2xl">Request a withdrawal</h2>
        <Field label="Amount (₹)"><TextInput inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required placeholder="100" /></Field>
        <div className="flex flex-wrap gap-2">
          {desk.settings.paymentMethods.map((item) => (
            <button key={item} type="button" onClick={() => setMethod(item)} className={`min-h-11 rounded-full px-4 text-sm ${method === item ? "bg-ink text-paper" : "border border-line"}`}>
              {item === "upi" ? "UPI" : "Bank account"}
            </button>
          ))}
        </div>
        {method === "upi" ? (
          <Field label="UPI ID"><TextInput value={upiId} onChange={(e) => setUpiId(e.target.value)} placeholder="name@bank" required /></Field>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Account holder"><TextInput value={accountHolder} onChange={(e) => setAccountHolder(e.target.value)} required /></Field>
            <Field label="Bank name"><TextInput value={bankName} onChange={(e) => setBankName(e.target.value)} /></Field>
            <Field label="Account number"><TextInput value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} required /></Field>
            <Field label="IFSC"><TextInput value={ifsc} onChange={(e) => setIfsc(e.target.value.toUpperCase())} placeholder="HDFC0001234" required /></Field>
          </div>
        )}
        <Button type="submit" disabled={busy || desk.status !== "active" || desk.settings.maintenanceMode}>{busy ? "Reserving…" : "Submit withdrawal"}</Button>
      </form>
      <h2 className="mt-10 font-display text-2xl">Withdrawal history</h2>
      <div className="mt-3 space-y-3">
        {activity.data?.withdrawals.length === 0 ? <p className="text-sm text-muted">No withdrawals yet.</p> : null}
        {activity.data?.withdrawals.map((row) => (
          <article key={row.id} className="rounded-3xl border border-line bg-card p-4">
            <div className="flex items-baseline justify-between gap-3">
              <p className="font-display text-2xl tabular-nums">{inr(row.amountCents)}</p>
              <p className="text-sm">{withdrawalLabel(row.status)}</p>
            </div>
            <p className="mt-1 text-sm text-muted">{row.method === "upi" ? row.upiId : `${row.bankName ?? "Bank"} · ${row.accountNumber ?? ""} · ${row.ifsc ?? ""}`}</p>
            <p className="mt-1 text-xs text-muted">{formatWhenTime(row.createdAt)}</p>
            {row.utr ? <p className="mt-2 text-sm">UTR {row.utr}</p> : null}
            {row.note ? <p className="mt-1 text-sm text-muted">{row.note}</p> : null}
          </article>
        ))}
      </div>
      <h2 className="mt-10 font-display text-2xl">Transaction history</h2>
      <div className="mt-3 space-y-3">
        {activity.data?.ledger.length === 0 ? <p className="text-sm text-muted">No ledger entries yet.</p> : null}
        {activity.data?.ledger.map((row) => (
          <article key={row.id} className="flex items-start justify-between gap-3 rounded-3xl border border-line bg-card p-4">
            <div>
              <p className="text-sm font-medium">{ledgerLabel(row.kind)}</p>
              <p className="text-sm text-muted">{row.note}</p>
              <p className="mt-1 text-xs text-muted">{formatWhenTime(row.createdAt)}</p>
            </div>
            <p className="font-display text-xl tabular-nums">{inr(row.amountCents)}</p>
          </article>
        ))}
      </div>
    </div>
  );
}

function Balance({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`rounded-3xl px-4 py-4 ${strong ? "bg-pine text-paper" : "border border-line bg-card"}`}>
      <p className={`text-sm ${strong ? "text-paper/80" : "text-muted"}`}>{label}</p>
      <p className="mt-1 font-display text-2xl tabular-nums">{value}</p>
    </div>
  );
}
