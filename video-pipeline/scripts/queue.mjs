import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { connectQueue } from "../src/queue-client.mjs";
import { validateEditorialPlan } from "../src/editorial.mjs";
import { validatePlan } from "../src/plan.mjs";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    "allow-test-fixture": { type: "boolean" },
    "sources-verified": { type: "boolean" },
    editor: { type: "boolean" },
  },
});
const [operation, input, planFile] = positionals;
let args;
let rpc;
let identity = "owner";
const fixture = values["allow-test-fixture"];
const verified = values["sources-verified"];

if (operation === "export" && positionals.length === 1 && !fixture && !verified) {
  identity = values.editor ? "editor" : "owner";
  rpc = "read_video_editorial_candidates";
} else if (operation === "enqueue" && positionals.length === 3 && !values.editor) {
  const inputPlan = JSON.parse(await readFile(planFile, "utf8"));
  if (inputPlan?.testOnly === true) {
    if (verified) throw new Error("Use --allow-test-fixture for fictional plans.");
    const plan = validatePlan(inputPlan, { allowTestFixture: fixture });
    args = { payload: { key: input, plan } };
  } else {
    if (!verified || fixture) {
      throw new Error("Review the original publisher evidence, then submit with --sources-verified.");
    }
    const plan = validateEditorialPlan(inputPlan);
    rpc = "submit_editorial_video_job";
    args = { job_key: input, frozen_plan: plan, sources_verified: true };
  }
} else if (["inspect", "approve", "reject"].includes(operation) &&
    positionals.length === 2 && !fixture && !verified && !values.editor) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input)) {
    throw new Error("Provide a valid job UUID.");
  }
  args = { job_id: input };
} else {
  throw new Error("Usage: bun run queue export [--editor] | enqueue <key> <plan.json> [--sources-verified | --allow-test-fixture] | <inspect|approve|reject> <job-id>");
}

const queue = await connectQueue(identity);
try {
  const result = rpc ? await queue.call(rpc, args) : await queue.rpc(operation, args);
  if (!result) throw new Error("Video job not found.");
  console.log(JSON.stringify(result, null, 2));
} finally {
  await queue.close();
}
