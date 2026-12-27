import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Shell, useDesk } from "@/components/shell";
import { Badge, Button, Field, PageHead, TextArea, TextInput } from "@/components/ui";
import { getTask, submitTask } from "@/lib/earn/api";
import { errText, fileToImage, formatWhenTime, inr, mediaSrc, submissionLabel } from "@/lib/earn/format";

export const Route = createFileRoute("/work/$taskId")({
  component: () => (
    <Shell>
      <TaskDetail />
    </Shell>
  ),
});

function TaskDetail() {
  const { taskId } = Route.useParams();
  const desk = useDesk();
  const queryClient = useQueryClient();
  const task = useQuery({ queryKey: ["task", taskId, desk.userId], queryFn: () => getTask({ data: taskId }) });
  const [note, setNote] = useState("");
  const [url, setUrl] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (task.isLoading) return <p className="text-sm text-muted">Loading task…</p>;
  if (task.isError || !task.data) {
    return <div><p className="font-display text-2xl">Task unavailable</p><Link to="/" className="mt-4 inline-block text-sm text-copper">Back home</Link></div>;
  }
  const item = task.data;
  const src = mediaSrc(item.imageData);
  const locked = item.myStatus === "pending" || item.myStatus === "approved";
  const steps = item.instructions.split("\n").map((line) => line.trim()).filter(Boolean);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await submitTask({ data: { taskId: item.id, note, url, image } });
      toast.success("Proof submitted");
      await queryClient.invalidateQueries({ queryKey: ["task", taskId] });
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
      await queryClient.invalidateQueries({ queryKey: ["me"] });
    } catch (error) {
      toast.error(errText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHead kicker={item.id} title={item.title} lede={item.description} />
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <p className="font-display text-4xl text-copper tabular-nums">{inr(item.rewardCents)}</p>
        <Badge tone={item.myStatus === "approved" ? "pine" : item.myStatus === "rejected" ? "copper" : "ink"}>{submissionLabel(item.myStatus)}</Badge>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
        <div className="space-y-4">
          <section className="rounded-3xl border border-line bg-card p-5">
            <h2 className="font-display text-2xl">Instructions</h2>
            <ol className="mt-3 space-y-2 text-sm leading-relaxed">{steps.map((step) => <li key={step}>{step}</li>)}</ol>
            <dl className="mt-5 grid gap-2 text-sm text-muted">
              <div className="flex justify-between gap-4"><dt>Starts</dt><dd className="text-ink">{formatWhenTime(item.startsAt)}</dd></div>
              <div className="flex justify-between gap-4"><dt>Deadline</dt><dd className="text-ink">{formatWhenTime(item.deadline)}</dd></div>
            </dl>
            {item.contactNumber ? <a className="mt-4 inline-flex min-h-11 items-center text-sm font-medium text-copper" href={`tel:${item.contactNumber}`}>Call {item.contactNumber}</a> : null}
            {item.externalLink ? <a className="mt-2 block text-sm font-medium text-copper" href={item.externalLink} target="_blank" rel="noreferrer">Open the link</a> : null}
          </section>
          {src ? (
            <section className="rounded-3xl border border-line bg-card p-5">
              <h2 className="font-display text-2xl">QR sheet</h2>
              <img src={src} alt="Task QR sheet" className="mt-4 w-full max-w-xs rounded-2xl border border-line bg-paper" />
              <a href={src} download={`${item.id}.svg`} className="mt-4 inline-flex min-h-11 items-center text-sm font-medium text-copper">Download QR</a>
            </section>
          ) : null}
        </div>
        <section className="rounded-3xl border border-line bg-card p-5">
          <h2 className="font-display text-2xl">Proof</h2>
          {item.myStatus === "rejected" && item.rejectionReason ? <p className="mt-3 rounded-2xl bg-paper px-3 py-2 text-sm text-copper">Rejected: {item.rejectionReason}</p> : null}
          {locked ? (
            <p className="mt-3 text-sm text-muted">{item.myStatus === "approved" ? "Approved. The reward was credited to your wallet once." : "Waiting for a reviewer. You cannot send a second proof yet."}</p>
          ) : (
            <form className="mt-4 space-y-4" onSubmit={onSubmit}>
              <Field label="What happened" hint="Required if you are not attaching a link or screenshot.">
                <TextArea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Call outcome, review text, or what you completed." />
              </Field>
              <Field label="Link"><TextInput value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" inputMode="url" /></Field>
              <Field label="Screenshot">
                <input type="file" accept="image/jpeg,image/png,image/webp" className="block w-full text-sm" onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  void fileToImage(file).then(setImage).catch((error) => toast.error(errText(error)));
                }} />
              </Field>
              {image ? <img src={image} alt="Proof preview" className="max-h-48 rounded-2xl border border-line" /> : null}
              <Button type="submit" disabled={busy || desk.status !== "active" || desk.settings.maintenanceMode} className="w-full">{item.myStatus === "rejected" ? "Submit again" : "Submit proof"}</Button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
