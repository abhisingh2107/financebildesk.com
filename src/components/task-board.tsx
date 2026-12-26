import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { listTasks } from "@/lib/earn/api";
import { CATEGORIES, formatWhen, inr, submissionLabel, type CategoryId } from "@/lib/earn/format";
import { useDesk } from "./shell";
import { Badge, Empty, PageHead } from "./ui";

const filters = [
  { id: "all", label: "All" },
  { id: "available", label: "Available" },
  { id: "pending", label: "Pending" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
] as const;

export function TaskBoard({ category }: { category: CategoryId | "all" }) {
  const desk = useDesk();
  const meta = category === "all"
    ? { label: "Work", blurb: "Every open task. Approved rewards credit the Auric wallet once." }
    : CATEGORIES.find((item) => item.id === category)!;
  const [filter, setFilter] = useState<(typeof filters)[number]["id"]>("all");
  const tasks = useQuery({ queryKey: ["tasks", category, desk.userId], queryFn: () => listTasks({ data: category }) });
  const rows = (tasks.data ?? []).filter((task) => {
    if (filter === "all") return true;
    if (filter === "available") return !task.myStatus;
    return task.myStatus === filter;
  });
  return (
    <div>
      <PageHead kicker={meta.label} title={meta.label} lede={meta.blurb} />
      <div className="mb-4 flex flex-wrap gap-2">
        {filters.map((item) => (
          <button key={item.id} type="button" onClick={() => setFilter(item.id)} className={`min-h-11 rounded-full px-3 text-sm ${filter === item.id ? "bg-ink text-paper" : "border border-line bg-card"}`}>
            {item.label}
          </button>
        ))}
      </div>
      {tasks.isLoading ? <p className="text-sm text-muted">Loading tasks…</p> : null}
      {tasks.isError ? <p className="text-sm text-copper">Could not load tasks.</p> : null}
      {!tasks.isLoading && rows.length === 0 ? <Empty title="Nothing in this filter" body="Try another status, or check back when the desk posts more work." /> : null}
      <div className="grid gap-3">
        {rows.map((task) => (
          <Link key={task.id} to="/work/$taskId" params={{ taskId: task.id }} className="rounded-3xl border border-line bg-card p-5 transition hover:border-ink/30">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs text-muted">{task.id}</p>
                <h2 className="mt-1 font-display text-2xl">{task.title}</h2>
              </div>
              <p className="font-display text-2xl text-copper tabular-nums">{inr(task.rewardCents)}</p>
            </div>
            <p className="mt-2 line-clamp-2 text-sm text-muted">{task.description}</p>
            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-muted">
              <Badge tone={task.myStatus === "approved" ? "pine" : task.myStatus === "rejected" ? "copper" : "ink"}>{submissionLabel(task.myStatus)}</Badge>
              <span>Deadline {formatWhen(task.deadline)}</span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
