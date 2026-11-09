/**
 * Server side trace of a block that failed to load, so an RLS denial or an outage shows in the logs. It writes the name of
 * the block and the error code, and nothing else: no message, no payload, no row, no id, no weight. The code is only kept
 * when it looks like a code (letters, digits and underscore), anything else is "unknown".
 */
export function traceBlock(block: string, error: unknown): void {
  const raw = typeof error === "object" && error !== null && "code" in error ? (error as { code?: unknown }).code : undefined;
  const code = typeof raw === "string" && /^[A-Za-z0-9_]{1,20}$/.test(raw) ? raw : "unknown";
  console.error("block failed", { block, code });
}
