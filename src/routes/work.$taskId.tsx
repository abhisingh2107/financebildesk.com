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
  const [image2, setImage2] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (task.isLoading) return <p className="text-sm text-muted">Loading task…</p>;
  if (task.isError || !task.data) {
    return (
      <div>
        <p className="font-display text-2xl">Task unavailable</p>
        <Link to="/" className="mt-4 inline-block text-sm text-copper">
          Back home
        </Link>
      </div>
    );
  }
  const item = task.data;
  const src = mediaSrc(item.imageData);
  const locked = item.myStatus === "pending" || item.myStatus === "approved";
  const steps = item.instructions
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const isCampaign = item.category === "campaign";
  const isYt = item.category === "yt";
  const needTwoShots = isCampaign || isYt;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (needTwoShots && (!image || !image2)) {
      toast.error("Upload both screenshots as proof.");
      return;
    }
    setBusy(true);
    try {
      await submitTask({ data: { taskId: item.id, note, url, image, image2 } });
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
        <Badge tone={item.myStatus === "approved" ? "pine" : item.myStatus === "rejected" ? "copper" : "ink"}>
          {submissionLabel(item.myStatus)}
        </Badge>
        <span className="text-sm text-muted">Deadline {formatWhenTime(item.deadline)}</span>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
        <div className="space-y-4">
          {isCampaign ? (
            <>
              {item.processText ? (
                <section className="rounded-3xl border border-line bg-card p-5">
                  <h2 className="font-display text-2xl">Process</h2>
                  <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed">{item.processText}</p>
                </section>
              ) : null}
              <section className="rounded-3xl border border-line bg-card p-5 space-y-3">
                <h2 className="font-display text-2xl">Links</h2>
                {item.campaignLink ? (
                  <a className="block text-sm font-medium text-copper" href={item.campaignLink} target="_blank" rel="noreferrer">
                    Campaign link →
                  </a>
                ) : null}
                {item.formLink ? (
                  <a className="block text-sm font-medium text-copper" href={item.formLink} target="_blank" rel="noreferrer">
                    Form link →
                  </a>
                ) : null}
                {item.extraLink ? (
                  <a className="block text-sm font-medium text-copper" href={item.extraLink} target="_blank" rel="noreferrer">
                    {(item.extraLinkTitle || "Extra link") + " →"}
                  </a>
                ) : null}
                {!item.campaignLink && !item.formLink && !item.extraLink ? (
                  <p className="text-sm text-muted">No links posted yet.</p>
                ) : null}
              </section>
              {item.importantNote ? (
                <section className="rounded-3xl border border-amber-300 bg-amber-50 p-5">
                  <h2 className="font-display text-2xl">Important</h2>
                  <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed">{item.importantNote}</p>
                </section>
              ) : null}
            </>
          ) : null}

          {isYt ? (
            <section className="rounded-3xl border border-line bg-card p-5">
              <h2 className="font-display text-2xl">YouTube video</h2>
              <p className="mt-2 text-sm text-muted">Watch at least 2–3 minutes, then submit proof screenshots below.</p>
              {item.youtubeUrl ? (
                <a className="mt-3 inline-block text-sm font-medium text-copper" href={item.youtubeUrl} target="_blank" rel="noreferrer">
                  Open video →
                </a>
              ) : (
                <p className="mt-3 text-sm text-muted">Video link not set.</p>
              )}
            </section>
          ) : null}

          <section className="rounded-3xl border border-line bg-card p-5">
            <h2 className="font-display text-2xl">Steps</h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
              {steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            {item.externalLink ? (
              <a className="mt-2 block text-sm font-medium text-copper" href={item.externalLink} target="_blank" rel="noreferrer">
                Open the link
              </a>
            ) : null}
          </section>

          {src ? (
            <section className="rounded-3xl border border-line bg-card p-5">
              <h2 className="font-display text-2xl">Reference image</h2>
              <img src={src} alt="Task reference" className="mt-4 w-full max-w-xs rounded-2xl border border-line bg-paper" />
            </section>
          ) : null}
        </div>

        <section className="rounded-3xl border border-line bg-card p-5">
          <h2 className="font-display text-2xl">Submit proof</h2>
          {item.myStatus === "rejected" && item.rejectionReason ? (
            <p className="mt-3 rounded-2xl bg-paper px-3 py-2 text-sm text-copper">Rejected: {item.rejectionReason}</p>
          ) : null}
          {locked ? (
            <p className="mt-3 text-sm text-muted">
              {item.myStatus === "approved"
                ? "Approved. The reward was credited to your wallet once."
                : "Waiting for a reviewer. You cannot send a second proof yet."}
            </p>
          ) : (
            <form className="mt-4 space-y-4" onSubmit={onSubmit}>
              <Field label="Note" hint="Optional short note about what you did.">
                <TextArea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Completed the steps…" />
              </Field>
              {!needTwoShots ? (
                <Field label="Link">
                  <TextInput value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" inputMode="url" />
                </Field>
              ) : null}
              <Field label={needTwoShots ? "Screenshot 1" : "Screenshot"}>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="block w-full text-sm"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    void fileToImage(file)
                      .then(setImage)
                      .catch((error) => toast.error(errText(error)));
                  }}
                />
              </Field>
              {image ? <img src={image} alt="Proof 1" className="max-h-40 rounded-2xl border border-line" /> : null}
              {needTwoShots ? (
                <>
                  <Field label="Screenshot 2">
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="block w-full text-sm"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        void fileToImage(file)
                          .then(setImage2)
                          .catch((error) => toast.error(errText(error)));
                      }}
                    />
                  </Field>
                  {image2 ? <img src={image2} alt="Proof 2" className="max-h-40 rounded-2xl border border-line" /> : null}
                </>
              ) : null}
              <Button
                type="submit"
                disabled={busy || desk.status !== "active" || desk.settings.maintenanceMode}
                className="w-full"
              >
                {item.myStatus === "rejected" ? "Submit again" : "Submit proof"}
              </Button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
