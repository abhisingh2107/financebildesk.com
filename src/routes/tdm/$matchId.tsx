import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { TdmMatch } from "@/components/tdm-match";

export const Route = createFileRoute("/tdm/$matchId")({
  component: MatchRoute,
});

function MatchRoute() {
  const { matchId } = Route.useParams();
  return (
    <Shell>
      <TdmMatch matchId={matchId} />
    </Shell>
  );
}
