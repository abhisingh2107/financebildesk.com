import { Link } from "@tanstack/react-router";
import { MessageSquareText, Phone, QrCode, Smartphone } from "lucide-react";

const lanes = [
  { icon: Phone, title: "Calling jobs", copy: "A number, a script, and a short note of what was said." },
  { icon: Smartphone, title: "App tasks", copy: "Install, reach the screen we name, send the shot." },
  { icon: MessageSquareText, title: "Reviews", copy: "Your own words on the listing, then the public link." },
  { icon: QrCode, title: "QR work", copy: "Download the sheet and prove it was printed or shown." },
];

export function Landing() {
  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-5">
        <p className="font-display text-3xl">Auric</p>
        <Link to="/login" className="inline-flex min-h-11 items-center rounded-full bg-ink px-4 text-sm text-paper">Sign in</Link>
      </header>
      <main className="mx-auto max-w-5xl px-5 pb-20">
        <p className="text-xs font-medium tracking-[0.18em] text-copper uppercase">Task desk</p>
        <h1 className="mt-3 max-w-xl font-display text-5xl leading-tight font-semibold md:text-6xl">Proof in. Rupees out.</h1>
        <p className="mt-4 max-w-lg text-base leading-relaxed text-muted">
          Calling shifts, app installs, reviews, and QR runs. Posted by the desk, checked by a person, then added to a wallet you can withdraw.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link to="/login" className="inline-flex min-h-11 items-center rounded-full bg-ink px-5 text-sm text-paper">Open an account</Link>
          <a href="#lanes" className="inline-flex min-h-11 items-center rounded-full border border-line bg-card px-5 text-sm">See the work</a>
        </div>
        <ol className="mt-14 grid gap-4 md:grid-cols-3">
          {[
            ["01", "Pick a live task", "Each card shows the pay, the deadline, and exactly what to send."],
            ["02", "Submit the proof", "A note, a link, or a screenshot. One submission per task."],
            ["03", "Get the credit", "When a reviewer approves it, the reward lands in available balance once."],
          ].map(([n, title, copy]) => (
            <li key={n} className="rounded-3xl border border-line bg-card p-5">
              <p className="font-display text-copper">{n}</p>
              <p className="mt-3 font-display text-2xl">{title}</p>
              <p className="mt-2 text-sm leading-relaxed text-muted">{copy}</p>
            </li>
          ))}
        </ol>
        <div id="lanes" className="mt-14 grid gap-4 md:grid-cols-2">
          {lanes.map((lane) => {
            const Icon = lane.icon;
            return (
              <article key={lane.title} className="flex gap-4 rounded-3xl border border-line bg-card p-5">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-paper text-ink"><Icon className="size-5" /></span>
                <div>
                  <h2 className="font-display text-2xl">{lane.title}</h2>
                  <p className="mt-1 text-sm leading-relaxed text-muted">{lane.copy}</p>
                </div>
              </article>
            );
          })}
        </div>
      </main>
    </div>
  );
}
