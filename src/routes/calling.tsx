import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/calling")({
  beforeLoad: () => {
    throw redirect({ to: "/work" });
  },
});
