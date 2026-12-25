import { Link } from "@tanstack/react-router";

export function Landing() {
  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-5">
        <p className="font-display text-3xl">Auric</p>
        <Link to="/login" className="inline-flex min-h-11 items-center rounded-full bg-ink px-4 text-sm text-paper">Sign in</Link>
      </header>
      <main className="mx-auto max-w-5xl px-5 pb-20">
        <p className="text-xs font-medium tracking-[0.18em] text-copper uppercase">One wallet</p>
        <h1 className="mt-3 max-w-xl font-display text-5xl leading-tight font-semibold md:text-6xl">Work. Tournaments. The same balance.</h1>
        <p className="mt-4 max-w-lg text-base leading-relaxed text-muted">
          Finish checked tasks or play BGMI and live 1v1. Deposits, bonuses, and winnings land in one Auric wallet.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link to="/login" className="inline-flex min-h-11 items-center rounded-full bg-ink px-5 text-sm text-paper">Open an account</Link>
          <a href="#lanes" className="inline-flex min-h-11 items-center rounded-full border border-line bg-card px-5 text-sm">How it pays</a>
        </div>
        <div id="lanes" className="mt-14 grid gap-4 md:grid-cols-2">
          <article className="rounded-3xl border border-line bg-card p-6">
            <p className="text-xs tracking-[0.16em] text-copper uppercase">Work</p>
            <h2 className="mt-2 font-display text-3xl">Proof in, reward</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">Pick a live task, send your proof, and the desk credits the wallet after a person checks it.</p>
          </article>
          <article className="rounded-3xl bg-pine p-6 text-paper">
            <p className="text-xs tracking-[0.16em] text-paper/70 uppercase">Tournament</p>
            <h2 className="mt-2 font-display text-3xl">BGMI, with a room card</h2>
            <p className="mt-2 text-sm leading-relaxed text-paper/80">Register with your saved UID. Live 1v1 uses your room card or an admin room. The winner is paid from this wallet.</p>
          </article>
        </div>
      </main>
    </div>
  );
}
