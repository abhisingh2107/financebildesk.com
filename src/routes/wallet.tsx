import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { RefreshCw } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Shell, useDesk } from "@/components/shell";
import { Button, Field, PageHead, TextInput } from "@/components/ui";
import { listActivity, requestWithdrawal } from "@/lib/earn/api";
import { errText, fileToImage, formatWhenTime, inr, withdrawalLabel } from "@/lib/earn/format";
import { getWalletView, submitDeposit } from "@/lib/play/api";

export const Route = createFileRoute("/wallet")({
  component: () => (
    <Shell>
      <WalletPage />
    </Shell>
  ),
});

type WalletTab = "deposit" | "withdraw";

function WalletPage() {
  const desk = useDesk();
  const queryClient = useQueryClient();
  const activity = useQuery({ queryKey: ["activity", desk.userId], queryFn: () => listActivity() });
  const view = useQuery({ queryKey: ["wallet-view", desk.userId], queryFn: () => getWalletView() });
  const [tab, setTab] = useState<WalletTab>("deposit");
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
  const [upiCursor, setUpiCursor] = useState(0);
  const [qrCursor, setQrCursor] = useState(0);

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["me"] });
    await queryClient.invalidateQueries({ queryKey: ["activity"] });
    await queryClient.invalidateQueries({ queryKey: ["wallet-view"] });
  }

  async function onWithdraw(event: FormEvent) {
    event.preventDefault();
    // Show deposit rule only on submit — not when opening Withdraw tab
    if (!canWithdraw) {
      toast.error(
        "Deposit at least ₹100 once (approved) before you can withdraw. Bonus balance alone cannot be withdrawn first.",
      );
      return;
    }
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
      await submitDeposit({ data: { amount: Number(depositAmount), utr, image: shot, paidUpi: upi } });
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
  const canWithdraw = Boolean(money?.canWithdraw);
  const upis = (
    money?.depositUpis?.length
      ? money.depositUpis
      : desk.settings.depositUpis?.length
        ? desk.settings.depositUpis
        : [money?.depositUpi || desk.settings.depositUpi]
  ).filter((item) => item.trim().length > 0);
  const qrs = (
    money?.depositQrs?.length
      ? money.depositQrs
      : desk.settings.depositQrs?.length
        ? desk.settings.depositQrs
        : [money?.depositQr || desk.settings.depositQr]
  ).filter((item) => item.trim().length > 0);
  const upi = upis.length > 0 ? upis[upiCursor % upis.length] : "";
  const qr = qrs.length > 0 ? qrs[qrCursor % qrs.length] : "";
  const wagerLocked = (desk.wallet?.wagerRemainingCents ?? 0) > 0;

  function cyclePay(kind: "upi" | "qr") {
    const list = kind === "upi" ? upis : qrs;
    const label = kind === "upi" ? "UPI" : "QR";
    if (list.length < 2) {
      toast.message(`Only one ${label} is set. Owner can add up to 5 in Settings.`);
      return;
    }
    if (kind === "upi") setUpiCursor((current) => current + 1);
    else setQrCursor((current) => current + 1);
  }

  return (
    <div>
      <PageHead
        kicker="Wallet"
        title="One Auric balance"
        lede="Work, tournaments, deposits, and bonuses share this wallet. Open Deposit or Withdraw below."
      />

      <div className="rounded-3xl border border-line bg-ink p-6 text-paper">
        <p className="text-xs tracking-[0.16em] text-paper/60 uppercase">Available balance</p>
        <p className="mt-2 font-display text-4xl tabular-nums">{inr(desk.wallet.availableCents)}</p>
        <p className="mt-2 text-sm text-paper/70">Deposit, withdraw, and full history live in the tabs below.</p>
      </div>

      {/* Main wallet actions: Deposit | Withdraw */}
      <div className="mt-6 flex flex-wrap gap-2">
        {(
          [
            { id: "deposit" as const, label: "Deposit" },
            { id: "withdraw" as const, label: "Withdraw" },
          ] as const
        ).map((item) => {
          const on = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex min-h-11 items-center rounded-full border px-5 text-sm font-medium transition ${
                on
                  ? "border-ink bg-ink text-paper"
                  : "border-line bg-card text-muted hover:border-ink/20 hover:text-ink"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === "deposit" ? (
        <div className="mt-5 space-y-6">
          <form className="space-y-4 rounded-3xl border border-line bg-card p-5" onSubmit={onDeposit}>
            <h2 className="font-display text-2xl">Deposit</h2>
            <p className="text-sm text-muted">
              Pay to <span className="font-medium text-ink">{money?.depositPayee || desk.settings.depositPayee}</span>, then submit amount, UTR, and payment screenshot.
            </p>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-line bg-paper p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold tracking-wide text-muted uppercase">UPI</p>
                  <button
                    type="button"
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-line bg-card px-3 text-xs font-medium"
                    onClick={() => cyclePay("upi")}
                    aria-label="Show next UPI"
                  >
                    <RefreshCw className="size-3.5" />
                    Refresh
                  </button>
                </div>
                <p className="mt-2 font-display text-xl break-all">{upi || "UPI not set"}</p>
                {upis.length > 1 ? (
                  <p className="mt-1 text-xs text-muted">
                    {(upiCursor % upis.length) + 1} of {upis.length}
                  </p>
                ) : null}
                <button
                  type="button"
                  className="mt-3 inline-flex min-h-10 items-center rounded-full border border-line bg-card px-3 text-xs font-medium"
                  onClick={() => {
                    if (!upi) return;
                    void navigator.clipboard.writeText(upi).then(() => toast.success("UPI ID copied"));
                  }}
                >
                  Copy UPI ID
                </button>
              </div>
              <div className="rounded-2xl border border-line bg-paper p-4 text-center">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold tracking-wide text-muted uppercase">QR code</p>
                  <button
                    type="button"
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-line bg-card px-3 text-xs font-medium"
                    onClick={() => cyclePay("qr")}
                    aria-label="Show next QR"
                  >
                    <RefreshCw className="size-3.5" />
                    Refresh
                  </button>
                </div>
                {qr ? (
                  <img
                    src={qr}
                    alt="Deposit QR"
                    className="mx-auto mt-3 max-h-48 w-full max-w-[12rem] rounded-xl bg-white object-contain p-2"
                  />
                ) : (
                  <p className="mt-3 text-sm text-muted">QR not set yet. Owner can upload up to 5 in Admin → Settings.</p>
                )}
                {qrs.length > 1 ? (
                  <p className="mt-2 text-xs text-muted">
                    {(qrCursor % qrs.length) + 1} of {qrs.length}
                  </p>
                ) : null}
              </div>
            </div>

            <Field label="Amount (₹)">
              <TextInput inputMode="decimal" value={depositAmount} onChange={(e) => setDepositAmount(e.target.value)} required />
            </Field>
            <Field label="UTR">
              <TextInput value={utr} onChange={(e) => setUtr(e.target.value)} required placeholder="123456789012" />
            </Field>
            <Field label="Payment screenshot">
              <label className="inline-flex min-h-12 cursor-pointer items-center justify-center rounded-full bg-ink px-5 text-sm font-semibold text-paper">
                {shot ? "Change payment screenshot" : "Choose payment screenshot"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    void fileToImage(file)
                      .then(setShot)
                      .catch((error) => toast.error(errText(error)));
                  }}
                />
              </label>
              {shot ? <img src={shot} alt="" className="mt-2 max-h-40 w-full rounded-xl object-contain bg-paper" /> : null}
            </Field>
            <Button type="submit" disabled={busy || desk.status !== "active"}>
              {busy ? "Sending…" : "Submit deposit"}
            </Button>
          </form>

          <section>
            <h2 className="font-display text-2xl">Deposit history</h2>
            <p className="mt-1 text-sm text-muted">Last 10 deposits only. Older rows are hidden automatically.</p>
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
          </section>
        </div>
      ) : null}

      {tab === "withdraw" ? (
        <>
          {wagerLocked ? (
            <div className="mb-4 rounded-3xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <p className="font-semibold">Bonus wager remaining</p>
              <p className="mt-1">
                You still need to play through <strong>{inr(desk.wallet?.wagerRemainingCents ?? 0)}</strong>. Only a finished TDM (win or loss) counts. Cancelled or refunded matches do not.
              </p>
            </div>
          ) : null}
        <div className="mt-5 space-y-6">
          <form className="space-y-4 rounded-3xl border border-line bg-card p-5" onSubmit={onWithdraw}>
            <h2 className="font-display text-2xl">Withdraw</h2>
            <p className="text-sm text-muted">
              Minimum {inr(desk.settings.minWithdrawCents)} · maximum {inr(desk.settings.maxWithdrawCents)}. A request reserves the amount immediately.
            </p>
            <Field label="Amount (₹)">
              <TextInput inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required placeholder="100" />
            </Field>
            <div className="flex flex-wrap gap-2">
              {desk.settings.paymentMethods.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setMethod(item)}
                  className={`min-h-11 rounded-full px-4 text-sm ${method === item ? "bg-ink text-paper" : "border border-line"}`}
                >
                  {item === "upi" ? "UPI" : "Bank account"}
                </button>
              ))}
            </div>
            {method === "upi" ? (
              <Field label="UPI ID">
                <TextInput value={upiId} onChange={(e) => setUpiId(e.target.value)} placeholder="name@bank" required />
              </Field>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Account holder">
                  <TextInput value={accountHolder} onChange={(e) => setAccountHolder(e.target.value)} required />
                </Field>
                <Field label="Bank name">
                  <TextInput value={bankName} onChange={(e) => setBankName(e.target.value)} />
                </Field>
                <Field label="Account number">
                  <TextInput value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} required />
                </Field>
                <Field label="IFSC">
                  <TextInput value={ifsc} onChange={(e) => setIfsc(e.target.value.toUpperCase())} placeholder="HDFC0001234" required />
                </Field>
              </div>
            )}
            <Button type="submit" disabled={busy || desk.status !== "active" || desk.settings.maintenanceMode || wagerLocked}>
              {busy ? "Reserving…" : "Submit withdrawal"}
            </Button>
          </form>

          <section>
            <h2 className="font-display text-2xl">Withdraw history</h2>
            <p className="mt-1 text-sm text-muted">Last 10 withdrawals only. Older rows are hidden automatically.</p>
            <div className="mt-3 space-y-3">
              {activity.data?.withdrawals.length === 0 ? <p className="text-sm text-muted">No withdrawals yet.</p> : null}
              {activity.data?.withdrawals.map((row) => (
                <article key={row.id} className="rounded-3xl border border-line bg-card p-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="font-display text-2xl tabular-nums">{inr(row.amountCents)}</p>
                    <p className="text-sm">{withdrawalLabel(row.status)}</p>
                  </div>
                  <p className="mt-1 text-sm text-muted">
                    {row.method === "upi" ? row.upiId : `${row.bankName ?? "Bank"} · ${row.accountNumber ?? ""} · ${row.ifsc ?? ""}`}
                  </p>
                  <p className="mt-1 text-xs text-muted">{formatWhenTime(row.createdAt)}</p>
                  {row.utr ? <p className="mt-2 text-sm">UTR {row.utr}</p> : null}
                  {row.note ? <p className="mt-1 text-sm text-muted">{row.note}</p> : null}
                </article>
              ))}
            </div>
          </section>
        </div>
        </>
      ) : null}

    </div>
  );
}

function Balance({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`rounded-3xl border border-line p-4 ${strong ? "bg-ink text-paper" : "bg-card"}`}>
      <p className={`text-xs ${strong ? "text-paper/70" : "text-muted"}`}>{label}</p>
      <p className={`mt-1 font-display text-2xl tabular-nums ${strong ? "text-paper" : ""}`}>{value}</p>
    </div>
  );
}
