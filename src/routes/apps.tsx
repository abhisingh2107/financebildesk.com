import { createFileRoute, Navigate } from "@tanstack/react-router";

export const Route = createFileRoute("/apps")({
  component: () => <Navigate to="/work" />,
});
