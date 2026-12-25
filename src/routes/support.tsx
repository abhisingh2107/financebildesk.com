import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Shell, useDesk } from "@/components/shell";
import { Button, Field, PageHead, TextArea, TextInput } from "@/components/ui";
import { errText, fileToImage, formatWhenTime } from "@/lib/earn/format";
import { myCheatReports, sendSupport, submitCheatReport } from "@/lib/play/api";

export const Route = createFileRoute("/support")({
  component: () => (
    <Shell>
      <SupportPage />
    </Shell>
  ),
});

function SupportPage() {
  const desk = useDesk();
  const queryClient = useQueryClient();
  const reports = useQuery({ queryKey: ["cheat-reports", desk.userId], queryFn: () => myCheatReports() });
  const [message, setMessage] = useState("");
  const [report, setReport] = useState("");
  const [matchCode, setMatchCode] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await sendSupport({ data: { message } });
      setMessage("");
      toast.success("Sent to the desk");
      await queryClient.invalidateQueries({ queryKey: ["notes"] });
    } catch (error) {
      toast.error(errText(error));
    } finally {
      setBusy(false);
    }
  }

  async function onReport(event: FormEvent) {
    event.preventDefault();
    if (!image) {
      toast.error("Attach a screenshot or video still.");
      return;
    }
    setBusy(true);
    try {
      await submitCheatReport({ data: { message: report, matchCode, image } });
      setReport("");
      setMatchCode("");
      setImage(null);
      toast.success("Report sent with evidence");
      await queryClient.invalidateQueries({ queryKey: ["cheat-reports"] });
    } catch (error) {
      toast.error(errText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHead
        kicker="Support"
        title="Talk to the desk"
        lede={`Account help also goes to Telegram ${desk.settings.supportTelegram}. Cheating reports stay in Auric with the evidence you upload.`}
      />
      <form className="space-y-4 rounded-3xl border border-line bg-card p-5" onSubmit={onSubmit}>
        <Field label="Message">
          <TextArea value={message} onChange={(e) => setMessage(e.target.value)} required minLength={4} maxLength={800} placeholder="What do you need?" />
        </Field>
        <Button type="submit" disabled={busy}>{busy ? "Sending…" : "Send"}</Button>
      </form>

      <form className="mt-6 space-y-4 rounded-3xl border border-line bg-card p-5" onSubmit={onReport}>
        <h2 className="font-display text-2xl">Report cheating</h2>
        <p className="text-sm text-muted">A suspension only happens after staff verifies this evidence and records a reason.</p>
        <Field label="Match code" hint="Optional. If you were in that TDM match, the other player is attached automatically.">
          <TextInput value={matchCode} onChange={(e) => setMatchCode(e.target.value)} />
        </Field>
        <Field label="What happened">
          <TextArea value={report} onChange={(e) => setReport(e.target.value)} required minLength={8} maxLength={800} />
        </Field>
        <Field label="Evidence screenshot">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              void fileToImage(file).then(setImage).catch((error) => toast.error(errText(error)));
            }}
          />
        </Field>
        {image ? <img src={image} alt="Evidence preview" className="max-h-48 rounded-2xl border border-line" /> : null}
        <Button type="submit" disabled={busy || desk.status !== "active"}>{busy ? "Sending…" : "Submit report"}</Button>
      </form>

      <h2 className="mt-8 font-display text-2xl">Your reports</h2>
      <div className="mt-3 space-y-3">
        {reports.data?.length === 0 ? <p className="text-sm text-muted">No reports yet.</p> : null}
        {reports.data?.map((row) => (
          <article key={row.id} className="rounded-3xl border border-line bg-card p-4">
            <p className="text-sm font-medium capitalize">{row.status}</p>
            <p className="mt-1 text-sm">{row.message}</p>
            {row.reviewNote ? <p className="mt-1 text-sm text-muted">{row.reviewNote}</p> : null}
            <p className="mt-1 text-xs text-muted">{formatWhenTime(row.createdAt)}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
