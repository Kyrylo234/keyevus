import { validatePlan } from "./plan.mjs";

export function validateEditorialPlan(plan, now = Date.now()) {
  validatePlan(plan);
  const asOf = Date.parse(plan.asOfUtc);
  if (asOf > now || asOf < now - 24 * 60 * 60_000) {
    throw new Error("Editorial plan is stale or future-dated. Refresh the story and submit a new revision.");
  }

  const stories = plan.scenes.filter((scene) => scene.kind === "story");
  if (stories.length < 1 || stories.length > 3) {
    throw new Error("Editorial plans require one to three stories.");
  }
  const ids = new Set();
  for (const scene of stories) {
    if (ids.has(scene.articleId)) throw new Error(`Repeated archive article in '${scene.id}'.`);
    ids.add(scene.articleId);
    if ((!scene.location && scene.camera.mode !== "overview") || (scene.location && scene.noLocation)) {
      throw new Error(`Invalid location and camera combination in '${scene.id}'.`);
    }
    for (const source of scene.sources) {
      if (Date.parse(source.publishedAt) > asOf) {
        throw new Error(`Source published after the plan snapshot in '${scene.id}'.`);
      }
    }
  }
  return plan;
}
