import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Button, PageHead, TextInput } from "@/components/ui";
import { adminLedger } from "@/lib/earn/api";
import { formatWhenTime, inr, ledgerLabel } from "@/lib/earn/format";

export const Route = createFileRoute("/admin/transactions")({
  component: TransactionsAdmin,
});

function TransactionsAdmin() {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const rows = useQuery({
    queryKey: ["admin", "ledger", search],
    queryFn: () => adminLedger({ data: search }),
  });
  return (
    <div>
      <PageHead kicker="Admin" title="Transactions" lede="Every credit, reservation, refund, and payout. Search by user ID, name, or email." />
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
      <div className="space-y-2">
        {rows.data?.map((row) => (
          <article key={row.id} className="rounded-3xl border border-line bg-card p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-medium">{row.name}</p>
                <p className="text-xs text-copper">{row.id}</p>
                <p className="text-xs text-muted">{row.email}{row.source ? ` · ${row.source}` : ""}</p>
                <p className="text-xs break-all text-muted">{row.userId}</p>
                <p className="mt-2 text-sm">{row.note}</p>
                <p className="mt-1 text-xs text-muted">{formatWhenTime(row.createdAt)}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-muted">{ledgerLabel(row.kind)}</p>
                <p className="font-display text-2xl tabular-nums">{inr(row.amountCents)}</p>
              </div>
            </div>
          </article>
        ))}
        {rows.data?.length === 0 ? <p className="text-sm text-muted">No ledger rows.</p> : null}
      </div>
    </div>
  );
}
