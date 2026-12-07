import { createElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Globe, { type GlobeMethods } from "react-globe.gl";
import { MeshPhongMaterial } from "three";
import { Globe2, LocateFixed, MousePointer2 } from "lucide-react";

import earthTexture from "@/assets/earth-dark.jpg";
import satelliteTexture from "@/assets/video-earth.jpg";
import { getPrimaryArticle } from "@/data/demoNews";
import { selectGlobeMarkers } from "@/lib/globe-markers";
import { getSelectedCountryHighlight } from "@/lib/country-highlights";
import { getHotspotIntensity, getSentiment } from "@/lib/news-analysis";
import { useHotspotFocus } from "@/hooks/use-hotspot-focus";
import { useIdleHotAreaTour } from "@/hooks/use-idle-hot-area-tour";
import { isHotspotPointerEvent, selectHotspotOnPointerUp, shouldIgnoreGlobeClick } from "@/lib/globe-interaction";
import { nextHotArea, rankHotAreas, rankVeryHotAreas } from "@/lib/hot-area-navigation";
import type { AnalyzedNewsEvent } from "@/types/news";

interface WorldGlobeProps {
  satelliteView: boolean;
  events: AnalyzedNewsEvent[];
  sourceEvents: AnalyzedNewsEvent[];
  selectedEventId: string | null;
  autoRotate: boolean;
  resetToken: number;
  newsVersion: string | null;
  onSelect: (eventId: string) => void;
  onClose: () => void;
  onViewAltitude: (altitude: number) => void;
}

interface GlobePalette {
  positive: string;
  neutral: string;
  negative: string;
  atmosphere: string;
  transparent: string;
}

function readPalette(): GlobePalette {
  const styles = getComputedStyle(document.documentElement);
  return {
    positive: styles.getPropertyValue("--sentiment-positive-rgb").trim(),
    neutral: styles.getPropertyValue("--sentiment-neutral-rgb").trim(),
    negative: styles.getPropertyValue("--sentiment-negative-rgb").trim(),
    atmosphere: styles.getPropertyValue("--atmosphere-rgb").trim(),
    transparent: styles.getPropertyValue("--transparent-rgb").trim(),
  };
}

function cssChannels(value: string) {
  return value.trim().split(/\s+/).join(", ");
}

const markerLatitude = (item: object) => (item as AnalyzedNewsEvent).location.latitude;
const markerLongitude = (item: object) => (item as AnalyzedNewsEvent).location.longitude;
const markerAltitude = (item: object) => 0.003 + getHotspotIntensity(item as AnalyzedNewsEvent) * 0.006;
const markerRadius = (item: object) => 0.2 + getHotspotIntensity(item as AnalyzedNewsEvent) * 0.62;
const transparentPolygonSide = () => "";

function browserSupportsWebGL() {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

export function GlobeLoading() {
  return (
    <div className="flex h-full min-h-[420px] w-full flex-col items-center justify-center gap-5 text-center">
      <div className="relative flex size-28 items-center justify-center rounded-full border border-signal/20 bg-signal/5">
        <div className="absolute inset-2 animate-pulse-soft rounded-full border border-signal/20" />
        <Globe2 className="size-10 text-signal" aria-hidden="true" />
      </div>
      <div>
        <p className="font-system text-[10px] uppercase tracking-[0.22em] text-signal">Initialising orbit view</p>
        <p className="mt-2 text-sm text-muted-foreground">Preparing the news globe…</p>
      </div>
    </div>
  );
}

export default function WorldGlobe({
  satelliteView,
  events,
  sourceEvents,
  selectedEventId,
  autoRotate,
  resetToken,
  newsVersion,
  onSelect,
  onClose,
  onViewAltitude,
}: WorldGlobeProps) {
  const satelliteGrade = useRef({ value: 0 });
  const globeMaterial = useMemo(() => {
    const material = new MeshPhongMaterial();
    material.onBeforeCompile = (shader) => {
      shader.uniforms["satelliteGrade"] = satelliteGrade.current;
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float satelliteGrade;")
        .replace("#include <map_fragment>", `
          #include <map_fragment>
          float earthLuminance = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          vec3 mutedEarth = mix(vec3(earthLuminance), diffuseColor.rgb, 0.45);
          mutedEarth *= vec3(0.29, 0.34, 0.39);
          diffuseColor.rgb = mix(diffuseColor.rgb, mutedEarth, satelliteGrade);
        `);
    };
    return material;
  }, []);
  useEffect(() => {
    satelliteGrade.current.value = satelliteView ? 1 : 0;
  }, [satelliteView]);
  useEffect(() => () => globeMaterial.dispose(), [globeMaterial]);

  const containerRef = useRef<HTMLDivElement>(null);
  const globeRef = useRef<GlobeMethods | undefined>(undefined);
  const lastHotspotPressAt = useRef(-Infinity);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [webGLSupported, setWebGLSupported] = useState<boolean | null>(null);
  const [globeReady, setGlobeReady] = useState(false);
  const [palette, setPalette] = useState<GlobePalette>(() => readPalette());
  const markers = useMemo(() => selectGlobeMarkers(events, selectedEventId), [events, selectedEventId]);
  const focusedHotspot = useHotspotFocus(sourceEvents, markers, autoRotate, selectedEventId, resetToken, newsVersion);
  const countryHighlights = useMemo(() => getSelectedCountryHighlight(markers, selectedEventId), [markers, selectedEventId]);
  const hotAreas = useMemo(() => rankHotAreas(markers), [markers]);
  const veryHotAreas = useMemo(() => rankVeryHotAreas(markers), [markers]);
  const { area: touredHotArea } = useIdleHotAreaTour(
    veryHotAreas,
    globeReady && autoRotate && !selectedEventId && !focusedHotspot
      && !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const navigatingHotAreas = hotAreas.some((event) => event.id === selectedEventId);

  const moveToNextHotArea = () => {
    const target = nextHotArea(hotAreas, selectedEventId);
    if (target) onSelect(target.id);
  };

  useEffect(() => {
    const syncPalette = () => {
      const next = readPalette();
      setPalette(current =>
        (Object.keys(next) as (keyof GlobePalette)[]).every(key => current[key] === next[key])
          ? current : next,
      );
    };
    // CSS updates do not remount the WebGL renderer; refresh its cached channels.
    const observer = new MutationObserver(syncPalette);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true, attributes: true });
    observer.observe(document.documentElement, { attributes: true });
    document.head.addEventListener("load", syncPalette, true);
    window.addEventListener("focus", syncPalette);
    syncPalette();
    return () => {
      observer.disconnect();
      document.head.removeEventListener("load", syncPalette, true);
      window.removeEventListener("focus", syncPalette);
    };
  }, []);

  useEffect(() => {
    setWebGLSupported(browserSupportsWebGL());
    const container = containerRef.current;
    if (!container) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      setDimensions({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!globeReady || !globeRef.current) return;
    const controls = globeRef.current.controls();
    controls.autoRotate = !window.matchMedia("(prefers-reduced-motion: reduce)").matches && autoRotate && !selectedEventId && !focusedHotspot && !touredHotArea;
    controls.autoRotateSpeed = 0.38;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 145;
    controls.maxDistance = 650;
  }, [autoRotate, selectedEventId, focusedHotspot, touredHotArea, globeReady]);

  useEffect(() => {
    if (!globeReady || !globeRef.current) return;
    const aspect = dimensions.height / Math.max(dimensions.width, 1);
    const altitude = Math.min(4.4, 2.05 * Math.max(1, aspect * 0.78));
    globeRef.current.pointOfView({ lat: 24, lng: 28, altitude }, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 850);
  }, [resetToken, globeReady, dimensions.height, dimensions.width]);

  const selectedLocation = events.find((event) => event.id === selectedEventId)?.location;
  const selectedLatitude = selectedLocation?.latitude;
  const selectedLongitude = selectedLocation?.longitude;
  useEffect(() => {
    if (!globeReady || !globeRef.current || selectedLatitude === undefined || selectedLongitude === undefined) return;
    const aspect = dimensions.height / Math.max(dimensions.width, 1);
    const altitude = Math.min(4.4, 1.75 * Math.max(1, aspect * 0.78));
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    globeRef.current.pointOfView(
      {
        lat: selectedLatitude,
        lng: selectedLongitude,
        altitude,
      },
      reducedMotion ? 0 : 750,
    );
  }, [selectedEventId, selectedLatitude, selectedLongitude, globeReady, dimensions.height, dimensions.width]);

  useEffect(() => {
    if (!globeReady || !globeRef.current || !focusedHotspot || selectedEventId || !autoRotate) return;
    const aspect = dimensions.height / Math.max(dimensions.width, 1);
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    globeRef.current.pointOfView({
      lat: focusedHotspot.location.latitude,
      lng: focusedHotspot.location.longitude,
      altitude: Math.min(4.4, 1.75 * Math.max(1, aspect * 0.78)),
    }, reducedMotion ? 0 : 1000);
  }, [focusedHotspot, selectedEventId, autoRotate, globeReady, dimensions.height, dimensions.width]);

  useEffect(() => {
    if (!globeReady || !globeRef.current || !touredHotArea || focusedHotspot || selectedEventId) return;
    const aspect = dimensions.height / Math.max(dimensions.width, 1);
    globeRef.current.pointOfView({
      lat: touredHotArea.location.latitude,
      lng: touredHotArea.location.longitude,
      altitude: Math.min(4.4, 1.75 * Math.max(1, aspect * 0.78)),
    }, 1000);
  }, [touredHotArea, focusedHotspot, selectedEventId, globeReady, dimensions.height, dimensions.width]);

  // three-globe recreates every HTML marker when this accessor changes.
  const renderHotspot = useCallback((item: object) => {
    const event = item as AnalyzedNewsEvent;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "globe-hotspot-target";
    button.dataset["sentiment"] = getSentiment(event.sentiment);
    button.style.setProperty("--hotspot-opacity", `${0.35 + getHotspotIntensity(event) * 0.5}`);
    button.setAttribute("aria-label", `Open globe event: ${getPrimaryArticle(event).title}`);
    button.title = `${event.location.name} · ${event.isDemo ? "Demo data" : "Publisher news"}`;
    button.addEventListener("pointerdown", () => { lastHotspotPressAt.current = Date.now(); });
    button.addEventListener("pointerup", (pointerEvent) => {
      lastHotspotPressAt.current = Date.now();
      selectHotspotOnPointerUp(pointerEvent, event.id, onSelect);
    });
    button.addEventListener("click", (clickEvent) => {
      lastHotspotPressAt.current = Date.now();
      clickEvent.stopPropagation();
      onSelect(event.id);
    });
    return button;
  }, [onSelect]);
  const pointColor = useCallback((item: object) => {
    const event = item as AnalyzedNewsEvent;
    const color = cssChannels(palette[getSentiment(event.sentiment)]);
    return `rgba(${color}, ${0.72 + getHotspotIntensity(event) * 0.28})`;
  }, [palette]);
  const polygonCapColor = useCallback(() => `rgba(${cssChannels(palette.atmosphere)}, 0.34)`, [palette.atmosphere]);
  const polygonStrokeColor = useCallback(() => `rgb(${cssChannels(palette.atmosphere)})`, [palette.atmosphere]);

  if (webGLSupported === false) {
    return (
      <div className="flex h-full min-h-[420px] items-center justify-center p-8">
        <div className="max-w-md text-center">
          <Globe2 className="mx-auto size-12 text-muted-foreground" aria-hidden="true" />
          <h2 className="mt-5 font-display text-xl font-bold">3D view unavailable</h2>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Your browser couldn’t start WebGL. Try a WebGL-capable browser or enable hardware
            acceleration to explore the demo globe and its event details.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative h-full min-h-[420px] w-full touch-none" data-scene-ready={globeReady || undefined}>
      {!globeReady && <div className="absolute inset-0 z-10 bg-background/40"><GlobeLoading /></div>}
      <button type="button" onClick={moveToNextHotArea} disabled={!globeReady || hotAreas.length === 0}
        className="absolute left-4 top-4 z-20 flex max-w-[calc(100%-8rem)] items-center gap-2 rounded-sm border bg-background/90 px-3 py-2 font-system text-[10px] uppercase text-signal shadow-sm hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal disabled:cursor-not-allowed disabled:opacity-50 sm:left-7 sm:top-7"
        aria-label={navigatingHotAreas ? "Move globe to next hot area" : "Move globe to hottest area"}
        title={hotAreas.length ? "Move to a highlighted area on the globe" : "No areas match the current filters"}>
        <LocateFixed className="size-4 shrink-0" aria-hidden="true" />
        <span>{navigatingHotAreas ? "Next hot area" : "Hottest area"}</span>
      </button>
      {webGLSupported && dimensions.width > 0 && dimensions.height > 0 && (
        <Globe
          ref={globeRef}
          width={dimensions.width}
          height={dimensions.height}
          globeImageUrl={satelliteView ? satelliteTexture : earthTexture}
          globeMaterial={globeMaterial}
          backgroundColor={`rgba(${cssChannels(palette.transparent)}, 0)`}
          showAtmosphere
          atmosphereColor={`rgb(${cssChannels(palette.atmosphere)})`}
          atmosphereAltitude={0.12}
          showGraticules
          polygonsData={countryHighlights}
          polygonGeoJsonGeometry="geometry"
          polygonCapColor={polygonCapColor}
          polygonStrokeColor={polygonStrokeColor}
          polygonSideColor={transparentPolygonSide}
          polygonAltitude={0.0025}
          polygonCapCurvatureResolution={1.5}
          polygonsTransitionDuration={0}
          pointerEventsFilter={(_, data) => !data || !("geometry" in data)}
          pointsData={markers}
          pointLat={markerLatitude}
          pointLng={markerLongitude}
          pointColor={pointColor}
          pointAltitude={markerAltitude}
          pointRadius={markerRadius}
          pointResolution={10}
          pointsTransitionDuration={450}
          pointLabel={(item: object) => {
            const event = item as AnalyzedNewsEvent;
            return createElement(
              "div",
              { className: "max-w-64 rounded-lg border bg-popover p-3 text-popover-foreground shadow-xl" },
              createElement("p", { className: "font-system text-[9px] uppercase tracking-widest text-signal" }, `${event.isDemo ? "Demo data" : "Publisher news"} · ${event.category}`),
              createElement("p", { className: "mt-2 text-xs font-semibold leading-5" }, getPrimaryArticle(event).title),
              createElement("p", { className: "mt-2 text-[11px] text-muted-foreground" }, `${event.location.name} · ${event.articleCount} article${event.articleCount === 1 ? "" : "s"}`),
            );
          }}
          onPointClick={(item, pointerEvent) => {
            if (!isHotspotPointerEvent(pointerEvent)) {
              lastHotspotPressAt.current = Date.now();
              onSelect((item as AnalyzedNewsEvent).id);
            }
          }}
          onGlobeClick={(_, pointerEvent) => {
            if (!shouldIgnoreGlobeClick(pointerEvent, lastHotspotPressAt.current, Date.now())) onClose();
          }}
          htmlElementsData={markers}
          htmlLat={markerLatitude}
          htmlLng={markerLongitude}
          htmlAltitude={markerAltitude}
          htmlTransitionDuration={250}
          htmlElementVisibilityModifier={(element, isVisible) => {
            element.style.pointerEvents = isVisible ? "auto" : "none";
            element.style.opacity = isVisible ? "1" : "0";
          }}
          htmlElement={renderHotspot}
          onGlobeReady={() => setGlobeReady(true)}
          onZoom={(pov) => onViewAltitude(pov.altitude)}
        />
      )}
      <div className="pointer-events-none absolute bottom-7 left-1/2 flex max-w-[calc(100%-48px)] -translate-x-1/2 items-center gap-2 rounded-sm border bg-background/90 px-3 py-2 text-center font-system text-[9px] uppercase text-muted-foreground">
        <MousePointer2 className="size-3 text-signal" aria-hidden="true" />
        {markers.length < events.length
          ? `Showing ${markers.length} of ${events.length} locations · Narrow filters to see more`
          : "Drag to orbit · Scroll to zoom · Select a signal"}
      </div>
    </div>
  );
}
