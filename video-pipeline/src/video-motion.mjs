function progress(elapsed, duration) {
  return Math.min(1, Math.max(0, elapsed / duration));
}

export function videoMotion(sceneTime, shotTime, sceneDuration) {
  const reveal = 1 - (1 - progress(shotTime, 0.24)) ** 3;
  const country = progress(sceneTime, 0.65);
  return {
    reveal,
    detailReveal: progress(shotTime - 0.25, 0.22),
    imageScale: 1 + 0.115 * (1 - (1 - progress(shotTime, 3.2)) ** 2),
    country,
    pulse: 1 + 0.26 * Math.sin(Math.PI * progress(sceneTime, 0.85)),
    finish: progress(sceneTime, Math.min(0.45, sceneDuration)),
  };
}

const RADIANS = Math.PI / 180;
export const ROUTE_DRAW_SECONDS = 0.72;

export function storyRoute(from, to, elapsed) {
  if (!from || !to || elapsed <= 0 || elapsed >= 1.45) return [];
  const xyz = ({ lat, lon }) => [
    Math.cos(lat * RADIANS) * Math.cos(lon * RADIANS),
    Math.cos(lat * RADIANS) * Math.sin(lon * RADIANS),
    Math.sin(lat * RADIANS),
  ];
  const a = xyz(from);
  const b = xyz(to);
  const angle = Math.acos(Math.max(-1, Math.min(1, a.reduce((sum, value, i) => sum + value * b[i], 0))));
  if (angle < 0.00001 || Math.PI - angle < 0.00001) return [];
  const reveal = progress(elapsed, ROUTE_DRAW_SECONDS);
  return Array.from({ length: 33 }, (_, i) => {
    const t = reveal * i / 32;
    const x = Math.sin((1 - t) * angle) / Math.sin(angle);
    const y = Math.sin(t * angle) / Math.sin(angle);
    const [u, v, w] = a.map((value, j) => value * x + b[j] * y);
    return [Math.atan2(w, Math.hypot(u, v)) / RADIANS,
      Math.atan2(v, u) / RADIANS, 0.009 + 0.15 * Math.sin(Math.PI * t)];
  });
}
