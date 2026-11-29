import { describe, expect, it } from "vitest";
import { PAGE_SIZE, readPages } from "./paged-read";

// A fake API that cuts every response at `cap` rows, as max_rows does. Fictitious data only.
function api(total: number, options: { cap?: number; count?: boolean; failAt?: number } = {}) {
  const asked: [number, number, boolean][] = [];
  const all = Array.from({ length: total }, (_, index) => ({ id: index }));
  const page = async (from: number, to: number, withCount: boolean) => {
    asked.push([from, to, withCount]);
    if (options.failAt === asked.length) return { data: null, error: { message: "down" }, count: null };
    const data = all.slice(from, Math.min(to + 1, from + (options.cap ?? 1000)));
    return { data, error: null, count: withCount && options.count !== false ? total : null };
  };
  return { page, asked };
}

describe("readPages", () => {
  it("reads every row when there are more than one response holds", async () => {
    const { page, asked } = api(2500);
    const result = await readPages(page, 5000);
    expect(result.data).toHaveLength(2500);
    expect(result.truncated).toBe(false);
    expect(asked).toEqual([
      [0, PAGE_SIZE - 1, true],
      [1000, 1999, false],
      [2000, 2999, false],
    ]);
  });

  it("loses no row when the cap of the project is lower than a page", async () => {
    const { page } = api(700, { cap: 300 });
    const result = await readPages(page, 5000);
    expect(result.data?.map((row) => (row as { id: number }).id)).toEqual(Array.from({ length: 700 }, (_, index) => index));
    expect(result.truncated).toBe(false);
  });

  it("stops at the maximum and says that rows are missing", async () => {
    const { page, asked } = api(5001);
    const result = await readPages(page, 5000);
    expect(result.data).toHaveLength(5000);
    expect(result.truncated).toBe(true);
    expect(asked.at(-1)).toEqual([4000, 4999, false]);
  });

  it("does not report missing rows when there are exactly as many as the maximum", async () => {
    expect((await readPages(api(5000).page, 5000)).truncated).toBe(false);
  });

  it("asks until an empty page when the count is unknown", async () => {
    const { page } = api(700, { cap: 300, count: false });
    const result = await readPages(page, 5000);
    expect(result.data).toHaveLength(700);
    expect(result.truncated).toBe(false);
    expect((await readPages(api(40, { count: false }).page, 40)).truncated).toBe(true);
  });

  it("says that rows are missing when the pages end before the count", async () => {
    const result = await readPages(async (from) => ({ data: from === 0 ? [{ id: 1 }] : [], error: null, count: from === 0 ? 3 : null }), 5000);
    expect(result.truncated).toBe(true);
  });

  it("keeps a row once when it arrives in two pages", async () => {
    const pages = [[{ id: 1 }, { id: 2 }], [{ id: 2 }, { id: 3 }], []];
    let index = 0;
    const result = await readPages(async () => ({ data: pages[index++] ?? [], error: null }), 5000);
    expect(result.data).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
  });

  // A row saved at the top between two pages moves the rest by one
  const insertedAfterFirstPage = (total: number, cap: number) => {
    const all = Array.from({ length: total }, (_, index) => ({ id: index }));
    let calls = 0;
    return async (from: number, to: number, withCount: boolean) => {
      if (++calls === 2) all.unshift({ id: -1 });
      return { data: all.slice(from, Math.min(to + 1, from + cap)), error: null, count: withCount ? total : null };
    };
  };

  it.each([
    [2000, 1000],
    [600, 300],
  ])("reads the oldest row of %i when one is saved while the pages are read", async (total, cap) => {
    const result = await readPages(insertedAfterFirstPage(total, cap), 5000);
    expect(result.data).toContainEqual({ id: total - 1 });
    expect(result.truncated).toBe(false);
  });

  it("says that a row is missing when one saved meanwhile leaves the oldest past the maximum", async () => {
    const result = await readPages(insertedAfterFirstPage(5000, 1000), 5000);
    expect(result.data).toHaveLength(4999);
    expect(result.truncated).toBe(true);
  });

  it.each([null, { message: "not a list" }])("fails for a response that is not a list: %o", async (data) => {
    expect(await readPages(async () => ({ data, error: null }), 5000)).toEqual({ data: null, error: { code: "invalid_shape" }, truncated: false });
  });

  it("fails the whole read when a later page fails", async () => {
    const result = await readPages(api(2500, { failAt: 2 }).page, 5000);
    expect(result).toEqual({ data: null, error: { message: "down" }, truncated: false });
  });

  it("answers an empty list for no rows", async () => {
    expect(await readPages(api(0).page, 5000)).toEqual({ data: [], error: null, truncated: false });
  });
});
