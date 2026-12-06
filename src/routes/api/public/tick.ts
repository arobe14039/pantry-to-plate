import { createFileRoute } from "@tanstack/react-router";
import { reminderTick } from "@/lib/app.server";

// Called by the add-on's run.sh loop with the shared TICK_SECRET.
export const Route = createFileRoute("/api/public/tick")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env["TICK_SECRET"];
        if (!secret || request.headers.get("x-tick-secret") !== secret) {
          return new Response("forbidden", { status: 403 });
        }
        return Response.json({ reminder: await reminderTick() });
      },
    },
  },
});
