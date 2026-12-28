import { useState } from "react";
import { Gift, Target, Trophy, Zap } from "lucide-react";

type DailyKind = "milestone_3" | "milestone_15" | "milestone_25" | "random";

/** Daily + Monthly rewards with two selectable options */
export function RewardsSection({
  dailyCompleted = 0,
  monthlyCompleted = 0,
  claimedDaily3 = false,
  claimedDaily15 = false,
  claimedDaily25 = false,
  claimedDailyRandom = false,
  claimedMonthly = false,
  onClaimDaily,
  onClaimMonthly,
}: {
  dailyCompleted?: number;
  monthlyCompleted?: number;
  claimedDaily3?: boolean;
  claimedDaily15?: boolean;
  claimedDaily25?: boolean;
  claimedDailyRandom?: boolean;
  claimedMonthly?: boolean;
  onClaimDaily?: (kind: DailyKind) => void | Promise<void>;
  onClaimMonthly?: () => void | Promise<void>;
}) {
  const [tab, setTab] = useState<"daily" | "monthly">("daily");
  const [busy, setBusy] = useState(false);

  const dailyMax = 25;
  const milestones = [
    { target: 3 as const, price: 10, label: "Complete 3 Live TDM Matches", icon: Target, kind: "milestone_3" as const, claimed: claimedDaily3 },
    { target: 15 as const, price: 30, label: "Complete 15 Live TDM Matches", icon: Zap, kind: "milestone_15" as const, claimed: claimedDaily15 },
    { target: 25 as const, price: 50, label: "Complete 25 Live TDM Matches", icon: Trophy, kind: "milestone_25" as const, claimed: claimedDaily25 },
  ];

  const monthlyTiers = [
    { range: "300–499 Matches", amount: "₹100–₹150", note: "Random" },
    { range: "500–699 Matches", amount: "₹200–₹300", note: "Random" },
    { range: "700–999 Matches", amount: "₹300", note: "Flat" },
    { range: "1000+ Matches", amount: "₹500", note: "Flat", highlight: true },
  ];

  const monthlyPct = Math.min((monthlyCompleted / 1000) * 100, 100);

  async function claimDaily(kind: DailyKind) {
    if (!onClaimDaily || busy) return;
    setBusy(true);
    try {
      await onClaimDaily(kind);
    } finally {
      setBusy(false);
    }
  }

  async function claimMonthly() {
    if (!onClaimMonthly || busy) return;
    setBusy(true);
    try {
      await onClaimMonthly();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => setTab("daily")}
          className={`flex flex-col items-center gap-2 rounded-2xl border px-4 py-4 transition ${
            tab === "daily"
              ? "border-yellow-400 bg-yellow-400/15 shadow-sm"
              : "border-line bg-card hover:border-ink/20"
          }`}
        >
          <span
            className={`grid h-11 w-11 place-items-center rounded-xl ${
              tab === "daily" ? "bg-yellow-400 text-ink" : "bg-[#0b1f3a] text-yellow-300"
            }`}
          >
            <Gift className="size-5" />
          </span>
          <span className="text-sm font-semibold">Daily Rewards</span>
          <span className="text-[11px] text-muted">{dailyCompleted}/25 matches</span>
        </button>

        <button
          type="button"
          onClick={() => setTab("monthly")}
          className={`flex flex-col items-center gap-2 rounded-2xl border px-4 py-4 transition ${
            tab === "monthly"
              ? "border-yellow-400 bg-yellow-400/15 shadow-sm"
              : "border-line bg-card hover:border-ink/20"
          }`}
        >
          <span
            className={`grid h-11 w-11 place-items-center rounded-xl ${
              tab === "monthly" ? "bg-yellow-400 text-ink" : "bg-[#0b1f3a] text-yellow-300"
            }`}
          >
            <Trophy className="size-5" />
          </span>
          <span className="text-sm font-semibold">Monthly Rewards</span>
          <span className="text-[11px] text-muted">{monthlyCompleted} matches</span>
        </button>
      </div>

      {tab === "daily" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-2xl border border-line bg-card px-4 py-3">
            <span className="text-sm text-muted">Today&apos;s Completed Matches</span>
            <span className="font-semibold tabular-nums text-[#0b1f3a]">
              {dailyCompleted}/{dailyMax}
            </span>
          </div>

          <div className="space-y-3">
            <p className="text-xs font-semibold tracking-[0.12em] text-muted uppercase">Match Milestone Rewards</p>
            {milestones.map((m) => {
              const pct = Math.min((dailyCompleted / m.target) * 100, 100);
              const done = dailyCompleted >= m.target;
              const Icon = m.icon;
              return (
                <div
                  key={m.target}
                  className={`flex items-center gap-3 rounded-2xl border bg-card p-3 transition ${
                    done ? "border-pine/40 bg-pine/5" : "border-line"
                  }`}
                >
                  <div
                    className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl ${
                      done ? "bg-pine text-paper" : "bg-[#0b1f3a] text-yellow-300"
                    }`}
                  >
                    <Icon className="size-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold leading-snug">{m.label}</p>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#0b1f3a] to-yellow-400 transition-all duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-base font-bold tabular-nums text-[#0b1f3a]">₹{m.price}</span>
                    {done ? (
                      <button
                        type="button"
                        disabled={busy || m.claimed || !onClaimDaily}
                        onClick={() => void claimDaily(m.kind)}
                        className="rounded-full bg-yellow-400 px-3 py-1 text-[11px] font-semibold text-ink disabled:opacity-45"
                      >
                        {m.claimed ? "Claimed" : "Claim"}
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-3 rounded-2xl border border-line bg-card p-4">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-yellow-400 text-[#0b1f3a]">
              <Gift className="size-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Daily Random Reward</p>
              <p className="mt-0.5 text-xs text-muted">Claim once per day after completing matches</p>
            </div>
            <button
              type="button"
              disabled={busy || dailyCompleted < 1 || claimedDailyRandom || !onClaimDaily}
              onClick={() => void claimDaily("random")}
              className="shrink-0 rounded-full bg-yellow-400 px-4 py-2 text-xs font-semibold text-ink shadow-sm transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {claimedDailyRandom ? "Claimed" : "Claim"}
            </button>
          </div>
        </div>
      )}

      {tab === "monthly" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-yellow-400/30 bg-yellow-400/10 px-4 py-2.5 text-center">
            <span className="text-xs font-bold tracking-[0.18em] text-[#0b1f3a] uppercase">Monthly Challenge</span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {monthlyTiers.map((t) => (
              <div
                key={t.range}
                className={`rounded-2xl border p-3.5 text-center ${
                  t.highlight ? "border-yellow-400/50 bg-yellow-400/10" : "border-line bg-card"
                }`}
              >
                <p className="text-[11px] font-medium text-muted">{t.range}</p>
                <p className="mt-1 text-lg font-bold tabular-nums text-[#0b1f3a]">{t.amount}</p>
                <p className="mt-0.5 text-[10px] font-semibold tracking-wide text-pine uppercase">{t.note}</p>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-line bg-card px-4 py-3">
            <div className="mb-2 flex items-center justify-between text-sm">
              <span className="text-muted">Your Monthly Matches</span>
              <span className="font-semibold tabular-nums text-[#0b1f3a]">{monthlyCompleted}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-line">
              <div
                className="h-full rounded-full bg-gradient-to-r from-yellow-400 to-amber-500 transition-all duration-500"
                style={{ width: `${monthlyPct}%` }}
              />
            </div>
          </div>

          <button
            type="button"
            disabled={busy || monthlyCompleted < 300 || claimedMonthly || !onClaimMonthly}
            onClick={() => void claimMonthly()}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#0b1f3a] px-4 text-sm font-semibold text-white shadow-sm transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Trophy className="size-4" />
            {claimedMonthly ? "Claimed this month" : "Claim Monthly Reward"}
          </button>

          <div className="rounded-2xl border border-dashed border-line bg-card/60 px-4 py-3">
            <p className="text-xs font-semibold text-muted">Backend rules</p>
            <ul className="mt-2 space-y-1 text-xs leading-relaxed text-muted">
              <li>• 300–499: ₹100–₹150 random · 500–699: ₹200–₹300 random</li>
              <li>• 700–999: flat ₹300 · 1000+: flat ₹500</li>
              <li>• Claim once per month · Only verified completed Live TDM</li>
              <li>• Counter resets on the 1st of every month</li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
