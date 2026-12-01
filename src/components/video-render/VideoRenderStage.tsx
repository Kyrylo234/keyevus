import { CircleAlert, CloudRain, Gavel, HeartPulse, Siren, Swords, TrainFront, TrendingUp, UsersRound, Wallet, Zap } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Globe, { type GlobeMethods } from "react-globe.gl";

import earthTexture from "@/assets/video-earth.jpg";
import { getSelectedCountryHighlight } from "@/lib/country-highlights";
import { getHotspotIntensity } from "@/lib/news-analysis";
import type { AnalyzedNewsEvent } from "@/types/news";
import {
  buildTimeline,
  captionCues,
  timedCaptions,
  type TimedCaption,
  type WordTiming,
  interpolateCamera,
  validatePlan,
} from "../../../video-pipeline/src/plan.mjs";
import { visualAt, visualStart, type ShotIcon, type Visual } from "../../../video-pipeline/src/visuals.mjs";
import { storyRoute, videoMotion, ROUTE_DRAW_SECONDS } from "../../../video-pipeline/src/video-motion.mjs";
import "./video-render.css";

const SHOT_ICONS = {
  warning: CircleAlert,
  danger: Siren,
  escalation: TrendingUp,
  conflict: Swords,
  health: HeartPulse,
  weather: CloudRain,
  energy: Zap,
  economy: Wallet,
  decision: Gavel,
  people: UsersRound,
  transport: TrainFront,
} as const;

function VideoBrand() {
  return (
    <span className="video-stage__brand">
      <span className="video-stage__brand-mark" aria-hidden="true" />
      <span className="video-stage__brand-name">KEYEVUS</span>
    </span>
  );
}

interface VideoScene {
  id: string;
  kind: "intro" | "story" | "outro";
  headline?: string;
  sources?: { publisher: string }[];
  narration: string;
  severity?: number;
  visuals?: Visual[];
  motionCues?: { at: number; word?: number; icon: ShotIcon }[];
  portrait?: Extract<Visual, { asset: string }>;
  location?: { label: string; lat: number; lon: number };
  noLocation?: boolean;
  camera: { mode: "overview" | "focus"; zoom?: "global" | "regional" };
}

interface VideoPlan {
  asOfUtc: string;
  testOnly?: boolean;
  scenes: VideoScene[];
}

declare global {
  interface Window {
    __SITREP_VIDEO__?: {
      isReady(): boolean;
      loadPlan(plan: unknown, sceneDurations: number[], wordTimings?: (WordTiming[] | null)[]): Promise<void>;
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
  const [caption, setCaption] = useState<TimedCaption>();
  const [wordTimings, setWordTimings] = useState<(WordTiming[] | null)[]>([]);
  const [route, setRoute] = useState<{ points: number[][] }[]>([]);
  const [clipFrame, setClipFrame] = useState(0);
  const [visual, setVisual] = useState<Visual>();
  const [motionCue, setMotionCue] = useState<{ icon: ShotIcon; age: number }>();
  const [portraitVisible, setPortraitVisible] = useState(false);
  const [captionVisible, setCaptionVisible] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [motion, setMotion] = useState(() => videoMotion(0, 0, 1));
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
      const displayCues = timedCaptions(scene.narration, starts[index]!, durations[index]!, wordTimings[index]);
      const cue = displayCues.find((item) => time >= item.start && time < item.end);
      const cuesWithKind = scene.motionCues?.map((cue) => ({ ...cue, kind: "globe" as const }));
      const activeCue = visualAt(cuesWithKind, cues, time, wordTimings[index]);
      const cueStart = activeCue && visualStart(activeCue, cues, wordTimings[index]);
      const cueAge = cueStart === undefined ? Infinity : time - cueStart;
      setMotionCue(activeCue?.icon && cueAge < 1.05 ? { icon: activeCue.icon, age: cueAge } : undefined);
      const portraitStart = scene.portrait && visualStart(scene.portrait, cues, wordTimings[index]);
      setPortraitVisible(portraitStart !== undefined && time >= portraitStart);
      const activeVisual = visualAt(scene.visuals, cues, time, wordTimings[index]);
      const sceneStart = starts[index]!;
      const shotStart = activeVisual ? visualStart(activeVisual, cues, wordTimings[index]) ?? sceneStart : sceneStart;
      const sceneTime = time - sceneStart;
      const prior = plan.scenes[index - 1];
      const mapShot = !activeVisual || activeVisual.kind === "globe";
      const points = mapShot && prior?.kind === "story" && scene.kind === "story"
        ? storyRoute(prior.location, scene.location, sceneTime) : [];
      setRoute(points.length ? [{ points }] : []);
      const pulseTime = points.length ? Math.max(0, sceneTime - ROUTE_DRAW_SECONDS) : sceneTime;
      const currentMotion = videoMotion(pulseTime, time - shotStart, durations[index]!);
      setMotion(currentMotion);
      if (activeVisual?.kind === "clip") setClipFrame(Math.max(0, Math.floor((time - shotStart) * 15)));
      setSceneIndex(index);
      setVisual(activeVisual);
      setCaption(cue);
      setCaptionVisible(time < starts[index]! + durations[index]! - 0.25);
      setElapsed(time);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      if ((activeVisual?.kind === "image" || activeVisual?.kind === "clip")) {
        await Promise.all(Array.from(
          document.querySelectorAll<HTMLImageElement>(".video-stage__visual img"),
          (image) => image.decode(),
        ));
      }
    },
    [plan, durations, wordTimings],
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
      loadPlan: async (input, sceneDurations, timings = []) => {
        const validated = validatePlan(input, { allowTestFixture: true }) as VideoPlan;
        if (
          sceneDurations.length !== validated.scenes.length ||
          sceneDurations.some((value) => !Number.isFinite(value) || value <= 0)
        )
          throw new Error("Scene audio durations must match the plan and be positive.");
        setPlan(structuredClone(validated));
        setDurations([...sceneDurations]);
        setWordTimings(timings);
        setRoute([]);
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
  const isOpeningVisual = sceneIndex === 0 && scene?.kind === "intro" &&
    visual?.at === 1 && (visual.word ?? 1) === 1;
  const companion = visual?.kind === "image" ? visual.companion : undefined;
  const crop = visual?.kind === "image" ? visual.crop : undefined;
  const graph = visual?.kind === "card" ? visual.graph : undefined;
  const graphMax = Math.max(0, ...(graph?.bars.map(({ value }) => value) ?? [])) || 1;
  const graphProgress = isOpeningVisual ? 1 : motion.detailReveal;
  const visualReveal = isOpeningVisual ? 1 : motion.reveal;
  const icon = motionCue?.icon ?? visual?.icon;
  const CueIcon = icon ? SHOT_ICONS[icon] : undefined;
  const cueProgress = motionCue ? Math.min(1, motionCue.age / 0.18) : 1;
  const cueOpacity = motionCue
    ? Math.min(cueProgress, (1.05 - motionCue.age) / 0.2) : visualReveal;
  const currentStoryId = scene?.kind === "story" ? scene.id : null;
  const countryHighlights = useMemo(
    () => getSelectedCountryHighlight(events, currentStoryId),
    [events, currentStoryId],
  );
  const briefingDate = plan ? new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London",
  }).format(new Date(plan.asOfUtc)) : undefined;

  return (
    <main
      className="video-stage"
      data-render-ready={ready ? "true" : "false"}
      data-route-active={route.length > 0 ? "true" : undefined}
      data-scene-id={scene?.id ?? ""}
      data-scene-kind={scene?.kind}
      data-highlighted-country={countryHighlights[0]?.id}
      data-time={elapsed.toFixed(3)}
    >
      <header className="video-stage__header">
        <VideoBrand />
        {plan && <time className="video-stage__date" dateTime={plan.asOfUtc}>{briefingDate}</time>}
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
          polygonsData={countryHighlights}
          polygonGeoJsonGeometry="geometry"
          polygonCapColor={() => `rgba(115, 165, 187, ${0.34 * motion.country})`}
          polygonStrokeColor={() => `rgba(167, 196, 206, ${motion.country})`}
          polygonSideColor={() => ""}
          polygonAltitude={0.0025}
          polygonCapCurvatureResolution={1.5}
          polygonsTransitionDuration={0}
          pathsData={route}
          pathPoints="points"
          pathPointLat={(point) => point[0]}
          pathPointLng={(point) => point[1]}
          pathPointAlt={(point) => point[2]}
          pathColor={() => "#ef5d4a"}
          pathStroke={4}
          pathTransitionDuration={0}
          pointsData={events}
          pointLat={(item) => (item as AnalyzedNewsEvent).location.latitude}
          pointLng={(item) => (item as AnalyzedNewsEvent).location.longitude}
          pointColor={(item) =>
            (item as AnalyzedNewsEvent).id === scene?.id ? "#ef5d4a" : "#a7c4ce"
          }
          pointAltitude={(item) => 0.004 + getHotspotIntensity(item as AnalyzedNewsEvent) * 0.006}
          pointRadius={(item) => ((item as AnalyzedNewsEvent).id === scene?.id ? 0.62 * (visual?.kind === "card" || visual?.kind === "image" || visual?.kind === "clip" ? 1 : motion.pulse) : 0.28)}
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
            <div className="video-stage__story-meta">
              {scene.sources?.[0] && <span className="video-stage__publisher">{scene.sources[0].publisher}</span>}
              {scene.location && <span className="video-stage__location">{scene.location.label}</span>}
            </div>
            <h1 className="video-stage__headline">{scene.headline}</h1>
          </div>
        )}
        {portraitVisible && scene?.portrait && (
          <figure className="video-stage__portrait">
            <img src={`/__sitrep_video_asset__/${scene.portrait.asset}`} alt="" />
            <figcaption>
              <span className="video-stage__media-label">{scene.portrait.label}</span>
              <span className="video-stage__media-credit">{scene.portrait.credit} · {scene.portrait.license}</span>
            </figcaption>
          </figure>
        )}
        {(visual?.kind === "image" || visual?.kind === "clip") && (
          <figure className="video-stage__visual video-stage__visual--image" style={{ opacity: visualReveal, transform: `translateY(${12 * (1 - visualReveal)}px)` }}>
            <div className="video-stage__media-frame" data-paired={companion ? "" : undefined} data-crop={crop}>
              <img src={`/__sitrep_video_asset__/${visual.asset}${visual.kind === "clip" ? `?frame=${clipFrame}` : ""}`}
                alt={visual.label} style={{ transform: `scale(${visual.kind === "clip" || companion ? 1 : crop ? 1.32 : motion.imageScale})` }} />
              {companion && <img src={`/__sitrep_video_asset__/${companion.asset}`} alt={companion.label} />}
              {visual.fact && (
                <span className="video-stage__media-fact" style={{
                  opacity: visualReveal,
                  transform: `translateY(${10 * (1 - visualReveal)}px)`,
                }}>{visual.fact}</span>
              )}
            </div>
            <figcaption data-paired={companion ? "" : undefined}>
              {[visual, ...(companion ? [companion] : [])].map((photo) => (
                <span className="video-stage__media-caption" key={photo.asset}>
                  <span className="video-stage__media-label">{photo.label}</span>
                  <span className="video-stage__media-credit">{photo.credit} · {photo.license}</span>
                </span>
              ))}
            </figcaption>
          </figure>
        )}
        {visual?.kind === "card" && (
          <div className="video-stage__visual video-stage__visual--card" data-card-layout={visual.layout} data-graph={graph ? "" : undefined}
            style={{ opacity: visualReveal, transform: `translateY(${14 * (1 - visualReveal)}px)` }}>
            <span>{visual.label}</span>
            {graph && (
              <dl className="video-stage__graph" aria-label={graph.unit}>
                {graph.bars.map(({ label, value, prefix, suffix }) => {
                  const finalValue = value.toLocaleString("en-GB", { maximumFractionDigits: 12 });
                  const shownValue = graph.bars.length === 1 && value >= 10 && graphProgress < 1
                    ? Math.floor(value * graphProgress).toLocaleString("en-GB")
                    : finalValue;
                  return (
                    <div key={label} className="video-stage__graph-row">
                      <dt>{label}</dt>
                      <dd aria-label={`${prefix ?? ""}${finalValue}${suffix ?? ""} ${graph.unit}`}>
                        <strong aria-hidden="true">{prefix}{shownValue}{suffix}</strong>
                        <small aria-hidden="true">{graph.unit}</small>
                      </dd>
                      {graph.bars.length > 1 && (
                        <div className="video-stage__graph-track" aria-hidden="true">
                          <div style={{ transform: `scaleX(${value / graphMax * graphProgress})` }} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </dl>
            )}
            {visual.detail && (
              <span className="video-stage__card-detail" style={visual.layout ? {
                opacity: motion.detailReveal, transform: `translateY(${8 * (1 - motion.detailReveal)}px)`,
              } : undefined}>{visual.detail}</span>
            )}
          </div>
        )}
        {scene?.kind === "outro" && visual?.kind !== "card" && visual?.kind !== "image" && visual?.kind !== "clip" && (
          <div className="video-stage__wordmark" style={{ opacity: motion.finish }}><VideoBrand /></div>
        )}
        {CueIcon && (
          <span className="video-stage__shot-icon" data-shot-icon={icon}
            aria-hidden="true" style={{ opacity: cueOpacity, transform: `translateY(${8 * (1 - cueProgress)}px) scale(${0.88 + 0.12 * cueProgress})` }}>
            <CueIcon strokeWidth={1.9} />
          </span>
        )}
        {captionVisible && caption && (
          <div className="video-stage__caption-wrap">
            <p className="video-stage__caption">{caption.words
              ? caption.words.map((word, index) => (
                <span key={index}>
                  {index > 0 ? " " : ""}
                  <span className={word.start !== null && word.end !== null &&
                    word.start <= elapsed && elapsed < word.end ? "video-stage__active-word" : undefined}>{word.text}</span>
                </span>
              ))
              : caption.text}</p>
          </div>
        )}
      </section>
      <span className="video-stage__map-credit">Earth imagery · NASA / GSFC</span>
      <div className="video-stage__frame" />
    </main>
  );
}
