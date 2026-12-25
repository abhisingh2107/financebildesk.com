import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Badge, Button, Field, PageHead, TextArea, TextInput } from "@/components/ui";
import { adminListSubmissions, adminProof, adminReview } from "@/lib/earn/api";
import { errText, formatWhenTime, inr, mediaSrc, submissionLabel } from "@/lib/earn/format";

export const Route = createFileRoute("/admin/submissions")({
  component: SubmissionsAdmin,
});

function SubmissionsAdmin() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState("pending");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const rows = useQuery({
    queryKey: ["admin", "submissions", status, search],
    queryFn: () => adminListSubmissions({ data: { status, query: search } }),
    refetchInterval: 10000,
  });

  return (
    <div>
      <PageHead kicker="Admin" title="Task submissions" lede="Approving credits the snapshotted reward exactly once. Rejecting needs a reason and releases the pending amount." />
      <form
        className="mb-4 flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setSearch(query);
        }}
      >
        {["pending", "approved", "rejected", "all"].map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setStatus(item)}
            className={`min-h-11 rounded-full px-3 text-sm capitalize ${status === item ? "bg-ink text-paper" : "border border-line bg-card"}`}
          >
            {item}
          </button>
        ))}
        <TextInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, email, or user ID" className="max-w-xs" />
        <Button type="submit" variant="quiet">
          Search
        </Button>
      </form>
      <div className="space-y-3">
        {rows.data?.length === 0 ? <p className="text-sm text-muted">No submissions in this view.</p> : null}
        {rows.data?.map((row) => (
          <SubmissionCard
            key={row.id}
            row={row}
            onDone={async () => {
              await queryClient.invalidateQueries({ queryKey: ["admin", "submissions"] });
              await queryClient.invalidateQueries({ queryKey: ["admin", "overview"] });
            }}
          />
        ))}
      </div>
    </div>
  );
}

function SubmissionCard({
  row,
  onDone,
}: {
  row: Awaited<ReturnType<typeof adminListSubmissions>>[number];
  onDone: () => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [show, setShow] = useState(false);
  const proof = useQuery({
    queryKey: ["admin", "proof", row.id],
    queryFn: () => adminProof({ data: row.id }),
    enabled: show && row.hasImage,
  });
  const src = mediaSrc(proof.data?.image);

  async function review(decision: "approved" | "rejected") {
    try {
      await adminReview({ data: { id: row.id, decision, reason } });
      toast.success(decision === "approved" ? "Reward credited" : "Submission rejected");
      await onDone();
    } catch (error) {
      toast.error(errText(error));
    }
  }

  return (
    <article className="rounded-3xl border border-line bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs text-muted">{row.category} · {row.taskId}</p>
          <h2 className="font-display text-2xl">{row.taskTitle}</h2>
          <p className="mt-1 text-sm">{row.userName}</p>
          <p className="text-xs break-all text-muted">{row.email}</p>
          <p className="text-xs break-all text-muted">{row.userId}</p>
        </div>
        <div className="text-right">
          <p className="font-display text-2xl tabular-nums">{inr(row.rewardCents)}</p>
          <Badge tone={row.status === "approved" ? "pine" : row.status === "rejected" ? "copper" : "ink"}>
            {submissionLabel(row.status)}
          </Badge>
        </div>
      </div>
      <p className="mt-3 text-sm">{row.proofNote || "No note."}</p>
      {row.proofUrl ? (
        <a className="mt-1 block text-sm text-copper" href={row.proofUrl} target="_blank" rel="noreferrer">
          {row.proofUrl}
        </a>
      ) : null}
      <p className="mt-2 text-xs text-muted">{formatWhenTime(row.createdAt)}</p>
      {row.rejectionReason ? <p className="mt-2 text-sm text-copper">{row.rejectionReason}</p> : null}
      {row.hasImage ? (
        <Button type="button" variant="quiet" className="mt-3" onClick={() => setShow(true)}>
          View screenshot
        </Button>
      ) : null}
      {src ? <img src={src} alt="Submitted proof" className="mt-3 max-h-80 rounded-2xl border border-line" /> : null}
      {row.status === "pending" ? (
        <div className="mt-4 space-y-3">
          <Field label="Rejection reason">
            <TextArea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Needed only if you reject." />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="pine" onClick={() => void review("approved")}>
              Approve and credit
            </Button>
            <Button type="button" variant="quiet" onClick={() => void review("rejected")}>
              Reject
            </Button>
          </div>
        </div>
      ) : null}
    </article>
  );
}
