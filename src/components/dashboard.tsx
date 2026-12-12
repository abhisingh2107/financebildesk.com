import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { listTasks } from "@/lib/earn/api";
import { CATEGORIES, inr } from "@/lib/earn/format";
import { useDesk } from "./shell";

export function Dashboard() {
  const desk = useDesk();
  const tasks = useQuery({ queryKey: ["tasks", "all", desk.userId], queryFn: () => listTasks({ data: "all" }) });
  const open = (tasks.data ?? []).filter((task) => !task.myStatus).length;
  return (
    <div>
      <p className="text-xs font-medium tracking-[0.16em] text-copper uppercase">Your desk</p>
      <h1 className="mt-2 font-display text-4xl font-semibold">Hello, {desk.name.split(" ")[0]}</h1>
      <p className="mt-2 max-w-lg text-sm text-muted">
        {open} open {open === 1 ? "task" : "tasks"} you have not submitted. Approved rewards sit in available balance until you withdraw them.
      </p>
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        <div className="rounded-3xl bg-pine px-5 py-6 text-paper sm:col-span-2">
          <p className="text-sm text-paper/80">Available balance</p>
          <p className="mt-1 font-display text-5xl tabular-nums">{inr(desk.wallet.availableCents)}</p>
          <p className="mt-2 text-sm text-paper/75">Pending verification {inr(desk.wallet.pendingCents)} · Withdrawn {inr(desk.wallet.withdrawnCents)}</p>
        </div>
        <Stat label="Total earnings" value={inr(desk.wallet.earnedCents)} />
        <Stat label="Pending earnings" value={inr(desk.wallet.pendingCents)} />
        <Stat label="Completed tasks" value={String(desk.approvedCount)} />
        <Stat label="Rejected tasks" value={String(desk.rejectedCount)} />
        <Stat label="Total withdrawals" value={inr(desk.wallet.withdrawnCents)} hint={`${desk.withdrawalCount} requests`} />
        <Stat label="Waiting on review" value={String(desk.pendingCount)} />
      </div>
      <h2 className="mt-10 font-display text-2xl">Categories</h2>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {CATEGORIES.filter((cat) => desk.settings.categories.includes(cat.id)).map((cat) => {
          const available = (tasks.data ?? []).filter((task) => task.category === cat.id && !task.myStatus).length;
          return (
            <Link key={cat.id} to={cat.href} className="rounded-3xl border border-line bg-card p-5 transition hover:border-ink/30">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="font-display text-2xl">{cat.label}</h3>
                <span className="text-sm tabular-nums text-copper">{available} open</span>
              </div>
              <p className="mt-2 text-sm text-muted">{cat.blurb}</p>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-3xl border border-line bg-card px-5 py-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 font-display text-3xl tabular-nums">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}
