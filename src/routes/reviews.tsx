import { createFileRoute, Navigate } from "@tanstack/react-router";

export const Route = createFileRoute("/reviews")({
  component: () => <Navigate to="/work" />,
});
