import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { Shell, useDesk } from "@/components/shell";
import { PageHead } from "@/components/ui";
import { RewardsSection } from "@/components/rewards-section";
import { errText, inr } from "@/lib/earn/format";
import { claimDailyReward, claimMonthlyReward, getRewardProgress } from "@/lib/play/api";

export const Route = createFileRoute("/rewards")({
  component: () => (
    <Shell>
      <RewardsPage />
    </Shell>
  ),
});

function RewardsPage() {
  const desk = useDesk();
  const queryClient = useQueryClient();
  const progress = useQuery({
    queryKey: ["rewards", desk.userId],
    queryFn: () => getRewardProgress(),
  });

  const p = progress.data;

  async function onClaimDaily(kind: "milestone_3" | "milestone_15" | "milestone_25" | "random") {
    try {
      const r = await claimDailyReward({ data: { kind } });
      toast.success(`Claimed ${inr(r.amountCents)}`);
      await queryClient.invalidateQueries({ queryKey: ["rewards"] });
      await queryClient.invalidateQueries({ queryKey: ["me"] });
    } catch (e) {
      toast.error(errText(e));
    }
  }

  async function onClaimMonthly() {
    try {
      const r = await claimMonthlyReward();
      toast.success(`Monthly reward ${inr(r.amountCents)}`);
      await queryClient.invalidateQueries({ queryKey: ["rewards"] });
      await queryClient.invalidateQueries({ queryKey: ["me"] });
    } catch (e) {
      toast.error(errText(e));
    }
  }

  return (
    <div>
      <PageHead
        kicker="Earn Rewards"
        title="Daily & Monthly Rewards"
        lede="Complete Live TDM matches to unlock milestone and monthly rewards. Only verified completed matches count."
      />
      {progress.isLoading ? (
        <p className="text-sm text-muted">Loading progress…</p>
      ) : (
        <RewardsSection
          dailyCompleted={p?.dailyCompleted ?? 0}
          monthlyCompleted={p?.monthlyCompleted ?? 0}
          claimedDaily3={p?.claimedDaily3}
          claimedDaily15={p?.claimedDaily15}
          claimedDaily25={p?.claimedDaily25}
          claimedDailyRandom={p?.claimedDailyRandom}
          claimedMonthly={p?.claimedMonthly}
          onClaimDaily={onClaimDaily}
          onClaimMonthly={onClaimMonthly}
        />
      )}
    </div>
  );
}
