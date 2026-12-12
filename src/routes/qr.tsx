import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { TaskBoard } from "@/components/task-board";

export const Route = createFileRoute("/qr")({
  component: () => (
    <Shell>
      <TaskBoard category="qr" />
    </Shell>
  ),
});
