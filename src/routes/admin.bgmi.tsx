import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Button, PageHead, TextInput } from "@/components/ui";
import { adminListBgmi } from "@/lib/play/api";

export const Route = createFileRoute("/admin/bgmi")({ component: BgmiAdmin });

function BgmiAdmin() {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const rows = useQuery({ queryKey: ["admin", "bgmi", search], queryFn: () => adminListBgmi({ data: search }) });
  return (
    <div>
      <PageHead kicker="Admin" title="BGMI profiles" lede="Saved UID and in-game name. Players are not asked again when they register or join TDM." />
      <form className="mb-4 flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); setSearch(query); }}>
        <TextInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="UID, IGN, name, or email" className="max-w-sm" />
        <Button type="submit" variant="quiet">Search</Button>
      </form>
      <div className="space-y-2">
        {rows.data?.map((row) => (
          <article key={row.userId} className="rounded-3xl border border-line bg-card p-4">
            <p className="font-display text-2xl">{row.ign}</p>
            <p className="text-sm">UID {row.uid}</p>
            <p className="text-sm text-muted">{row.name} · {row.email}</p>
            <p className="text-xs text-muted">{row.status}</p>
          </article>
        ))}
        {rows.data?.length === 0 ? <p className="text-sm text-muted">No BGMI profiles yet.</p> : null}
      </div>
    </div>
  );
}
