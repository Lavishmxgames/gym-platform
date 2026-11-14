import { join } from "node:path";
import type { AccountName } from "./guard";
import { signIn } from "./support/app";
import { credentialsFor } from "./support/env";
import { test as setup } from "./support/fixtures";

// Signs the two accounts with consent in once and keeps their cookies in e2e/.auth (git ignored), so the flows do not sign in again.
// The sign in itself is tested in 90-sign-in-out.spec.ts, which runs last because signing out ends every session of the account.
const accounts: AccountName[] = ["desktop", "mobile"];

for (const account of accounts) {
  setup(`session of the ${account} account`, async ({ page, context }) => {
    // The guarded page of the fixtures: the sign in is checked by the same guard as the flows
    await signIn(page, credentialsFor(account));
    await context.storageState({ path: join(import.meta.dirname, ".auth", `${account}.json`) });
  });
}
