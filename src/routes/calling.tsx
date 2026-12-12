import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { TaskBoard } from "@/components/task-board";

export const Route = createFileRoute("/calling")({
  component: () => (
    <Shell>
      <TaskBoard category="calling" />
    </Shell>
  ),
});
