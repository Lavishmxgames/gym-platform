/**
 * The database limits how fast a signed in person may write (migration 0050, ADR 0045). A trigger refuses the write over the limit with this
 * SQLSTATE and a fixed message. Only the CODE is read here: the message is never returned, logged or stored, and the person gets a
 * translated sentence that tells nothing about counters or limits.
 */
export const WRITE_RATE_LIMITED = "GY429";

export function isRateLimited(error: { code?: string | undefined }): boolean {
  return error.code === WRITE_RATE_LIMITED;
}
