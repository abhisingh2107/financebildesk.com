import { createFileRoute, Navigate } from "@tanstack/react-router";

export const Route = createFileRoute("/calling")({
  component: () => <Navigate to="/work" />,
});
