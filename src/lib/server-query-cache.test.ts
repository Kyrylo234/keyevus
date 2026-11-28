import { afterEach, describe, expect, it, vi } from "vitest";
import { createTimedQueryCache } from "./server-query-cache";

afterEach(() => vi.useRealTimers());

describe("server query cache", () => {
  it("shares in-flight and fresh results, then reloads after expiry", async () => {
    vi.useFakeTimers();
    const cache = createTimedQueryCache<number>(30_000, 2);
    const load = vi.fn(async () => 42);

    expect(await Promise.all([cache("default", load), cache("default", load)])).toEqual([42, 42]);
    expect(await cache("default", load)).toBe(42);
    expect(load).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(30_001);
    expect(await cache("default", load)).toBe(42);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("does not retain rejected queries", async () => {
    const cache = createTimedQueryCache<number>(30_000, 2);
    const load = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(42);

    await expect(cache("default", load)).rejects.toThrow("offline");
    await expect(cache("default", load)).resolves.toBe(42);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
