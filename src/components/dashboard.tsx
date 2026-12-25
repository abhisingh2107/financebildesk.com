import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { listTasks } from "@/lib/earn/api";
import { formatWhenTime, inr } from "@/lib/earn/format";
import { getPlayState, listTournaments } from "@/lib/play/api";
import { HomeStage, type HomeRow } from "./home-stage";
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

  const classicCup = openCups.find((t) => /classic|squad|br/i.test(`${t.title} ${t.format}`)) ?? openCups[0];
  const tdmCup =
    openCups.find((t) => t !== classicCup && /tdm|1v1|duel/i.test(`${t.title} ${t.format}`)) ??
    openCups.find((t) => t !== classicCup) ??
    null;

  const classic: HomeRow = classicCup
    ? {
        kind: "match",
        badge: "CLASSIC",
        title: classicCup.title,
        when: formatSlot(classicCup.startsAt),
        players: `${classicCup.joined} / ${classicCup.maxPlayers} Players`,
        href: `/tournaments/${classicCup.id}`,
      }
    : { kind: "empty", label: "No classic cups open right now" };

  let tdm: HomeRow;
  if (tdmCup) {
    tdm = {
      kind: "match",
      badge: "TDM",
      title: tdmCup.title,
      when: formatSlot(tdmCup.startsAt),
      players: `${tdmCup.joined} / ${tdmCup.maxPlayers} Players`,
      href: `/tournaments/${tdmCup.id}`,
    };
  } else if (play.data?.activeMatchId) {
    tdm = {
      kind: "match",
      badge: "TDM",
      title: "Live TDM Match",
      when: "In progress",
      players: "You have a live match",
      href: `/tdm/${play.data.activeMatchId}`,
    };
  } else {
    tdm = { kind: "promo", title: "TDM Only Battle", when: "Find a 1v1 room anytime", href: "/tdm" };
  }

  const champHref = play.data?.activeMatchId ? `/tdm/${play.data.activeMatchId}` : "/tdm";

  return (
    <HomeStage
      classic={classic}
      tdm={tdm}
      champHref={champHref}
      workHref="/work"
      walletHref="/wallet"
      walletCaption="Wallet Balance"
      walletAmount={inr(desk.wallet.availableCents)}
      tournamentsHref="/tournaments"
      openTasks={openTasks}
      footer={
        play.data?.bgmi ? (
          <p className="text-center text-xs text-muted">
            Playing as <span className="font-medium text-ink">{play.data.bgmi.ign}</span>
          </p>
        ) : (
          <Link to="/profile" className="block text-center text-xs font-medium text-copper hover:underline">
            Add your BGMI UID to enter tournaments →
          </Link>
        )
      }
    />
  );
}
