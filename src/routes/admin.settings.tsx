import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { useDesk } from "@/components/shell";
import { Button, Field, PageHead, TextInput } from "@/components/ui";
import { adminSaveSettings } from "@/lib/earn/api";
import { CATEGORIES, errText } from "@/lib/earn/format";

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
  const [depositUpi, setDepositUpi] = useState(settings.depositUpi);
  const [depositPayee, setDepositPayee] = useState(settings.depositPayee);
  const [supportTelegram, setSupportTelegram] = useState(settings.supportTelegram);
  const [busy, setBusy] = useState(false);

  function toggleCat(id: (typeof CATEGORIES)[number]["id"]) {
    setCategories((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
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
            depositUpi,
            depositPayee,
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
      <PageHead kicker="Admin" title="Settings" lede="Limits, which kinds of work are open, and whether new people can join." />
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
      <Field label="Deposit UPI ID">
        <TextInput value={depositUpi} onChange={(e) => setDepositUpi(e.target.value)} required />
      </Field>
      <Field label="Deposit payee name">
        <TextInput value={depositPayee} onChange={(e) => setDepositPayee(e.target.value)} required />
      </Field>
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
