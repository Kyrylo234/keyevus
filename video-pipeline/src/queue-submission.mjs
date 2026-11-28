import { validateEditorialPlan } from "./editorial.mjs";
import { validatePlan } from "./plan.mjs";

export function prepareSubmission(key, plan, { allowTestFixture, sourcesVerified } = {}) {
  if (plan?.testOnly === true) {
    if (sourcesVerified) throw new Error("Use fixture mode for test-only plans.");
    validatePlan(plan, { allowTestFixture });
    return { operation: "enqueue", args: { payload: { key, plan } } };
  }
  if (!sourcesVerified || allowTestFixture) {
    throw new Error("Review the original publisher evidence and confirm source verification.");
  }
  validateEditorialPlan(plan);
  return {
    name: "submit_editorial_video_job",
    args: { job_key: key, frozen_plan: plan, sources_verified: true },
  };
}
