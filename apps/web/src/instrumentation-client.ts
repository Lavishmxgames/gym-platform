import { z } from "zod";

/**
 * Runs in the browser before the app code, see issue 366 and ADR 0008.
 *
 * Zod probes `new Function("")` to decide whether it may compile fast validators. A strict CSP reports that probe as a
 * `script-src` violation with `blocked-uri: eval` even though the error is caught. `jitless` skips the probe, so the
 * report goes away. Zod reads `jitless` when a schema is created, so this file must run before any client schema, which Next guarantees by loading it before hydration and `'unsafe-eval'` is never needed. The forms in the browser validate a few small values, so the
 * slower path costs nothing that a person can notice.
 */
z.config({ jitless: true });
