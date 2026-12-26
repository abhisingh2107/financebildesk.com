import { Link } from "@tanstack/react-router";
import { HomeStage } from "./home-stage";

export function Landing() {
  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-line bg-paper/95 px-4 py-3 backdrop-blur">
        <p className="font-display text-2xl tracking-tight">Auric</p>
        <Link to="/login" className="inline-flex min-h-11 items-center rounded-full bg-[#0b1f3a] px-4 text-sm font-semibold text-white">
          Sign in
        </Link>
      </header>
      <main className="mx-auto max-w-lg px-4 py-5 pb-28">
        <HomeStage
          classic={{
            kind: "match",
            badge: "CLASSIC",
            title: "Erangel Night Cup",
            when: "Opens after you sign in",
            players: "Classic squads",
            href: "/login",
          }}
          tdm={{ kind: "promo", title: "TDM Only Battle", when: "Find a 1v1 room anytime", href: "/login" }}
          champHref="/login"
          workHref="/login"
          walletHref="/login"
          walletCaption="Wallet Balance"
          walletAmount="Sign in"
          tournamentsHref="/login"
          openTasks={0}
          footer={
            <p className="text-center text-xs text-muted">
              Sign in to add your BGMI UID and <span className="font-medium text-ink">Play with Champ</span>.
            </p>
          }
        />
      </main>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-paper/95 p-3 backdrop-blur">
        <Link
          to="/login"
          className="mx-auto flex min-h-12 max-w-lg items-center justify-center rounded-full bg-yellow-400 px-4 text-sm font-semibold text-ink"
        >
          Play with Champ
        </Link>
      </div>
    </div>
  );
}
