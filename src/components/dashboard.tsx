import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Briefcase, Calendar, ChevronRight, Flame, Trophy, Users, Wallet, Zap } from "lucide-react";
import type { ReactNode } from "react";
import { listTasks } from "@/lib/earn/api";
import { formatWhenTime, inr } from "@/lib/earn/format";
import { getPlayState, listTournaments } from "@/lib/play/api";
import { useDesk } from "./shell";

function formatSlot(iso: string | null | undefined) {
  if (!iso) return "TBA";
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return formatWhenTime(iso);
  }
}

export function Dashboard() {
  const desk = useDesk();
  const tasks = useQuery({ queryKey: ["tasks", "all", desk.userId], queryFn: () => listTasks({ data: "all" }) });
  const play = useQuery({ queryKey: ["play", desk.userId], queryFn: () => getPlayState() });
  const tournaments = useQuery({ queryKey: ["tournaments", desk.userId], queryFn: () => listTournaments() });

  const openTasks = (tasks.data ?? []).filter((task) => !task.myStatus).length;
  const openCups = (tournaments.data ?? [])
    .filter((t) => t.status === "open" || t.status === "live" || t.status === "upcoming")
    .slice(0, 2);

  const classic = openCups.find((t) => /classic|squad|br/i.test(`${t.title} ${t.format}`)) ?? openCups[0];
  const tdmCard =
    openCups.find((t) => t !== classic && /tdm|1v1|duel/i.test(`${t.title} ${t.format}`)) ??
    openCups.find((t) => t !== classic) ??
    null;

  return (
    <div className="space-y-5">
      {/* Hero banner */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0b1f3a] via-[#12325a] to-[#0a1628] px-5 py-6 text-white shadow-sm">
        <div className="pointer-events-none absolute -right-6 -top-8 h-36 w-36 rounded-full bg-yellow-400/20 blur-2xl" />
        <div className="pointer-events-none absolute bottom-0 right-0 h-28 w-40 rounded-tl-[4rem] bg-yellow-400/90" />
        <div className="relative z-10 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-[0.2em] text-yellow-300 uppercase">Auric</p>
            <h1 className="mt-2 font-display text-3xl font-semibold leading-tight sm:text-4xl">
              Play <span className="text-yellow-300">◆</span> Compete <span className="text-yellow-300">◆</span> Win
            </h1>
            <p className="mt-2 max-w-xs text-sm text-white/70">
              BGMI and live TDM. work and tournaments.
            </p>
          </div>
          <div className="hidden shrink-0 sm:block" aria-hidden>
            <div className="grid h-20 w-20 place-items-center rounded-full bg-yellow-400/15 ring-2 ring-yellow-300/40">
              <Trophy className="size-10 text-yellow-300" />
            </div>
          </div>
        </div>
      </section>

      {/* BGMI Tournament */}
      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-[#0b1f3a] text-yellow-300">
              <Trophy className="size-4" />
            </span>
            <h2 className="font-display text-xl font-semibold">BGMI Tournament</h2>
          </div>
          <Link to="/tournaments" className="text-sm font-medium text-[#0b1f3a] hover:underline">
            View All →
          </Link>
        </div>

        <div className="space-y-3">
          {classic ? (
            <TournamentRow
              badge="CLASSIC"
              badgeIcon={<Trophy className="size-4 text-white" />}
              title={classic.title}
              when={formatSlot(classic.startsAt)}
              players={`${classic.joined} / ${classic.maxPlayers} Players`}
              href={`/tournaments/${classic.id}`}
            />
          ) : (
            <EmptyCup label="No classic cups open right now" />
          )}

          {tdmCard ? (
            <TournamentRow
              badge="TDM"
              badgeIcon={<Zap className="size-4 text-white" />}
              title={tdmCard.title}
              when={formatSlot(tdmCard.startsAt)}
              players={`${tdmCard.joined} / ${tdmCard.maxPlayers} Players`}
              href={`/tournaments/${tdmCard.id}`}
            />
          ) : play.data?.activeMatchId ? (
            <TournamentRow
              badge="TDM"
              badgeIcon={<Zap className="size-4 text-white" />}
              title="Live TDM Match"
              when="In progress"
              players="You have a live match"
              href={`/tdm/${play.data.activeMatchId}`}
            />
          ) : (
            <Link
              to="/tournaments"
              className="flex items-center gap-3 rounded-2xl border border-line bg-card p-3 transition hover:border-ink/20"
            >
              <div className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-[#0b1f3a]">
                <div className="flex flex-col items-center">
                  <Zap className="size-4 text-white" />
                  <span className="mt-1 rounded bg-yellow-400 px-1.5 text-[9px] font-bold text-ink">TDM</span>
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">TDM Only Battle</p>
                <p className="mt-0.5 flex items-center gap-1 text-xs text-muted">
                  <Flame className="size-3" /> Find a 1v1 room anytime
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-yellow-400 px-3 py-2 text-xs font-semibold text-ink">
                Join Now →
              </span>
            </Link>
          )}
        </div>
      </section>

      {/* Work Section */}
      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-yellow-400 text-ink">
              <Briefcase className="size-4" />
            </span>
            <h2 className="font-display text-xl font-semibold">Work Section</h2>
          </div>
          <Link to="/work" className="text-sm font-medium text-[#0b1f3a] hover:underline">
            View All →
          </Link>
        </div>

        <Link
          to="/work"
          className="relative mb-3 block overflow-hidden rounded-2xl bg-gradient-to-r from-[#0b1f3a] to-[#1a3a66] px-5 py-5 text-white"
        >
          <div className="pointer-events-none absolute -right-4 top-1/2 h-24 w-24 -translate-y-1/2 rounded-full bg-yellow-400/20 blur-xl" />
          <p className="relative z-10 text-lg font-semibold leading-snug">
            Complete simple task
            <br />
            and <span className="text-yellow-300">earn money.</span>
          </p>
          <p className="relative z-10 mt-2 text-xs text-white/60">
            {openTasks} open {openTasks === 1 ? "task" : "tasks"} · rewards hit the same wallet
          </p>
        </Link>

        <div className="grid grid-cols-2 gap-3">
          <Link
            to="/wallet"
            className="flex items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3 transition hover:border-ink/20"
          >
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-blue-500/15 text-blue-600">
              <Wallet className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs text-muted">Wallet Balance</p>
              <p className="font-semibold tabular-nums">{inr(desk.wallet.availableCents)}</p>
            </div>
            <ChevronRight className="ml-auto size-4 shrink-0 text-muted" />
          </Link>
          <Link
            to="/tournaments"
            className="flex items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3 transition hover:border-ink/20"
          >
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-violet-500/15 text-violet-600">
              <Trophy className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs text-muted">Join</p>
              <p className="font-semibold">Tournaments</p>
            </div>
            <ChevronRight className="ml-auto size-4 shrink-0 text-muted" />
          </Link>
        </div>

        <Link
          to="/work"
          className="mt-3 flex min-h-12 items-center justify-center gap-2 rounded-full bg-yellow-400 px-4 text-sm font-semibold text-ink shadow-sm transition hover:brightness-95"
        >
          <Zap className="size-4" />
          Earn Rewards
          <ChevronRight className="size-4" />
        </Link>
      </section>

      {play.data?.bgmi ? (
        <p className="text-center text-xs text-muted">
          Playing as <span className="font-medium text-ink">{play.data.bgmi.ign}</span>
        </p>
      ) : (
        <Link to="/profile" className="block text-center text-xs font-medium text-copper hover:underline">
          Add your BGMI UID to enter tournaments →
        </Link>
      )}
    </div>
  );
}

function TournamentRow({
  badge,
  badgeIcon,
  title,
  when,
  players,
  href,
}: {
  badge: string;
  badgeIcon: ReactNode;
  title: string;
  when: string;
  players: string;
  href: string;
}) {
  return (
    <Link
      to={href}
      className="flex items-center gap-3 rounded-2xl border border-line bg-card p-3 transition hover:border-ink/20"
    >
      <div className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-[#0b1f3a]">
        <div className="flex flex-col items-center gap-0.5">
          {badgeIcon}
          <span className="rounded bg-yellow-400 px-1.5 text-[9px] font-bold tracking-wide text-ink">{badge}</span>
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{title}</p>
        <p className="mt-0.5 flex items-center gap-1 text-xs text-muted">
          <Calendar className="size-3 shrink-0" />
          <span className="truncate">{when}</span>
        </p>
        <p className="mt-0.5 flex items-center gap-1 text-xs text-muted">
          <Users className="size-3 shrink-0" />
          <span className="truncate">{players}</span>
        </p>
      </div>
      <span className="shrink-0 rounded-full bg-yellow-400 px-3 py-2 text-xs font-semibold text-ink">Join Now →</span>
    </Link>
  );
}

function EmptyCup({ label }: { label: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-card/60 px-4 py-5 text-center text-sm text-muted">
      {label}
    </div>
  );
}
