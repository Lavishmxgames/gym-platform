import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { atLeast, MIN_RESPONSE_MS } from "./min-latency";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const after = (work: () => Promise<unknown>, ms = MIN_RESPONSE_MS) => {
  const settled = { at: -1, value: undefined as unknown, error: undefined as unknown };
  const start = Date.now();
  const done = atLeast(ms, work).then(
    (value) => ((settled.at = Date.now() - start), (settled.value = value)),
    (error: unknown) => ((settled.at = Date.now() - start), (settled.error = error)),
  );
  return { settled, done };
};
const later = (ms: number, value: unknown) => () => new Promise((resolve) => setTimeout(() => resolve(value), ms));

describe("minimum latency", () => {
  it("does not answer before the floor, whatever the work took", async () => {
    for (const took of [0, 5, 600, MIN_RESPONSE_MS - 1]) {
      const { settled, done } = after(later(took, "x"));
      await vi.advanceTimersByTimeAsync(MIN_RESPONSE_MS - 1);
      expect(settled.at, `${took}ms of work`).toBe(-1);
      await vi.advanceTimersByTimeAsync(1);
      await done;
      expect(settled.at).toBe(MIN_RESPONSE_MS);
      expect(settled.value).toBe("x");
    }
  });

  it("makes fast and slow work take the same time, the difference is bounded by zero below the floor", async () => {
    const fast = after(later(3, "no account"));
    const slow = after(later(900, "account, email sent"));
    await vi.advanceTimersByTimeAsync(MIN_RESPONSE_MS);
    await Promise.all([fast.done, slow.done]);
    expect(Math.abs(fast.settled.at - slow.settled.at)).toBe(0);
  });

  it("does not slow down work that is already slower than the floor", async () => {
    const { settled, done } = after(later(MIN_RESPONSE_MS + 700, "slow"));
    await vi.advanceTimersByTimeAsync(MIN_RESPONSE_MS + 699);
    expect(settled.at).toBe(-1);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(settled.at).toBe(MIN_RESPONSE_MS + 700);
  });

  it("waits for a failure too, and still fails", async () => {
    const { settled, done } = after(async () => {
      throw new Error("boom");
    });
    await vi.advanceTimersByTimeAsync(MIN_RESPONSE_MS - 1);
    expect(settled.at).toBe(-1);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(settled.error).toEqual(new Error("boom"));
    expect(settled.at).toBe(MIN_RESPONSE_MS);
  });

  it("never waits longer than the floor of the app, a larger number cannot hold a request", async () => {
    const { settled, done } = after(later(1, "x"), 60_000);
    await vi.advanceTimersByTimeAsync(MIN_RESPONSE_MS);
    await done;
    expect(settled.at).toBe(MIN_RESPONSE_MS);
  });

  it("does not wait when asked for nothing", async () => {
    const { settled, done } = after(later(0, "x"), 0);
    await vi.advanceTimersByTimeAsync(0);
    await done;
    expect(settled.at).toBe(0);
  });

  it("keeps the floor within what a person can wait for", () => {
    expect(MIN_RESPONSE_MS).toBeGreaterThanOrEqual(500);
    expect(MIN_RESPONSE_MS).toBeLessThanOrEqual(5000);
  });
});
