import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, PageHead, TextArea, TextInput } from "@/components/ui";
import { errText } from "@/lib/earn/format";
import { adminSaveRule, getPlayState } from "@/lib/play/api";

export const Route = createFileRoute("/admin/rules")({ component: RulesAdmin });

function RulesAdmin() {
  const queryClient = useQueryClient();
  const play = useQuery({ queryKey: ["play", "admin-rules"], queryFn: () => getPlayState() });
  return (
    <div>
      <PageHead kicker="Admin" title="Rules" lede="Bump the version when players must accept the text again. TDM entry checks the current TDM version." />
      <div className="space-y-4">
        {play.data?.rules.map((rule) => <RuleCard key={rule.slug} slug={rule.slug} title={rule.title} body={rule.body} version={rule.version} onSaved={() => queryClient.invalidateQueries({ queryKey: ["play"] })} />)}
      </div>
    </div>
  );
}

function RuleCard({ slug, title, body, version, onSaved }: { slug: string; title: string; body: string; version: number; onSaved: () => void }) {
  const [nextTitle, setTitle] = useState(title);
  const [nextBody, setBody] = useState(body);
  const [bump, setBump] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-3 rounded-3xl border border-line bg-card p-5"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        void adminSaveRule({ data: { slug, title: nextTitle, body: nextBody, bump } })
          .then(() => {
            toast.success(bump ? "Rule updated. Players must accept again." : "Rule updated");
            setBump(false);
            onSaved();
          })
          .catch((error) => toast.error(errText(error)))
          .finally(() => setBusy(false));
      }}
    >
      <p className="text-xs text-muted">{slug} · v{version}</p>
      <Field label="Title"><TextInput value={nextTitle} onChange={(e) => setTitle(e.target.value)} required /></Field>
      <Field label="Text"><TextArea value={nextBody} onChange={(e) => setBody(e.target.value)} required /></Field>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={bump} onChange={(e) => setBump(e.target.checked)} />
        Require a fresh acceptance
      </label>
      <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save rule"}</Button>
    </form>
  );
}
