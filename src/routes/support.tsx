import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Shell, useDesk } from "@/components/shell";
import { Button, Field, PageHead, TextArea, TextInput } from "@/components/ui";
import { errText, fileToImage, formatWhenTime } from "@/lib/earn/format";
import { myCheatReports, mySupport, sendSupport, submitCheatReport } from "@/lib/play/api";

export const Route = createFileRoute("/support")({
  component: () => (
    <Shell>
      <SupportPage />
    </Shell>
  ),
});

function statusLabel(status: string | null) {
  if (status === "replied") return "Replied";
  if (status === "closed") return "Closed";
  if (status === "pending") return "Pending";
  return null;
}

function SupportPage() {
  const desk = useDesk();
  const queryClient = useQueryClient();
  const reports = useQuery({ queryKey: ["cheat-reports", desk.userId], queryFn: () => myCheatReports() });
  const thread = useQuery({ queryKey: ["support-thread", desk.userId], queryFn: () => mySupport() });
  const [message, setMessage] = useState("");
  const [report, setReport] = useState("");
  const [matchCode, setMatchCode] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await sendSupport({ data: { message, clientToken: crypto.randomUUID() } });
      setMessage("");
      toast.success("Message sent");
      await queryClient.invalidateQueries({ queryKey: ["support-thread"] });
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

  const status = statusLabel(thread.data?.status ?? null);

  return (
    <div>
      <PageHead
        kicker="Support"
        title="How can we help you?"
        lede={`Send a message and we’ll reply here. Account help also goes to Telegram ${desk.settings.supportTelegram}. Cheating reports stay in Auric with the evidence you upload.`}
      />
      <section className="space-y-4 rounded-3xl border border-line bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-2xl">How can we help you?</h2>
          {status ? <span className="rounded-full bg-paper px-3 py-1 text-xs font-semibold uppercase tracking-wide text-muted">{status}</span> : null}
        </div>
        <div className="space-y-3">
          {thread.isLoading ? <p className="text-sm text-muted">Loading messages…</p> : null}
          {!thread.isLoading && (thread.data?.messages.length ?? 0) === 0 ? (
            <p className="text-sm text-muted">No messages yet. Tell us what you need.</p>
          ) : null}
          {thread.data?.messages.map((row) => (
            <article key={row.id} className={`rounded-2xl px-4 py-3 ${row.role === "admin" ? "bg-[#0b1f3a] text-white" : "bg-paper"}`}>
              <p className="text-xs font-semibold uppercase tracking-wide opacity-70">{row.role === "admin" ? "Auric support" : "You"}</p>
              <p className="mt-1 text-sm leading-relaxed">{row.body}</p>
              <p className="mt-1 text-xs opacity-60">{formatWhenTime(row.at)}</p>
            </article>
          ))}
        </div>
        <form className="space-y-4" onSubmit={onSubmit}>
          <Field label="Message">
            <TextArea value={message} onChange={(e) => setMessage(e.target.value)} required minLength={4} maxLength={800} placeholder="What do you need?" />
          </Field>
          <Button type="submit" disabled={busy}>{busy ? "Sending…" : "Send"}</Button>
        </form>
      </section>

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