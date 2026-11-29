export function videoMotion(sceneTime: number, shotTime: number, sceneDuration: number): {
  reveal: number; detailReveal: number; imageScale: number; country: number; pulse: number; finish: number;
};
export const ROUTE_DRAW_SECONDS: number;
export function storyRoute(from: {lat: number; lon: number} | undefined, to: {lat: number; lon: number} | undefined, elapsed: number): number[][];
