import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Shell, useDesk } from "@/components/shell";
import { Button, Field, PageHead, TextInput } from "@/components/ui";
import { listActivity, requestWithdrawal } from "@/lib/earn/api";
import { errText, fileToImage, formatWhenTime, inr, ledgerLabel, withdrawalLabel } from "@/lib/earn/format";
import { getWalletView, submitDeposit } from "@/lib/play/api";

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
  const view = useQuery({ queryKey: ["wallet-view", desk.userId], queryFn: () => getWalletView() });
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"upi" | "bank">(desk.settings.paymentMethods[0] ?? "upi");
  const [upiId, setUpiId] = useState("");
  const [accountHolder, setAccountHolder] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [depositAmount, setDepositAmount] = useState("");
  const [utr, setUtr] = useState("");
  const [shot, setShot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["me"] });
    await queryClient.invalidateQueries({ queryKey: ["activity"] });
    await queryClient.invalidateQueries({ queryKey: ["wallet-view"] });
  }

  async function onWithdraw(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await requestWithdrawal({ data: { amount: Number(amount), method, upiId, accountHolder, bankName, accountNumber, ifsc } });
      toast.success("Withdrawal reserved from your available balance");
      setAmount("");
      await refresh();
    } catch (error) {
      toast.error(errText(error));
    } finally {
      setBusy(false);
    }
  }

  async function onDeposit(event: FormEvent) {
    event.preventDefault();
    if (!shot) {
      toast.error("Upload the payment screenshot.");
      return;
    }
    setBusy(true);
    try {
      await submitDeposit({ data: { amount: Number(depositAmount), utr, image: shot } });
      toast.success("Deposit sent for verification");
      setDepositAmount("");
      setUtr("");
      setShot(null);
      await refresh();
    } catch (error) {
      toast.error(errText(error));
    } finally {
      setBusy(false);
    }
  }

  const money = view.data;
  return (
    <div>
      <PageHead kicker="Wallet" title="One Auric balance" lede="Work, tournaments, deposits, and bonuses share this wallet. Withdrawals use the available balance." />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Balance label="Available" value={inr(desk.wallet.availableCents)} strong />
        <Balance label="Work earnings" value={inr(desk.wallet.earnedCents)} />
        <Balance label="Tournament earnings" value={inr(money?.tournamentCents ?? 0)} />
        <Balance label="Pending earnings" value={inr(desk.wallet.pendingCents)} />
        <Balance label="Deposits" value={inr(money?.depositCents ?? 0)} />
        <Balance label="Bonuses" value={inr(money?.bonusCents ?? 0)} />
        <Balance label="Total withdrawals" value={inr(desk.wallet.withdrawnCents)} />
      </div>

      <form className="mt-6 space-y-4 rounded-3xl border border-line bg-card p-5" onSubmit={onDeposit}>
        <h2 className="font-display text-2xl">Deposit</h2>
        <p className="text-sm text-muted">Pay {money?.depositPayee || desk.settings.depositPayee} on UPI {money?.depositUpi || desk.settings.depositUpi}, then send the amount, screenshot, and UTR.</p>
        <Field label="Amount (₹)"><TextInput inputMode="decimal" value={depositAmount} onChange={(e) => setDepositAmount(e.target.value)} required /></Field>
        <Field label="UTR"><TextInput value={utr} onChange={(e) => setUtr(e.target.value)} required placeholder="123456789012" /></Field>
        <Field label="Payment screenshot">
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            void fileToImage(file).then(setShot).catch((error) => toast.error(errText(error)));
          }} />
        </Field>
        <Button type="submit" disabled={busy || desk.status !== "active"}>{busy ? "Sending…" : "Submit deposit"}</Button>
      </form>

      <form className="mt-6 space-y-4 rounded-3xl border border-line bg-card p-5" onSubmit={onWithdraw}>
        <h2 className="font-display text-2xl">Withdraw</h2>
        <p className="text-sm text-muted">Minimum {inr(desk.settings.minWithdrawCents)} · maximum {inr(desk.settings.maxWithdrawCents)}. A request reserves the amount immediately.</p>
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

      <h2 className="mt-10 font-display text-2xl">Deposits</h2>
      <div className="mt-3 space-y-3">
        {money?.deposits.length === 0 ? <p className="text-sm text-muted">No deposits yet.</p> : null}
        {money?.deposits.map((row) => (
          <article key={row.id} className="rounded-3xl border border-line bg-card p-4">
            <div className="flex items-baseline justify-between gap-3">
              <p className="font-display text-2xl tabular-nums">{inr(row.amountCents)}</p>
              <p className="text-sm capitalize">{row.status}</p>
            </div>
            <p className="mt-1 text-sm text-muted">UTR {row.utr}</p>
            {row.publicId ? <p className="text-xs text-muted">{row.publicId}</p> : null}
            {row.rejectionReason ? <p className="mt-1 text-sm">{row.rejectionReason}</p> : null}
            <p className="mt-1 text-xs text-muted">{formatWhenTime(row.createdAt)}</p>
          </article>
        ))}
      </div>

      <h2 className="mt-10 font-display text-2xl">Bonuses</h2>
      <div className="mt-3 space-y-3">
        {money?.bonuses.length === 0 ? <p className="text-sm text-muted">No bonuses yet.</p> : null}
        {money?.bonuses.map((row) => (
          <article key={row.publicId} className="rounded-3xl border border-line bg-card p-4">
            <div className="flex items-baseline justify-between gap-3">
              <p className="font-display text-2xl tabular-nums">{inr(row.amountCents)}</p>
              <p className="text-xs text-muted">{row.publicId}</p>
            </div>
            <p className="mt-1 text-sm">{row.reason}</p>
            <p className="mt-1 text-xs text-muted">{formatWhenTime(row.createdAt)}</p>
          </article>
        ))}
      </div>

      <h2 className="mt-10 font-display text-2xl">Withdrawals</h2>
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
        {money?.ledger.length === 0 ? <p className="text-sm text-muted">No ledger entries yet.</p> : null}
        {money?.ledger.map((row) => (
          <article key={row.id + row.createdAt} className="flex items-start justify-between gap-3 rounded-3xl border border-line bg-card p-4">
            <div>
              <p className="text-sm font-medium">{ledgerLabel(row.kind)}{row.source ? ` · ${row.source}` : ""}</p>
              <p className="text-xs text-copper">{row.id}</p>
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
