import { Link } from "@tanstack/react-router";

export function Landing() {
  return (
    <main className="grid min-h-screen bg-[#f4f6fa] lg:grid-cols-2">
      {/* Left — same hero language as the signup page */}
      <section className="relative hidden overflow-hidden bg-[#0b1f3a] p-10 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -right-16 top-10 h-64 w-64 rounded-full bg-yellow-400/20 blur-3xl" />
        <div className="pointer-events-none absolute -left-10 bottom-20 h-48 w-48 rounded-full bg-sky-400/10 blur-3xl" />

        <div className="relative z-10">
          <p className="font-display text-4xl tracking-tight">Auric</p>
          <p className="mt-1 text-sm text-white/55">Play · Compete · Win</p>
        </div>

        <div className="relative z-10 max-w-md space-y-5">
          <p className="inline-flex rounded-full bg-yellow-400 px-3 py-1 text-xs font-bold uppercase tracking-wide text-[#0b1f3a]">
            BGMI tournaments
          </p>
          <h1 className="font-display text-5xl leading-[1.1] tracking-tight">
            Play <span className="text-yellow-300">·</span> Compete{" "}
            <span className="text-yellow-300">·</span> Win
          </h1>
          <p className="text-sm leading-relaxed text-white/70">
            Join classic cups and live TDM. One wallet for entries, work, deposits, and winnings.
          </p>
          <div className="grid grid-cols-3 gap-3 pt-2">
            {[
              { k: "TDM", v: "1v1 live" },
              { k: "Cups", v: "Solo & squad" },
              { k: "Wallet", v: "Fast payouts" },
            ].map((item) => (
              <div
                key={item.k}
                className="rounded-2xl border border-white/10 bg-white/5 px-3 py-3 backdrop-blur-sm"
              >
                <p className="text-xs font-semibold text-yellow-300">{item.k}</p>
                <p className="mt-0.5 text-[11px] text-white/60">{item.v}</p>
              </div>
            ))}
          </div>
        </div>

        <p className="relative z-10 text-xs text-white/40">Fair play · Secure wallet · Live staff support</p>
      </section>

      {/* Right — landing CTAs (not a full signup form) */}
      <section className="flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-md">
          <div className="mb-6 overflow-hidden rounded-3xl bg-[#0b1f3a] p-5 text-white lg:hidden">
            <p className="font-display text-2xl">Auric</p>
            <p className="mt-1 font-display text-3xl leading-tight">
              Play <span className="text-yellow-300">·</span> Compete{" "}
              <span className="text-yellow-300">·</span> Win
            </p>
            <p className="mt-2 text-xs text-white/65">BGMI cups · live TDM · one wallet</p>
          </div>

          <h2 className="font-display text-4xl text-[#0b1f3a]">Welcome to Auric</h2>
          <p className="mt-2 text-sm text-muted">
            Compete in live TDM and classic cups. One wallet for entries, rewards, and payouts.
          </p>

          <div className="mt-8 space-y-3">
            <a
              href="/login?mode=up"
              className="flex min-h-12 w-full items-center justify-center rounded-full bg-yellow-400 px-4 text-sm font-semibold text-[#0b1f3a] hover:brightness-95"
            >
              Open an account
            </a>
            <Link
              to="/login"
              className="flex min-h-12 w-full items-center justify-center rounded-full border border-line bg-white px-4 text-sm font-medium text-ink hover:bg-paper"
            >
              Sign in
            </Link>
          </div>

          <div className="mt-8 grid grid-cols-3 gap-2 text-center">
            {[
              { t: "Live TDM", d: "1v1 rooms" },
              { t: "Tournaments", d: "Classic cups" },
              { t: "Wallet", d: "Fast cashout" },
            ].map((item) => (
              <div key={item.t} className="rounded-2xl border border-line bg-white px-2 py-3">
                <p className="text-xs font-semibold text-[#0b1f3a]">{item.t}</p>
                <p className="mt-0.5 text-[11px] text-muted">{item.d}</p>
              </div>
            ))}
          </div>

          <p className="mt-8 text-center text-xs text-muted">
            By continuing you agree to play fair — no cheats, no shared accounts.{" "}
            <Link to="/rules" className="underline underline-offset-2 hover:text-ink">
              Rules & privacy
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
