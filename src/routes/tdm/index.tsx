import { createFileRoute } from "@tanstack/react-router";
import { BgmiGate } from "@/components/bgmi-gate";
import { Shell } from "@/components/shell";
import { TdmLobby } from "@/components/tdm-lobby";

export const Route = createFileRoute("/tdm/")({
  component: () => (
    <Shell>
      <BgmiGate>
        <TdmLobby />
      </BgmiGate>
    </Shell>
  ),
});
