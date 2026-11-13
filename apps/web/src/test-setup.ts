import { vi } from "vitest";

// The page tests mock the Supabase client one query at a time, in order. The consent gate (lib/consent-gate.ts, ADR 0021) reads the
// profile through lib/shell-person.ts, which would take a query out of their sequence, so here it lets everybody pass. The gate has its
// own tests (lib/consent-gate.test.ts) that use the real one, and the same file checks that every private page calls it.
vi.mock("@/lib/consent-gate", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  requireConsent: vi.fn(async () => undefined),
  // The write actions (issue 183) call these first, and their tests mock the client one query at a time as well
  assertConsent: vi.fn(async () => null),
  requireConsentForAction: vi.fn(async () => undefined),
}));
