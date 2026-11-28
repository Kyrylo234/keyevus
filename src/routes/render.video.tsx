import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { Suspense, lazy } from "react";

const VideoRenderStage = lazy(() => import("@/components/video-render/VideoRenderStage"));

export const Route = createFileRoute("/render/video")({
  head: () => ({ meta: [{ title: "Video render stage — keyevus" }] }),
  component: VideoRenderRoute,
});

function VideoRenderRoute() {
  return (
    <ClientOnly fallback={<div className="video-stage-loading" />}>
      <Suspense fallback={<div className="video-stage-loading" />}>
        <VideoRenderStage />
      </Suspense>
    </ClientOnly>
  );
}
