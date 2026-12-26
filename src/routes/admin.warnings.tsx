import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, TextInput } from "@/components/ui";
import { errText } from "@/lib/earn/format";
import { issueWarning, removeWarning } from "@/lib/play/gaps-endpoints";

export const Route = createFileRoute("/admin/warnings")({
  component: AdminWarningsPage,
});

function AdminWarningsPage() {
  const [targetUserId, setTargetUserId] = useState("");
  const [matchId, setMatchId] = useState("");
  const [reason, setReason] = useState("");
  const [warningId, setWarningId] = useState("");
  const [busy, setBusy] = useState(false);

  async function submitWarning() {
    if (!targetUserId.trim() || reason.trim().length < 3) {
      toast.error("User ID and reason (min 3 chars) are required.");
      return;
    }
    setBusy(true);
    try {
      const res = await issueWarning({
        data: {
          targetUserId: targetUserId.trim(),
          matchId: matchId.trim() || null,
          reason: reason.trim(),
        },
      });
      toast.success(
        res.tdmBlocked
          ? `Warning issued. Total active warnings: ${res.activeWarnings} (TDM blocked).`
          : `Warning issued. Total active warnings: ${res.activeWarnings}.`,
      );
      setTargetUserId("");
      setMatchId("");
      setReason("");
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove() {
    if (!warningId.trim()) {
      toast.error("Enter a Warning ID to remove.");
      return;
    }
    setBusy(true);
    try {
      await removeWarning({ data: { warningId: warningId.trim() } });
      toast.success("Warning removed.");
      setWarningId("");
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs tracking-[0.16em] text-copper uppercase">Moderation</p>
        <h1 className="font-display text-3xl">Player Warnings</h1>
        <p className="mt-1 text-sm text-muted">
          Manually issue or remove warnings. Three active warnings automatically block TDM joining.
          Players may contact Telegram @Auric_Admin for review.
        </p>
      </div>

      <section className="space-y-4 rounded-3xl border border-line bg-card p-5">
        <h2 className="font-display text-xl">Issue Warning</h2>
        <Field label="Player User ID">
          <TextInput
            value={targetUserId}
            onChange={(e) => setTargetUserId(e.target.value)}
            placeholder="Paste user_id"
          />
        </Field>
        <Field label="Match ID (optional)">
          <TextInput
            value={matchId}
            onChange={(e) => setMatchId(e.target.value)}
            placeholder="e.g. TDM match id"
          />
        </Field>
        <Field label="Reason">
          <TextInput
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="False win claim / false cheating report"
          />
        </Field>
        <Button type="button" disabled={busy} onClick={() => void submitWarning()}>
          {busy ? "Submitting…" : "Issue Warning"}
        </Button>
      </section>

      <section className="space-y-4 rounded-3xl border border-line bg-card p-5">
        <h2 className="font-display text-xl">Remove Warning</h2>
        <Field label="Warning ID">
          <TextInput
            value={warningId}
            onChange={(e) => setWarningId(e.target.value)}
            placeholder="warn-..."
          />
        </Field>
        <Button type="button" variant="quiet" disabled={busy} onClick={() => void handleRemove()}>
          {busy ? "Removing…" : "Remove Warning"}
        </Button>
      </section>
    </div>
  );
}
