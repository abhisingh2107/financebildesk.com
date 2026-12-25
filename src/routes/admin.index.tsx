import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Bar, BarChart, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { PageHead } from "@/components/ui";
import { adminOverview } from "@/lib/earn/api";
import { inr } from "@/lib/earn/format";

export const Route = createFileRoute("/admin/")({ component: AdminHome });

function AdminHome() {
  const overview = useQuery({ queryKey: ["admin", "overview"], queryFn: () => adminOverview(), refetchInterval: 12000 });
  const data = overview.data;
  return (
    <div>
      <PageHead kicker="Admin" title="Desk overview" lede="Users, open proofs, and money that has actually left the wallet." />
      {overview.isLoading ? <p className="text-sm text-muted">Loading…</p> : null}
      {overview.isError ? <p className="text-sm text-copper">Could not load the overview.</p> : null}
      {data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Tile label="Registered users" value={String(data.users)} />
            <Tile label="Active users" value={String(data.activeUsers)} />
            <Tile label="Total tasks" value={String(data.tasks)} />
            <Tile label="Submissions" value={String(data.submissions)} />
            <Tile label="Pending approvals" value={String(data.pendingApprovals)} />
            <Tile label="Approved tasks" value={String(data.approvedTasks)} />
            <Tile label="Open withdrawals" value={String(data.pendingWithdrawals)} />
            <Tile label="Total amount paid" value={inr(data.paidCents)} />
            <Tile label="Rewards credited" value={inr(data.creditedCents)} />
          </div>
          <div className="mt-6 rounded-3xl border border-line bg-card p-5">
            <h2 className="font-display text-2xl">Tasks by category</h2>
            <div className="mt-4 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.byCategory}>
                  <XAxis dataKey="category" tick={{ fill: "var(--color-muted)", fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fill: "var(--color-muted)", fontSize: 12 }} axisLine={false} tickLine={false} width={28} />
                  <Bar dataKey="count" fill="var(--color-copper)" radius={8} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link to="/admin/submissions" className="inline-flex min-h-11 items-center rounded-full bg-ink px-4 text-sm text-paper">Review submissions</Link>
            <Link to="/admin/deposits" className="inline-flex min-h-11 items-center rounded-full border border-line bg-card px-4 text-sm">Deposits</Link>
            <Link to="/admin/tdm" className="inline-flex min-h-11 items-center rounded-full border border-line bg-card px-4 text-sm">TDM</Link>
            <Link to="/admin/tournaments" className="inline-flex min-h-11 items-center rounded-full border border-line bg-card px-4 text-sm">Tournaments</Link>
          </div>
        </>
      ) : null}
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-3xl border border-line bg-card px-4 py-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 font-display text-3xl tabular-nums">{value}</p>
          <div className="mt-4 flex flex-wrap gap-3">
        <Link to="/admin/admins" className="rounded-xl border border-line bg-card px-4 py-2 text-sm font-medium hover:border-copper">
          Manage Admins (Owner RBAC)
        </Link>
        <Link to="/admin/warnings" className="rounded-xl border border-line bg-card px-4 py-2 text-sm font-medium hover:border-copper">
          Player Warnings
        </Link>
      </div>
</div>
  );
}
