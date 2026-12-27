import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { useDesk } from "@/components/shell";
import { Button, Field, PageHead, TextInput } from "@/components/ui";
import { adminSaveSettings } from "@/lib/earn/api";
import { CATEGORIES, errText, fileToImage } from "@/lib/earn/format";

const SLOTS = [0, 1, 2, 3, 4] as const;

function padSlots(values: string[] | undefined, fallback = ""): string[] {
  const next = (values ?? []).slice(0, 5);
  if (next.every((item) => !item.trim()) && fallback.trim()) next[0] = fallback;
  while (next.length < 5) next.push("");
  return next;
}

export const Route = createFileRoute("/admin/settings")({
  component: SettingsAdmin,
});

function SettingsAdmin() {
  const desk = useDesk();
  const queryClient = useQueryClient();
  const settings = desk.settings;
  const [siteName, setSiteName] = useState(settings.siteName);
  const [minRupees, setMinRupees] = useState(String(settings.minWithdrawCents / 100));
  const [maxRupees, setMaxRupees] = useState(String(settings.maxWithdrawCents / 100));
  const [registrationOpen, setRegistrationOpen] = useState(settings.registrationOpen);
  const [maintenanceMode, setMaintenanceMode] = useState(settings.maintenanceMode);
  const [categories, setCategories] = useState(settings.categories);
  const [paymentMethods, setPaymentMethods] = useState(settings.paymentMethods);
  const [depositUpis, setDepositUpis] = useState(() => padSlots(settings.depositUpis, settings.depositUpi));
  const [depositPayee, setDepositPayee] = useState(settings.depositPayee);
  const [depositQrs, setDepositQrs] = useState(() => padSlots(settings.depositQrs, settings.depositQr || ""));
  const [supportTelegram, setSupportTelegram] = useState(settings.supportTelegram);
  const [busy, setBusy] = useState(false);

  function toggleCat(id: (typeof CATEGORIES)[number]["id"]) {
    setCategories((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  function setUpi(index: number, value: string) {
    setDepositUpis((current) => current.map((item, i) => (i === index ? value : item)));
  }

  function setQr(index: number, value: string) {
    setDepositQrs((current) => current.map((item, i) => (i === index ? value : item)));
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        const filledUpis = depositUpis.map((item) => item.trim()).filter(Boolean);
        if (filledUpis.length === 0) {
          toast.error("Add at least one deposit UPI.");
          return;
        }
        setBusy(true);
        void adminSaveSettings({
          data: {
            siteName,
            minRupees: Number(minRupees),
            maxRupees: Number(maxRupees),
            registrationOpen,
            maintenanceMode,
            categories,
            paymentMethods,
            depositUpi: filledUpis[0],
            depositUpis,
            depositPayee,
            depositQr: depositQrs.find((item) => item.trim()) ?? "",
            depositQrs,
            supportTelegram,
          },
        })
          .then(async () => {
            toast.success("Settings saved");
            await queryClient.invalidateQueries({ queryKey: ["me"] });
          })
          .catch((error) => toast.error(errText(error)))
          .finally(() => setBusy(false));
      }}
    >
      <PageHead kicker="Admin" title="Settings" lede="Limits, which kinds of work are open, and the deposit UPI and QR slots users can refresh through." />
      <Field label="Website name">
        <TextInput value={siteName} onChange={(e) => setSiteName(e.target.value)} required />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Minimum withdrawal (₹)">
          <TextInput inputMode="decimal" value={minRupees} onChange={(e) => setMinRupees(e.target.value)} required />
        </Field>
        <Field label="Maximum withdrawal (₹)">
          <TextInput inputMode="decimal" value={maxRupees} onChange={(e) => setMaxRupees(e.target.value)} required />
        </Field>
      </div>
      <fieldset>
        <legend className="text-sm font-medium">Task categories</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {CATEGORIES.map((cat) => {
            const on = categories.includes(cat.id);
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => toggleCat(cat.id)}
                className={`min-h-11 rounded-full px-3 text-sm ${on ? "bg-ink text-paper" : "border border-line bg-card"}`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      </fieldset>
      <fieldset>
        <legend className="text-sm font-medium">Payment methods</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {(
            [
              ["upi", "UPI"],
              ["bank", "Bank account"],
            ] as const
          ).map(([id, label]) => {
            const on = paymentMethods.includes(id);
            return (
              <button
                key={id}
                type="button"
                onClick={() =>
                  setPaymentMethods((current) =>
                    current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
                  )
                }
                className={`min-h-11 rounded-full px-3 text-sm ${on ? "bg-ink text-paper" : "border border-line bg-card"}`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </fieldset>
      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">Deposit UPI IDs</legend>
        <p className="text-xs text-muted">Owner can set up to 5. On Wallet → Deposit, Refresh shows the next UPI. Empty slots are skipped.</p>
        {SLOTS.map((index) => (
          <Field key={index} label={index === 0 ? "UPI 1" : `UPI ${index + 1} (optional)`}>
            <TextInput value={depositUpis[index] ?? ""} onChange={(e) => setUpi(index, e.target.value)} placeholder="name@bank" />
          </Field>
        ))}
      </fieldset>
      <Field label="Deposit payee name">
        <TextInput value={depositPayee} onChange={(e) => setDepositPayee(e.target.value)} required />
      </Field>
      <fieldset className="space-y-4">
        <legend className="text-sm font-medium">Deposit QR images</legend>
        <p className="text-xs text-muted">Up to 5. Refresh on the deposit screen switches to the next QR. Users still see the UPI if a QR slot is empty.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {SLOTS.map((index) => {
            const image = depositQrs[index] ?? "";
            return (
              <div key={index} className="rounded-2xl border border-line bg-paper p-4">
                <p className="text-sm font-medium">QR {index + 1}</p>
                <label className="mt-3 inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full bg-ink px-4 text-sm font-semibold text-paper">
                  {image ? "Change image" : "Upload image"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      void fileToImage(file)
                        .then((data) => setQr(index, data))
                        .catch((error) => toast.error(errText(error)));
                    }}
                  />
                </label>
                {image ? (
                  <div className="mt-3 space-y-2">
                    <img src={image} alt={`Deposit QR ${index + 1}`} className="max-h-36 rounded-xl border border-line bg-white object-contain p-2" />
                    <Button type="button" variant="quiet" onClick={() => setQr(index, "")}>
                      Remove
                    </Button>
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-muted">Empty</p>
                )}
              </div>
            );
          })}
        </div>
      </fieldset>
      <Field label="Support Telegram">
        <TextInput value={supportTelegram} onChange={(e) => setSupportTelegram(e.target.value)} required />
      </Field>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={registrationOpen} onChange={(e) => setRegistrationOpen(e.target.checked)} />
        New registration is open
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={maintenanceMode} onChange={(e) => setMaintenanceMode(e.target.checked)} />
        Maintenance mode
      </label>
      <Button type="submit" disabled={busy}>
        {busy ? "Saving…" : "Save settings"}
      </Button>
    </form>
  );
}