import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { TaskBoard } from "@/components/task-board";

export const Route = createFileRoute("/work/")({
  component: () => (
    <Shell>
      <TaskBoard category="all" />
    </Shell>
  ),
});
