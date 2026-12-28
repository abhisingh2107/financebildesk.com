import { Link } from "@tanstack/react-router";
import { Briefcase, Calendar, ChevronRight, Crown, Flame, Gift, Trophy, Users, Wallet, Zap } from "lucide-react";
import type { ReactNode } from "react";

export type HomeMatch = {
  kind: "match";
  badge: string;
  title: string;
  when: string;
  players: string;
  href: string;
};

export type HomeRow = HomeMatch | { kind: "promo"; title: string; when: string; href: string } | { kind: "empty"; label: string };

export function HomeStage({
  classic,
  tdm,
  champHref,
  workHref,
  walletHref,
  walletAmount,
  walletCaption,
  tournamentsHref,
  openTasks,
  footer,
}: {
  classic: HomeRow;
  tdm: HomeRow;
  champHref: string;
  workHref: string;
  walletHref: string;
  walletAmount: string;
  walletCaption: string;
  tournamentsHref: string;
  openTasks: number;
  footer: ReactNode;
}) {
  return (
    <div className="space-y-5">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0b1f3a] via-[#12325a] to-[#0a1628] px-5 py-6 text-white shadow-sm">
        <div className="pointer-events-none absolute -right-6 -top-8 h-36 w-36 rounded-full bg-yellow-400/20 blur-2xl" />
        <div className="pointer-events-none absolute bottom-0 right-0 h-28 w-40 rounded-tl-[4rem] bg-yellow-400/90" />
        <div className="relative z-10 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-[0.2em] text-yellow-300 uppercase">Auric</p>
            <h1 className="mt-2 font-display text-3xl leading-tight font-semibold sm:text-4xl">
              Play <span className="text-yellow-300">◆</span> Compete <span className="text-yellow-300">◆</span> Win
            </h1>
            <p className="mt-2 max-w-xs text-sm text-white/70">BGMI cups, live TDM, and Play with Champ. One wallet for work and tournaments.</p>
          </div>
          <div className="hidden shrink-0 sm:block" aria-hidden>
            <div className="grid h-20 w-20 place-items-center rounded-full bg-yellow-400/15 ring-2 ring-yellow-300/40">
              <Trophy className="size-10 text-yellow-300" />
            </div>
          </div>
        </div>
      </section>

      {/* Play with Champ */}
      <Link
        to={champHref}
        className="flex items-center gap-3 overflow-hidden rounded-3xl bg-[#0b1f3a] p-4 text-white shadow-sm transition hover:brightness-110"
      >
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-yellow-400 text-[#0b1f3a]">
          <Crown className="size-7" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-semibold tracking-[0.18em] text-yellow-300 uppercase">Live 1v1</span>
          <span className="mt-0.5 block font-display text-2xl leading-tight">Play with Champ</span>
          <span className="mt-1 block text-xs text-white/70">Take a seat against a live opponent. Winner is paid from this wallet.</span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-yellow-300 sm:hidden" />
        <span className="hidden shrink-0 rounded-full bg-yellow-400 px-3 py-2 text-xs font-semibold text-[#0b1f3a] sm:inline">Play now</span>
      </Link>

      {/* BGMI Tournament */}
      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-[#0b1f3a] text-yellow-300">
              <Trophy className="size-4" />
            </span>
            <h2 className="font-display text-xl font-semibold">BGMI Tournament</h2>
          </div>
          <Link to={tournamentsHref} className="text-sm font-medium text-[#0b1f3a] hover:underline">
            View All →
          </Link>
        </div>
        <div className="space-y-3">
          <StageRow row={classic} badge="CLASSIC" icon={<Trophy className="size-4 text-white" />} />
          <StageRow row={tdm} badge="TDM" icon={<Zap className="size-4 text-white" />} />
        </div>
      </section>

      {/* Work Section — same as before */}
      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-yellow-400 text-ink">
              <Briefcase className="size-4" />
            </span>
            <h2 className="font-display text-xl font-semibold">Work Section</h2>
          </div>
          <Link to={workHref} className="text-sm font-medium text-[#0b1f3a] hover:underline">
            View All →
          </Link>
        </div>

        <Link to={workHref} className="relative mb-3 block overflow-hidden rounded-2xl bg-gradient-to-r from-[#0b1f3a] to-[#1a3a66] px-5 py-5 text-white">
          <div className="pointer-events-none absolute -right-4 top-1/2 h-24 w-24 -translate-y-1/2 rounded-full bg-yellow-400/20 blur-xl" />
          <p className="relative z-10 text-lg leading-snug font-semibold">
            Complete simple task
            <br />
            and <span className="text-yellow-300">earn money.</span>
          </p>
          <p className="relative z-10 mt-2 text-xs text-white/60">
            {openTasks} open {openTasks === 1 ? "task" : "tasks"} · rewards hit the same wallet
          </p>
        </Link>

        <div className="grid grid-cols-2 gap-3">
          <Link to={walletHref} className="flex items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3 transition hover:border-ink/20">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-blue-500/15 text-blue-600">
              <Wallet className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs text-muted">{walletCaption}</p>
              <p className="truncate font-semibold tabular-nums">{walletAmount}</p>
            </div>
            <ChevronRight className="ml-auto size-4 shrink-0 text-muted" />
          </Link>
          <Link to={tournamentsHref} className="flex items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3 transition hover:border-ink/20">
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

        {/* Earn Rewards → Daily + Monthly rewards page (NOT work) */}
        <Link
          to="/rewards"
          className="mt-3 flex min-h-12 items-center justify-center gap-2 rounded-full bg-yellow-400 px-4 text-sm font-semibold text-ink shadow-sm transition hover:brightness-95"
        >
          <Gift className="size-4" />
          Earn Rewards
          <ChevronRight className="size-4" />
        </Link>
      </section>

      {footer}
    </div>
  );
}

function StageRow({ row, badge, icon }: { row: HomeRow; badge: string; icon: ReactNode }) {
  if (row.kind === "empty") {
    return <div className="rounded-2xl border border-dashed border-line bg-card/60 px-4 py-5 text-center text-sm text-muted">{row.label}</div>;
  }
  if (row.kind === "promo") {
    return (
      <Link to={row.href} className="flex items-center gap-3 rounded-2xl border border-line bg-card p-3 transition hover:border-ink/20">
        <div className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-[#0b1f3a]">
          <div className="flex flex-col items-center">
            <Zap className="size-4 text-white" />
            <span className="mt-1 rounded bg-yellow-400 px-1.5 text-[9px] font-bold text-ink">TDM</span>
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{row.title}</p>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-muted">
            <Flame className="size-3" /> {row.when}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-yellow-400 px-3 py-2 text-xs font-semibold text-ink">Join Now →</span>
      </Link>
    );
  }
  return (
    <Link to={row.href} className="flex items-center gap-3 rounded-2xl border border-line bg-card p-3 transition hover:border-ink/20">
      <div className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-[#0b1f3a]">
        <div className="flex flex-col items-center gap-0.5">
          {icon}
          <span className="rounded bg-yellow-400 px-1.5 text-[9px] font-bold tracking-wide text-ink">{row.badge || badge}</span>
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{row.title}</p>
        <p className="mt-0.5 flex items-center gap-1 text-xs text-muted">
          <Calendar className="size-3 shrink-0" />
          <span className="truncate">{row.when}</span>
        </p>
        <p className="mt-0.5 flex items-center gap-1 text-xs text-muted">
          <Users className="size-3 shrink-0" />
          <span className="truncate">{row.players}</span>
        </p>
      </div>
      <span className="shrink-0 rounded-full bg-yellow-400 px-3 py-2 text-xs font-semibold text-ink">Join Now →</span>
    </Link>
  );
}
