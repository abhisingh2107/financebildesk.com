import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Dashboard } from "@/components/dashboard";
import { Landing } from "@/components/landing";
import { BootScreen, Shell } from "@/components/shell";
import { useCurrentUserState } from "@/lib/auth/use-current-user";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  const [mounted, setMounted] = useState(false);
  const { user, isPending } = useCurrentUserState();
  useEffect(() => setMounted(true), []);
  if (!mounted || isPending) return <BootScreen />;
  if (!user) return <Landing />;
  return (
    <Shell>
      <Dashboard />
    </Shell>
  );
}
