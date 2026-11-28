import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { processNextJob } from "../src/queue-worker.mjs";

const job = { id: "job", lease_token: "lease", plan: {} };

test("invalid plans fail permanently before starting the renderer", async () => {
  const calls = [];
  await processNextJob({
    rpc: async (operation, args) => {
      calls.push(operation);
      if (operation === "claim") return job;
      assert.deepEqual(args, {
        job_id: "job", token: "lease", payload: { error: "invalid", retryable: false },
      });
    },
    validate: () => { throw new Error("invalid"); },
    render: () => assert.fail("invalid plan reached the renderer"),
  });
  assert.deepEqual(calls, ["claim", "fail"]);
});

test("completion retries the same verified manifest after a lost response", async () => {
  const calls = [];
  const manifest = { directory: "queue/job/attempt-1" };
  assert.equal(await processNextJob({
    rpc: async (operation, args) => {
      calls.push([operation, args]);
      if (operation === "claim") return job;
      if (operation === "complete" && calls.length === 3) throw new Error("lost response");
    },
    validate: (plan) => plan,
    render: async () => manifest,
  }), true);
  assert.deepEqual(calls.map(([operation]) => operation), ["claim", "start", "complete", "complete"]);
  assert.deepEqual(calls[2][1], { job_id: "job", token: "lease", payload: manifest });
  assert.deepEqual(calls[2], calls[3]);
});

test("a rejected heartbeat cancels rendering and suppresses stale updates", async () => {
  const calls = [];
  await assert.rejects(processNextJob({
    rpc: async (operation) => {
      calls.push(operation);
      if (operation === "claim") return job;
      if (operation === "renew") throw new Error("lease lost");
    },
    validate: (plan) => plan,
    render: async (_job, _plan, signal) => delay(1_000, undefined, { signal }),
    heartbeatMs: 1,
  }), /lease lost/);
  assert.deepEqual(calls, ["claim", "start", "renew"]);
});

test("renderer failures are returned to the queue for bounded retry", async () => {
  const calls = [];
  await processNextJob({
    rpc: async (operation, args) => {
      calls.push(operation);
      if (operation === "claim") return job;
      if (operation === "fail") assert.deepEqual(args.payload, { error: "render failed", retryable: true });
    },
    validate: (plan) => plan,
    render: async () => { throw new Error("render failed"); },
  });
  assert.deepEqual(calls, ["claim", "start", "fail"]);
});

test("shutdown returns an interrupted job for retry after render cleanup", async () => {
  const calls = [];
  const stop = new AbortController();
  const reason = new Error("interrupted");
  await assert.rejects(processNextJob({
    rpc: async (operation, args) => {
      calls.push(operation);
      if (operation === "claim") return job;
      if (operation === "fail") assert.deepEqual(args.payload, { error: "interrupted", retryable: true });
    },
    validate: (plan) => plan,
    signal: stop.signal,
    render: async (_job, _plan, signal) => {
      stop.abort(reason);
      calls.push("cleanup");
      signal.throwIfAborted();
    },
  }), { message: reason.message });
  assert.deepEqual(calls, ["claim", "start", "cleanup", "fail"]);
});
