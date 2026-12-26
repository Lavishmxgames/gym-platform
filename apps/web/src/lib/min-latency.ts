/**
 * The least time, in milliseconds, that an answer which could show whether an address has an account takes. An address
 * with an account makes Supabase send an email, which is slow, and one without it answers at once. Waiting up to this
 * floor makes both take the same time as long as the email is sent faster than this. Measure the real send time of
 * the project and raise it if it is slower, see docs/auth.md.
 */
export const MIN_RESPONSE_MS = 2000;

/**
 * Runs the work and does not answer before `minimumMs` have passed since the start, a failure included. It only adds
 * the missing time, never more than the floor, so slow work is not slowed down again. The wait holds one request for at
 * most the floor, and the callers only use it after the input was validated and the person (or the client address)
 * is already limited by Supabase, so it is not a way to tie up the server with junk.
 */
export async function atLeast<T>(minimumMs: number, work: () => Promise<T>): Promise<T> {
  const started = Date.now();
  try {
    return await work();
  } finally {
    const missing = Math.min(minimumMs, MIN_RESPONSE_MS) - (Date.now() - started);
    if (missing > 0) await new Promise<void>((resolve) => setTimeout(resolve, missing));
  }
}

/** Waits until `minimumMs` have passed since `started` (a `Date.now()` value), never more than the floor. */
export async function waitUntil(started: number, minimumMs: number): Promise<void> {
  const missing = Math.min(minimumMs, MIN_RESPONSE_MS) - (Date.now() - started);
  if (missing > 0) await new Promise<void>((resolve) => setTimeout(resolve, missing));
}
