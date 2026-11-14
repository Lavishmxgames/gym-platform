import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadE2eConfig, type AccountName, type Credentials } from "../guard";

// The same configuration as playwright.config.ts, for the tests. The guard runs again here, so a test never starts with a bad project
const envFile = join(import.meta.dirname, "..", "..", ".env.e2e.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

export const e2eConfig = loadE2eConfig(process.env);

export function credentialsFor(account: AccountName): Credentials {
  return e2eConfig.accounts[account];
}

type Messages = Record<string, unknown>;
const en = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "messages", "en.json"), "utf8")) as Messages;

/** A text of messages/en.json by its key, for example msg("Auth.loginSubmit"). The tests run in English and read the same words the app shows. */
export function msg(key: string): string {
  let node: unknown = en;
  for (const part of key.split(".")) {
    if (typeof node !== "object" || node === null || !(part in node)) throw new Error(`messages/en.json has no key ${key}`);
    node = (node as Messages)[part];
  }
  if (typeof node !== "string") throw new Error(`messages/en.json key ${key} is not a text`);
  return node;
}

export { escapeRegExp, fmt, pattern } from "./text";
