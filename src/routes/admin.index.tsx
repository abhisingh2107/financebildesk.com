import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Banknote,
  Bell,
  Flag,
  Inbox,
  ListChecks,
  MessageSquare,
  ScrollText,
  Swords,
  Smartphone,
  Trophy,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Bar, BarChart, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { useDesk } from "@/components/shell";
import { PageHead } from "@/components/ui";
import { adminOverview } from "@/lib/earn/api";
import { formatWhenTime, inr } from "@/lib/earn/format";
import { listAdminAudit } from "@/lib/play/api";

export const Route = createFileRoute("/admin/")({ component: AdminHome });

type PermCard = {
  key: string;
  title: string;
  desc: string;
  href: string;
  icon: LucideIcon;
  accent: string;
};

const PERM_CARDS: PermCard[] = [
  {
    key: "withdraw",
    title: "Withdrawals",
    desc: "Review requests · Approve · Processing · Mark paid",
    href: "/admin/withdrawals",
    icon: Banknote,
    accent: "from-[#b55224]/15 to-transparent",
  },
  {
    key: "deposit",
    title: "Deposits",
    desc: "Check UTR & screenshots · Approve or reject",
    href: "/admin/deposits",
    icon: Banknote,
    accent: "from-[#1f4d3a]/15 to-transparent",
  },
  {
    key: "bonus",
    title: "Bonus",
    desc: "Find player by ID or email · Credit bonus to wallet",
    href: "/admin/bonuses",
    icon: Wallet,
    accent: "from-[#f5c518]/25 to-transparent",
  },
  {
    key: "transactions",
    title: "Transactions",
    desc: "See who received what · Full money trail",
    href: "/admin/transactions",
    icon: ScrollText,
    accent: "from-[#0b1f3a]/10 to-transparent",
  },
  {
    key: "tournament",
    title: "Tournaments",
    desc: "Manage rooms · Awards · Classic events",
    href: "/admin/tournaments",
    icon: Trophy,
    accent: "from-[#f5c518]/20 to-transparent",
  },
  {
    key: "tdm_matches",
    title: "TDM Matches",
    desc: "Rooms · Screenshots · Dispute · Winner settle",
    href: "/admin/tdm",
    icon: Swords,
    accent: "from-[#b55224]/12 to-transparent",
  },
  {
    key: "cheating_reports",
    title: "Cheating & Reports",
    desc: "Evidence · Review · Warnings",
    href: "/admin/reports",
    icon: Flag,
    accent: "from-red-500/10 to-transparent",
  },
  {
    key: "work_tasks",
    title: "Work Tasks",
    desc: "Tasks · Submissions · Approve proofs",
    href: "/admin/tasks",
    icon: ListChecks,
    accent: "from-[#1f4d3a]/12 to-transparent",
  },
  {
    key: "notifications",
    title: "Notifications",
    desc: "Staff alerts · Notice board",
    href: "/admin/alerts",
    icon: Bell,
    accent: "from-[#0b1f3a]/10 to-transparent",
  },
];

function AdminHome() {
  const desk = useDesk();
  const isOwner = Boolean(desk.isOwner);
  const isSecondary = Boolean(desk.isSecondaryAdmin) || (desk.role === "admin" && !desk.isOwner);
  const overview = useQuery({
    queryKey: ["admin", "overview"],
    queryFn: () => adminOverview(),
    refetchInterval: 12000,
    enabled: isOwner || isSecondary,
  });
  const myAudit = useQuery({
    queryKey: ["admin-audit", "me", desk.userId],
    queryFn: () => listAdminAudit({ data: {} }),
    enabled: isSecondary,
    refetchInterval: 20000,
  });
  const data = overview.data;

  const granted = PERM_CARDS.filter((card) => {
    if (isOwner) return true;
    return Boolean(desk.permissions && desk.permissions[card.key] === true);
  });

  if (isSecondary) {
    return (
      <div className="space-y-6">
        <div className="relative overflow-hidden rounded-[1.75rem] border border-line bg-card p-6 sm:p-8">
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#0b1f3a]/8 via-transparent to-[#f5c518]/15" />
          <div className="relative">
            <p className="text-xs font-semibold tracking-[0.18em] text-copper uppercase">Secondary Admin</p>
            <h1 className="mt-2 font-display text-3xl text-ink sm:text-4xl">Your desk</h1>
            <p className="mt-2 max-w-xl text-sm text-muted">
              Welcome, <span className="font-medium text-ink">{desk.name}</span>. Owner ne jo permissions di hain,
              wahi tools neeche hain. Game play yahan available nahi hai.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link
                to="/profile"
                className="inline-flex min-h-11 items-center rounded-full border border-line bg-paper px-4 text-sm font-medium"
              >
                My Profile
              </Link>
              <span className="inline-flex min-h-11 items-center rounded-full bg-copper/10 px-4 text-xs font-semibold tracking-wide text-copper uppercase">
                {granted.length} permission{granted.length === 1 ? "" : "s"} active
              </span>
            </div>
          </div>
        </div>

        {granted.length === 0 ? (
          <div className="rounded-3xl border border-line bg-card p-8 text-center">
            <p className="font-display text-2xl">No permissions yet</p>
            <p className="mt-2 text-sm text-muted">Owner se permissions assign karwao, phir tools yahan dikhenge.</p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {granted.map((card) => {
              const Icon = card.icon;
              return (
                <Link
                  key={card.key}
                  to={card.href}
                  className="group relative overflow-hidden rounded-3xl border border-line bg-card p-5 transition hover:border-copper/40 hover:shadow-sm"
                >
                  <div className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${card.accent}`} />
                  <div className="relative flex items-start gap-4">
                    <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-ink text-paper">
                      <Icon className="size-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-xl text-ink group-hover:text-copper">{card.title}</p>
                      <p className="mt-1 text-sm leading-relaxed text-muted">{card.desc}</p>
                      <p className="mt-3 text-xs font-semibold tracking-wide text-copper uppercase">Open →</p>
                    </div>
                  </div>
                </Link>
              );
            })}
            <Link
              to="/admin/support"
              className="group relative overflow-hidden rounded-3xl border border-line bg-card p-5 transition hover:border-copper/40"
            >
              <div className="relative flex items-start gap-4">
                <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-ink text-paper">
                  <MessageSquare className="size-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-display text-xl text-ink group-hover:text-copper">Support inbox</p>
                  <p className="mt-1 text-sm leading-relaxed text-muted">Player messages and replies</p>
                  <p className="mt-3 text-xs font-semibold tracking-wide text-copper uppercase">Open →</p>
                </div>
              </div>
            </Link>
          </div>
        )}

        <section className="rounded-3xl border border-line bg-card p-5">
          <h2 className="font-display text-2xl">My action history</h2>
          <p className="mt-1 text-sm text-muted">
            Only what you approved, edited, refunded, or decided. Other admins’ actions are hidden.
          </p>
          <div className="mt-3 space-y-2">
            {myAudit.isLoading ? <p className="text-sm text-muted">Loading…</p> : null}
            {!myAudit.isLoading && !myAudit.data?.length ? (
              <p className="text-sm text-muted">No actions yet. After you review or edit, they appear here.</p>
            ) : null}
            {myAudit.data?.map((row) => (
              <article key={row.id} className="rounded-2xl border border-line bg-paper px-4 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-medium capitalize">{row.action.replaceAll("_", " ")}</p>
                  <p className="text-xs text-muted">{formatWhenTime(row.createdAt)}</p>
                </div>
                <p className="mt-1 text-sm text-muted">{row.detail}</p>
                {row.targetId ? <p className="mt-1 text-xs text-muted">Target: {row.targetId}</p> : null}
              </article>
            ))}
          </div>
        </section>
      </div>
    );
  }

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
          <div className="mt-6">
            <h2 className="mb-3 font-display text-2xl">Quick tools</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {PERM_CARDS.map((card) => {
                const Icon = card.icon;
                return (
                  <Link
                    key={card.key}
                    to={card.href}
                    className="flex items-center gap-3 rounded-2xl border border-line bg-card p-4 transition hover:border-copper/40"
                  >
                    <div className="grid size-10 place-items-center rounded-xl bg-ink text-paper">
                      <Icon className="size-4" />
                    </div>
                    <div>
                      <p className="font-medium">{card.title}</p>
                      <p className="text-xs text-muted">{card.desc}</p>
                    </div>
                  </Link>
                );
              })}
              <Link
                to="/admin/support"
                className="flex items-center gap-3 rounded-2xl border border-line bg-card p-4 transition hover:border-copper/40"
              >
                <div className="grid size-10 place-items-center rounded-xl bg-ink text-paper">
                  <MessageSquare className="size-4" />
                </div>
                <div>
                  <p className="font-medium">Support inbox</p>
                  <p className="text-xs text-muted">Player messages and replies</p>
                </div>
              </Link>
              <Link
                to="/admin/devices"
                className="flex items-center gap-3 rounded-2xl border border-line bg-card p-4 transition hover:border-copper/40"
              >
                <div className="grid size-10 place-items-center rounded-xl bg-ink text-paper">
                  <Smartphone className="size-4" />
                </div>
                <div>
                  <p className="font-medium">Same device / IP</p>
                  <p className="text-xs text-muted">Spot 2–3 accounts on one phone or Wi-Fi</p>
                </div>
              </Link>
              <Link
                to="/admin/admins"
                className="flex items-center gap-3 rounded-2xl border border-line bg-card p-4 transition hover:border-copper/40"
              >
                <div className="grid size-10 place-items-center rounded-xl bg-copper text-paper">
                  <Inbox className="size-4" />
                </div>
                <div>
                  <p className="font-medium">Secondary Admins</p>
                  <p className="text-xs text-muted">Assign the 9 permissions</p>
                </div>
              </Link>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-3xl border border-line bg-card p-5">
      <p className="text-xs tracking-wide text-muted uppercase">{label}</p>
      <p className="mt-2 font-display text-3xl tabular-nums">{value}</p>
    </div>
  );
}
