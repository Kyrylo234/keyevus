import { setTimeout as delay } from "node:timers/promises";

export async function processNextJob({
  rpc,
  validate,
  render,
  signal,
  heartbeatMs = 15_000,
}) {
  signal?.throwIfAborted();
  const job = await rpc("claim");
  if (!job) return false;

  const lease = { job_id: job.id, token: job.lease_token };
  let plan;
  try {
    plan = validate(job.plan, job);
  } catch (error) {
    await rpc("fail", { ...lease, payload: { error: error.message, retryable: false } });
    return true;
  }

  const controller = new AbortController();
  const renderSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  const stopHeartbeat = new AbortController();
  const heartbeat = (async () => {
    try {
      while (!stopHeartbeat.signal.aborted) {
        await delay(heartbeatMs, undefined, { signal: stopHeartbeat.signal });
        await rpc("renew", lease);
      }
    } catch (error) {
      if (!stopHeartbeat.signal.aborted) controller.abort(error);
    }
  })();

  try {
    renderSignal.throwIfAborted();
    await rpc("start", lease);
    renderSignal.throwIfAborted();
    let manifest;
    try {
      manifest = await render(job, plan, renderSignal);
    } catch (error) {
      if (controller.signal.aborted) throw controller.signal.reason;
      await rpc("fail", {
        ...lease,
        payload: { error: error.message, retryable: true },
      });
      if (signal?.aborted) throw signal.reason;
      return true;
    }
    renderSignal.throwIfAborted();
    stopHeartbeat.abort();
    await heartbeat;
    controller.signal.throwIfAborted();
    const completion = { ...lease, payload: manifest };
    try {
      await rpc("complete", completion);
    } catch {
      // The first call may have committed before its response was lost.
      await rpc("complete", completion);
    }
    return true;
  } finally {
    stopHeartbeat.abort();
    await heartbeat;
  }
}
