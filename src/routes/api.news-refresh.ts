import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "node:crypto";

export const Route = createFileRoute("/api/news-refresh")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env["NEWS_REFRESH_SECRET"];
        const headers = { "Cache-Control": "no-store" };
        if (!secret) return Response.json({ error: "Scheduled refresh is not configured." }, { status: 503, headers });

        const expected = Buffer.from(`Bearer ${secret}`);
        const supplied = Buffer.from(request.headers.get("Authorization") ?? "");
        if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied))
          return Response.json({ error: "Unauthorized" }, { status: 401, headers });

        const { fetchPublisherNews } = await import("@/lib/publisher-news.server");
        const result = await fetchPublisherNews({ requireArchive: true });
        if (result.error || !result.snapshot)
          return Response.json({ error: result.error ?? "No publisher snapshot available." }, { status: 503, headers });
        return Response.json({
          snapshotAt: result.snapshot.fetchedAt,
          publisherErrors: result.snapshot.errors,
        }, { headers });
      },
    },
  },
});
