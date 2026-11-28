import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { connectQueue, queueConfig } from "../src/queue-client.mjs";
import { validatePlan } from "../src/plan.mjs";

if (!process.argv.includes("--disposable-local") || !queueConfig().local) {
  throw new Error("Use --disposable-local with a disposable localhost Supabase queue and no other workers or jobs.");
}

const root = fileURLToPath(new URL("../", import.meta.url));
const clients = [];
let worker;

async function connect(identity) {
  const client = await connectQueue(identity);
  clients.push(client);
  return client.rpc;
}

function launchWorker() {
  const child = spawn("python3", ["scripts/worker-lock.py", "--allow-test-fixture"], {
    cwd: root,
    stdio: "inherit",
  });
  const exit = new Promise((resolve) => {
    child.once("error", (error) => resolve({ error }));
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });
  return { child, exit };
}

async function stopWorker() {
  if (!worker) return;
  const { child, exit } = worker;
  worker = undefined;
  child.kill("SIGTERM");
  const timeout = setTimeout(() => child.kill("SIGKILL"), 20_000);
  try {
    const result = await exit;
    assert.equal(result.code, 0, `Worker shutdown failed: ${JSON.stringify(result)}`);
  } finally {
    clearTimeout(timeout);
  }
}

async function waitFor(check, timeoutMs, label) {
  const startedAt = performance.now();
  while (performance.now() - startedAt < timeoutMs) {
    const result = await Promise.race([
      check(),
      worker.exit.then((exit) => {
        throw new Error(`Worker exited during ${label}: ${JSON.stringify(exit)}`);
      }),
    ]);
    if (result) return result;
    await delay(1_000);
  }
  throw new Error(`Timed out waiting for ${label}.`);
}

try {
  const owner = await connect("owner");
  const claimA = await connect("worker");
  const claimB = await connect("worker");
  const anonymous = await connect("anonymous");
  const denied = { code: "42501" };
  await assert.rejects(anonymous("claim"), denied);
  await assert.rejects(owner("claim"), denied);
  await assert.rejects(claimA("enqueue"), denied);

  const plan = validatePlan(JSON.parse(await readFile(path.join(root, "fixtures/test-plan.json"), "utf8")),
    { allowTestFixture: true });
  const payload = { key: `acceptance-${randomUUID()}`, plan };
  const job = await owner("enqueue", { payload });
  const jobArgs = { job_id: job.id };
  console.log(`Queued acceptance job ${job.id}.`);
  assert.equal((await owner("enqueue", { payload })).id, job.id);
  const claims = (await Promise.all([claimA("claim"), claimB("claim")])).filter(Boolean);
  assert.deepEqual(claims.map(({ id }) => id), [job.id], "Exactly one concurrent claim must succeed.");
  const firstLease = { ...jobArgs, token: claims[0].lease_token };
  await assert.rejects(owner("approve", jobArgs), { code: "55000" });
  assert.equal((await claimA("fail", {
    ...firstLease, payload: { retryable: true, error: "Concurrent claim check complete" },
  })).status, "queued");

  worker = launchWorker();
  const firstFrame = path.join(root, "output", "queue", job.id, "attempt-2", "frames", "000001.jpg");
  await waitFor(async () => {
    const current = await owner("inspect", jobArgs);
    if (current.status === "failed") throw new Error(current.error);
    if (current.status !== "rendering" || current.attempts !== 2) return false;
    try {
      return (await stat(firstFrame)).size > 0;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      return false;
    }
  }, 180_000, "frame capture on the second attempt");
  await assert.rejects(claimA("renew", firstLease), { code: "55000" });
  await stopWorker();
  const stopped = await owner("inspect", jobArgs);
  assert.equal(stopped.status, "queued");
  assert.equal(stopped.attempts, 2);
  console.log("Interrupted frame capture and confirmed the job returned to the queue.");

  worker = launchWorker();
  const completed = await waitFor(async () => {
    const current = await owner("inspect", jobArgs);
    if (current.status === "failed") throw new Error(current.error);
    return current.status === "ready_for_review" && current;
  }, 30 * 60_000, "the recovered render");
  assert.equal(completed.attempts, 3);
  assert.equal(completed.output_manifest.directory, `queue/${job.id}/attempt-3`);
  assert.ok(completed.output_manifest.frameCount > 0);
  const mp4 = path.join(root, "output", completed.output_manifest.directory, "briefing.mp4");
  assert.ok((await stat(mp4)).size > 0);
  console.log(JSON.stringify({ jobId: job.id, status: completed.status, mp4 }, null, 2));
} finally {
  try {
    await stopWorker();
  } finally {
    await Promise.all(clients.map((client) => client.close()));
  }
}
