import { expect, it, vi } from "vitest";
import { cachePublicCards } from "./card-cache";
import { testTextbookCard } from "@/testdata/textbook";

it("reuses only public card collections, separates exercises, and refreshes after one minute", async () => {
  vi.useFakeTimers();
  try {
    const load = vi.fn(async () => [testTextbookCard]);
    const read = cachePublicCards(load);
    const first = await read(undefined, true);
    expect(await read(undefined, true)).toBe(first);
    expect(await read(undefined, false)).not.toBe(first);
    expect(await read(["one"], true)).not.toBe(first);
    expect(await read([], true)).not.toBe(first);
    vi.advanceTimersByTime(60_001);
    expect(await read(undefined, true)).not.toBe(first);
    expect(load).toHaveBeenCalledTimes(5);
  } finally { vi.useRealTimers(); }
});

it("invalidates local cards when the underlying database changes", async () => {
  let revision = "first";
  const read = cachePublicCards(async () => [testTextbookCard], () => revision);
  const first = await read();
  revision = "second";
  expect(await read()).not.toBe(first);
});

it("does not cache a failed D1 read", async () => {
  const load = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue([testTextbookCard]);
  const read = cachePublicCards(load);
  await expect(read()).rejects.toThrow("offline");
  expect(await read()).toHaveLength(1);
});
