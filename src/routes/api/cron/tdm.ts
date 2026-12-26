import { createFileRoute } from "@tanstack/react-router";
import { getSql } from "@/lib/db";

export const Route = createFileRoute("/api/cron/tdm")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const secret = process.env.CRON_SECRET;
        if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
          return new Response("Unauthorized", { status: 401 });
        }
        const sql = await getSql();
        const rows = await sql<{ n: number }>`select tdm_resolve_timeouts() as n`;
        return Response.json({ settled: Number(rows[0]?.n ?? 0) });
      },
    },
  },
});