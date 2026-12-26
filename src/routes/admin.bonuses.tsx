import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, PageHead, TextArea, TextInput } from "@/components/ui";
import { adminSearchUsers } from "@/lib/earn/api";
import { errText, inr } from "@/lib/earn/format";
import { adminGrantBonus } from "@/lib/play/api";

export const Route = createFileRoute("/admin/bonuses")({ component: BonusAdmin });

function BonusAdmin() {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [userId, setUserId] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [token, setToken] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const users = useQuery({ queryKey: ["admin", "bonus-users", search], queryFn: () => adminSearchUsers({ data: search }), enabled: search.length > 0 });
  const picked = users.data?.find((user) => user.userId === userId);

  async function grant() {
    setBusy(true);
    try {
      const result = await adminGrantBonus({ data: { userId, amount: Number(amount), reason, token } });
      toast.success(`Bonus credited ${result.publicId}`);
      setAmount("");
      setReason("");
      setToken(crypto.randomUUID());
    } catch (error) {
      toast.error(errText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHead kicker="Admin" title="Bonus" lede="Credits the same Auric wallet. Each grant has its own transaction ID and cannot be sent twice with the same confirmation." />
      <form className="mb-4 flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); setSearch(query); }}>
        <TextInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, email, or user ID" className="max-w-sm" />
        <Button type="submit" variant="quiet">Search</Button>
      </form>
      <div className="space-y-2">
        {users.data?.map((user) => (
          <button key={user.userId} type="button" onClick={() => setUserId(user.userId)} className={`block w-full rounded-2xl border px-4 py-3 text-left text-sm ${userId === user.userId ? "border-ink bg-ink text-paper" : "border-line bg-card"}`}>
            {user.name} · {user.email} · {inr(user.availableCents)}
          </button>
        ))}
      </div>
      <div className="mt-6 space-y-4 rounded-3xl border border-line bg-card p-5">
        <h2 className="font-display text-2xl">Review</h2>
        <p className="text-sm text-muted">{picked ? `${picked.name} · ${picked.email}` : "Select a registered user."}</p>
        <Field label="Amount (₹)"><TextInput inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Reason"><TextArea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <Button type="button" disabled={busy || !userId} onClick={() => void grant()}>{busy ? "Crediting…" : "Approve / give bonus"}</Button>
      </div>
    </div>
  );
}
