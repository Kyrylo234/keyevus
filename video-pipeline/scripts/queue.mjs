import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { connectQueue } from "../src/queue-client.mjs";
import { editorialShortlist } from "../src/editorial-shortlist.mjs";
import { prepareSubmission } from "../src/queue-submission.mjs";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    "allow-test-fixture": { type: "boolean" },
    "sources-verified": { type: "boolean" },
    editor: { type: "boolean" },
    shortlist: { type: "boolean" },
  },
});
const [operation, input, planFile] = positionals;
if (values.shortlist && operation !== "export") throw new Error("--shortlist requires export.");
let args;
let rpc;
let identity = "owner";
const fixture = values["allow-test-fixture"];
const verified = values["sources-verified"];

if (operation === "export" && positionals.length === 1 && !fixture && !verified) {
  identity = values.editor ? "editor" : "owner";
  rpc = "read_video_editorial_candidates";
} else if (operation === "enqueue" && positionals.length === 3 && !values.editor) {
  const plan = JSON.parse(await readFile(planFile, "utf8"));
  const submission = prepareSubmission(input, plan, {
    allowTestFixture: fixture,
    sourcesVerified: verified,
  });
  rpc = submission.name;
  args = submission.args;
} else if (["inspect", "approve", "reject"].includes(operation) &&
    positionals.length === 2 && !fixture && !verified && !values.editor) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input)) {
    throw new Error("Provide a valid job UUID.");
  }
  args = { job_id: input };
} else {
  throw new Error("Usage: bun run queue export [--editor] [--shortlist] | enqueue <key> <plan.json> [--sources-verified | --allow-test-fixture] | <inspect|approve|reject> <job-id>");
}

const queue = await connectQueue(identity);
try {
  const result = rpc ? await queue.call(rpc, args) : await queue.rpc(operation, args);
  if (!result) throw new Error("Video job not found.");
  console.log(values.shortlist ? JSON.stringify(editorialShortlist(result)) : JSON.stringify(result, null, 2));
} finally {
  await queue.close();
}
