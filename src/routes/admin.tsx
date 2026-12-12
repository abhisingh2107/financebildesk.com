import { createFileRoute, Outlet } from "@tanstack/react-router";
import { Shell } from "@/components/shell";

export const Route = createFileRoute("/admin")({
  component: () => (
    <Shell admin>
      <Outlet />
    </Shell>
  ),
});
