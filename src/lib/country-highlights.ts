import boundaries from "@/data/news-country-boundaries.json";
import type { AnalyzedNewsEvent } from "@/types/news";

type Position = [longitude: number, latitude: number];
type Ring = Position[];
type Polygon = [outer: Ring, ...holes: Ring[]];
type Geometry =
  | { type: "Polygon"; coordinates: Polygon }
  | { type: "MultiPolygon"; coordinates: Polygon[] };

interface CountryBoundary {
  type: "Feature";
  id: string;
  geometry: Geometry;
}

// Natural Earth v5.1.2, 1:10m Admin 0 Countries (Ukraine POV), public domain.
// Simplified and rewound for spherical triangulation. Includes Crimea and Donbas inside Ukraine.
const countries = (boundaries as unknown as CountryBoundary[]).map((country) => {
  const { geometry } = country;
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return {
    country,
    polygons: polygons.map(([outer, ...holes]) => {
      let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
      for (const [lng, lat] of outer) {
        west = Math.min(west, lng);
        east = Math.max(east, lng);
        south = Math.min(south, lat);
        north = Math.max(north, lat);
      }
      return { outer, holes, west, south, east, north };
    }),
  };
});

function ringContains(ring: Ring, lng: number, lat: number) {
  let inside = false;
  for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = ring[i - 1]!;
    const [bx, by] = ring[i]!;
    if ((ay > lat) !== (by > lat) && lng < ax + (bx - ax) * (lat - ay) / (by - ay)) {
      inside = !inside;
    }
  }
  return inside;
}

export function countryAt(latitude: number, longitude: number) {
  return countries.find(({ polygons }) => polygons.some(({ outer, holes, west, south, east, north }) =>
    longitude >= west && longitude <= east && latitude >= south && latitude <= north &&
    ringContains(outer, longitude, latitude) && !holes.some((hole) => ringContains(hole, longitude, latitude)),
  ))?.country;
}

export function getSelectedCountryHighlight(
  events: Pick<AnalyzedNewsEvent, "id" | "location">[],
  selectedId: string | null,
) {
  if (!selectedId) return [];
  const selected = events.find(({ id }) => id === selectedId);
  if (!selected) return [];
  const { latitude, longitude } = selected.location;
  const country = countryAt(latitude, longitude);
  return country ? [country] : [];
}
