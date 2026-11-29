// Reads more rows than one response of the API can hold. PostgREST and Supabase cut every response at their max_rows
// (1000 by default) without an error, so a single read with a larger limit loses rows and nobody is told (issue 336).

/** Rows asked for in one request. A lower max_rows on the project only means more requests, never a lost row. */
export const PAGE_SIZE = 1000;

type PageResult<E> = { data: unknown; error: E | null; count?: number | null };

/** A response without an error that is not a list. It is an error: an empty history would be shown otherwise */
type Unreadable = { code: "invalid_shape" };

export type PagedRead<E> = { data: unknown[] | null; error: E | Unreadable | null; truncated: boolean };

function rowId(row: unknown): unknown {
  return typeof row === "object" && row !== null && "id" in row ? row.id : row;
}

/**
 * Reads up to `max` rows, page by page. `page` builds a new query for the rows `from` to `to`, both included. It has to
 * select `id`, order by a unique set of columns, and ask for the exact count when `withCount` is true.
 *
 * The next page starts after the rows that did arrive, not after the rows asked for, so the real cap does not matter.
 * `truncated` is true when fewer rows than the count were read, and also when `max` was reached and the total is unknown.
 * Known limit of reading by offset: a row removed before the next page and another added after it, between two requests,
 * can hide one row while the numbers still match.
 */
export async function readPages<E>(page: (from: number, to: number, withCount: boolean) => PromiseLike<PageResult<E>>, max: number): Promise<PagedRead<E>> {
  const rows = new Map<unknown, unknown>();
  let received = 0;
  let total: number | null = null;
  while (received < max) {
    const result = await page(received, Math.min(received + PAGE_SIZE, max) - 1, received === 0);
    // Part of a history would be read as the whole history, so one failed page fails the read
    if (result.error) return { data: null, error: result.error, truncated: false };
    if (!Array.isArray(result.data)) return { data: null, error: { code: "invalid_shape" }, truncated: false };
    if (received === 0) total = result.count ?? null;
    if (result.data.length === 0) break;
    // A set saved while the pages are read moves the later ones, and a row can arrive twice
    for (const row of result.data) rows.set(rowId(row), row);
    received += result.data.length;
    // Distinct rows, not rows received: a repeated row must not stand in for one that was not read yet
    if (total !== null && rows.size >= total) break;
  }
  const data = [...rows.values()];
  return { data, error: null, truncated: total !== null ? total > data.length : received >= max };
}
