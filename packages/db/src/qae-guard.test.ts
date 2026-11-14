import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { checkQaeDatabaseUrl, checkQaeOptions, isE2eEmail, planAccountDeletion } from "../scripts/qae-only.mjs";

// The guard of the end to end seed and cleanup scripts (issue 56). Only the gym-QAE project may be reached. The URLs here are fakes.
const QAE = "yhfhjhozonrofpcjyzqn";
const DEV = "xpaontsjxzwanacezqhl";

describe("checkQaeDatabaseUrl", () => {
  it.each([
    `postgresql://postgres.${QAE}:secret@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`,
    `postgres://postgres.${QAE}:secret@aws-1-us-east-1.pooler.supabase.com:6543/postgres`,
    `postgresql://postgres:secret@db.${QAE}.supabase.co:5432/postgres`,
  ])("accepts the QAE project %#", (url) => {
    expect(checkQaeDatabaseUrl(url)).toEqual({ ok: true });
  });

  it.each([
    ["gym-dev through the pooler", `postgresql://postgres.${DEV}:secret@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`],
    ["gym-dev direct", `postgresql://postgres:secret@db.${DEV}.supabase.co:5432/postgres`],
    ["another project", "postgresql://postgres.abcdefghijklmnopqrst:secret@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"],
    ["the QAE name on another host", `postgresql://postgres.${QAE}:secret@evil.example.com:5432/postgres`],
    ["the QAE name only in the path", `postgresql://postgres.abcdefghijklmnopqrst:secret@aws-0-eu-west-1.pooler.supabase.com/${QAE}`],
    ["the QAE user but the dev name in the password", `postgresql://postgres.${QAE}:${DEV}@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`],
    ["a query string", `postgresql://postgres.${QAE}:secret@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?host=evil.example.com`],
    ["a fragment", `postgresql://postgres.${QAE}:secret@aws-0-eu-west-1.pooler.supabase.com:5432/postgres#x`],
    ["localhost", "postgres://postgres@localhost:5432/postgres"],
    ["another protocol", `https://postgres.${QAE}:secret@aws-0-eu-west-1.pooler.supabase.com/postgres`],
    ["text that is not a URL", "not a url"],
    ["nothing", undefined],
  ])("refuses %s", (_label, url) => {
    expect(checkQaeDatabaseUrl(url).ok).toBe(false);
  });

  it("never repeats the URL in the reason", () => {
    const url = `postgresql://postgres.${DEV}:topsecret@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`;
    const result = checkQaeDatabaseUrl(url);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).not.toContain("topsecret");
  });
});

describe("checkQaeOptions, on what the driver parsed", () => {
  const parsed = (url: string) => postgres(url, { max: 1, connect_timeout: 1 }).options;

  it("accepts the QAE pooler", () => {
    expect(checkQaeOptions(parsed(`postgresql://postgres.${QAE}:x@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`))).toEqual({ ok: true });
  });

  it("refuses the dev pooler, a local host and missing options", () => {
    expect(checkQaeOptions(parsed(`postgresql://postgres.${DEV}:x@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`)).ok).toBe(false);
    expect(checkQaeOptions(parsed("postgres://postgres@localhost:5432/postgres")).ok).toBe(false);
    expect(checkQaeOptions(undefined).ok).toBe(false);
  });
});

describe("isE2eEmail", () => {
  it("accepts only synthetic addresses of the reserved domain", () => {
    expect(isE2eEmail("e2e-main@example.test")).toBe(true);
    expect(isE2eEmail("e2e-noconsent@example.test")).toBe(true);
    expect(isE2eEmail("person@example.test")).toBe(false);
    expect(isE2eEmail("e2e-main@example.com")).toBe(false);
    expect(isE2eEmail("e2e-main@example.test.evil.com")).toBe(false);
    expect(isE2eEmail("%@example.test")).toBe(false);
    expect(isE2eEmail(undefined)).toBe(false);
  });
});

describe("planAccountDeletion, the marker rule", () => {
  const emails = ["e2e-main@example.test", "e2e-mobile@example.test"];

  it("deletes only marked accounts with our addresses", () => {
    const plan = planAccountDeletion(
      [
        { id: "1", email: "e2e-main@example.test", marked: true },
        { id: "2", email: "e2e-mobile@example.test", marked: true },
      ],
      emails,
    );
    expect(plan).toEqual({ ids: ["1", "2"], unmarked: 0, foreign: 0, abort: false });
  });

  it("aborts and keeps an unmarked account out of the ids", () => {
    const plan = planAccountDeletion(
      [
        { id: "1", email: "e2e-main@example.test", marked: false },
        { id: "2", email: "e2e-mobile@example.test", marked: true },
      ],
      emails,
    );
    expect(plan.ids).toEqual(["2"]);
    expect(plan.unmarked).toBe(1);
    expect(plan.abort).toBe(true);
  });

  it("never selects an address that is not in the allowed list or not synthetic", () => {
    const plan = planAccountDeletion(
      [
        { id: "1", email: "someone@example.com", marked: true },
        { id: "2", email: "e2e-other@example.test", marked: true },
      ],
      emails,
    );
    expect(plan.ids).toEqual([]);
    expect(plan.foreign).toBe(2);
    expect(plan.abort).toBe(true);
  });

  it("does nothing when there are no rows", () => {
    expect(planAccountDeletion([], emails)).toEqual({ ids: [], unmarked: 0, foreign: 0, abort: false });
  });
});
