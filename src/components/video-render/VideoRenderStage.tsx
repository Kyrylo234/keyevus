import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Globe, { type GlobeMethods } from "react-globe.gl";

import earthTexture from "@/assets/earth-dark.jpg";
import { getHotspotIntensity } from "@/lib/news-analysis";
import type { AnalyzedNewsEvent } from "@/types/news";
import {
  buildTimeline,
  captionCues,
  interpolateCamera,
  validatePlan,
} from "../../../video-pipeline/src/plan.mjs";
import { visualAt, type Visual } from "../../../video-pipeline/src/visuals.mjs";
import "./video-render.css";

interface VideoScene {
  id: string;
  kind: "intro" | "story" | "outro";
  headline?: string;
  narration: string;
  severity?: number;
  visuals?: Visual[];
  location?: { label: string; lat: number; lon: number };
  noLocation?: boolean;
  camera: { mode: "overview" | "focus"; zoom?: "global" | "regional" };
}

interface VideoPlan {
  title: string;
  testOnly?: boolean;
  scenes: VideoScene[];
}

declare global {
  interface Window {
    __SITREP_VIDEO__?: {
      isReady(): boolean;
      loadPlan(plan: unknown, sceneDurations: number[]): Promise<void>;
      renderAt(seconds: number): Promise<void>;
      getPointOfView(): { lat: number; lng: number; altitude: number } | null;
    };
  }
}

const OVERVIEW = { lat: 24, lng: 28, altitude: 2.85 };
const FOCUS_ALTITUDE = 2.38;
const CAMERA_TRANSITION_SECONDS = 1.6;

function sceneEvents(plan: VideoPlan): AnalyzedNewsEvent[] {
  return plan.scenes.flatMap((scene) => {
    if (scene.kind !== "story" || !scene.location) return [];
    return [
      {
        id: scene.id,
        location: {
          name: scene.location.label,
          country: scene.location.label,
          latitude: scene.location.lat,
          longitude: scene.location.lon,
        },
        category: "Society" as const,
        sentiment: 0,
        severity: scene.severity ?? 0.5,
        occurredAt: new Date(0).toISOString(),
        articles: [
          {
            id: scene.id,
            title: scene.headline ?? scene.location.label,
            source: "Video plan",
            publishedAt: new Date(0).toISOString(),
            isDemo: true,
          },
        ],
        articleCount: 1,
        isDemo: true,
      },
    ];
  });
}

function cameraFor(scene: VideoScene) {
  if (scene.kind !== "story" || scene.camera.mode !== "focus" || !scene.location) return OVERVIEW;
  return {
    lat: scene.location.lat,
    lng: scene.location.lon,
    altitude: scene.camera.zoom === "regional" ? FOCUS_ALTITUDE : OVERVIEW.altitude,
  };
}

export default function VideoRenderStage() {
  const globeRef = useRef<GlobeMethods | undefined>(undefined);
  const [globeReady, setGlobeReady] = useState(false);
  const [ready, setReady] = useState(false);
  const [plan, setPlan] = useState<VideoPlan | null>(null);
  const [durations, setDurations] = useState<number[]>([]);
  const [sceneIndex, setSceneIndex] = useState(0);
  const [caption, setCaption] = useState("");
  const [visual, setVisual] = useState<Visual>();
  const [captionVisible, setCaptionVisible] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const events = useMemo(() => (plan ? sceneEvents(plan) : []), [plan]);

  const renderAt = useCallback(
    async (seconds: number) => {
      if (!plan || !globeRef.current || durations.length !== plan.scenes.length)
        throw new Error("The globe and frozen render plan must be ready before rendering a frame.");
      const { starts, totalDuration } = buildTimeline(durations);
      const time = Math.min(Math.max(0, seconds), Math.max(0, totalDuration - 0.000001));
      let index = starts.findIndex((start, i) => time < start + durations[i]!);
      if (index < 0) index = starts.length - 1;
      const scene = plan.scenes[index]!;
      const currentCamera = cameraFor(scene);
      let pov = currentCamera;
      if (index > 0) {
        const previousCamera = cameraFor(plan.scenes[index - 1]!);
        const transitionProgress = (time - starts[index]!) / CAMERA_TRANSITION_SECONDS;
        pov = interpolateCamera(previousCamera, currentCamera, transitionProgress);
      }
      globeRef.current.pointOfView(pov, 0);

      const cues = captionCues(scene.narration, starts[index]!, durations[index]!);
      const cue = cues.find((item) => time >= item.start && time < item.end) ?? cues.at(-1);
      const activeVisual = visualAt(scene.visuals, cues, time);
      setSceneIndex(index);
      setVisual(activeVisual);
      setCaption(cue?.text ?? "");
      setCaptionVisible(time < starts[index]! + durations[index]! - 0.25);
      setElapsed(time);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      if (activeVisual?.kind === "image") {
        await document.querySelector<HTMLImageElement>(".video-stage__visual img")?.decode();
      }
    },
    [plan, durations],
  );

  useEffect(() => {
    if (!globeReady) return;
    let cancelled = false;
    void document.fonts.ready.then(() => {
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [globeReady]);

  useEffect(() => {
    if (!ready) return;
    const api: NonNullable<Window["__SITREP_VIDEO__"]> = {
      isReady: () => ready,
      loadPlan: async (input, sceneDurations) => {
        const validated = validatePlan(input, { allowTestFixture: true }) as VideoPlan;
        if (
          sceneDurations.length !== validated.scenes.length ||
          sceneDurations.some((value) => !Number.isFinite(value) || value <= 0)
        )
          throw new Error("Scene audio durations must match the plan and be positive.");
        setPlan(structuredClone(validated));
        setDurations([...sceneDurations]);
        setElapsed(0);
        setVisual(undefined);
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
      },
      renderAt,
      getPointOfView: () => globeRef.current?.pointOfView() ?? null,
    };
    window.__SITREP_VIDEO__ = api;
    return () => {
      delete window.__SITREP_VIDEO__;
    };
  }, [ready, renderAt]);

  useEffect(() => {
    if (plan && durations.length && globeRef.current) globeRef.current.pointOfView(OVERVIEW, 0);
  }, [plan, durations]);

  const scene = plan?.scenes[sceneIndex];
  const totalDuration = durations.reduce((sum, duration) => sum + duration, 0);

  return (
    <main
      className="video-stage"
      data-render-ready={ready ? "true" : "false"}
      data-scene-id={scene?.id ?? ""}
      data-time={elapsed.toFixed(3)}
    >
      <header className="video-stage__header">
        <span className="video-stage__brand">keyevus</span>
        <span className="video-stage__eyebrow">Global briefing</span>
      </header>
      <section className="video-stage__globe" aria-label="Cinematic news globe">
        <Globe
          ref={globeRef}
          width={1080}
          height={1510}
          globeImageUrl={earthTexture}
          backgroundColor="rgba(0,0,0,0)"
          showAtmosphere
          atmosphereColor="#73a5bb"
          atmosphereAltitude={0.12}
          showGraticules
          pointsData={events}
          pointLat={(item) => (item as AnalyzedNewsEvent).location.latitude}
          pointLng={(item) => (item as AnalyzedNewsEvent).location.longitude}
          pointColor={(item) =>
            (item as AnalyzedNewsEvent).id === scene?.id ? "#ef5d4a" : "#a7c4ce"
          }
          pointAltitude={(item) => 0.004 + getHotspotIntensity(item as AnalyzedNewsEvent) * 0.006}
          pointRadius={(item) => ((item as AnalyzedNewsEvent).id === scene?.id ? 0.62 : 0.28)}
          pointResolution={20}
          pointsTransitionDuration={0}
          onGlobeReady={() => {
            const controls = globeRef.current?.controls();
            if (controls) {
              controls.autoRotate = false;
              controls.enableDamping = false;
              controls.enablePan = false;
              controls.enabled = false;
            }
            globeRef.current?.pointOfView(OVERVIEW, 0);
            setGlobeReady(true);
          }}
        />
        {scene?.headline && (
          <div className="video-stage__story">
            <div className="video-stage__rule" />
            <p className="video-stage__location">{scene.location?.label ?? "World update"}</p>
            <h1 className="video-stage__headline">{scene.headline}</h1>
          </div>
        )}
        {visual?.kind === "image" && (
          <figure className="video-stage__visual video-stage__visual--image">
            <img src={`/__sitrep_video_asset__/${visual.asset}`} alt={visual.label} />
            <figcaption>
              <strong>{visual.label}</strong>
              <span>{visual.credit} · {visual.license}</span>
            </figcaption>
          </figure>
        )}
        {visual?.kind === "card" && (
          <div className="video-stage__visual video-stage__visual--card">{visual.label}</div>
        )}
        {captionVisible && caption && (
          <div className="video-stage__caption-wrap">
            <p className="video-stage__caption">{caption}</p>
          </div>
        )}
      </section>
      <footer className="video-stage__footer">
        <span>{plan?.title ?? "Preparing local render"}</span>
        <span>
          {plan ? `${elapsed.toFixed(1)} / ${totalDuration.toFixed(1)} sec` : "Waiting for plan"}
        </span>
      </footer>
      <div className="video-stage__frame" />
    </main>
  );
}
