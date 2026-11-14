/* global console */
// Deletes the synthetic accounts of the end to end suite from gym-QAE ONLY and removes their credentials from the git-ignored env file (issue 56).
//   pnpm --filter @gym/db e2e:cleanup
import { ACCOUNT_VARS, connectQae, deleteAccounts, updateEnvFile } from "./e2e-common.mjs";

const sql = connectQae();
try {
  const { removed, skipped } = await deleteAccounts(sql, { abortOnUnmarked: false });
  updateEnvFile(Object.fromEntries(ACCOUNT_VARS.map((name) => [name, undefined])));
  console.log(`e2e: ${removed} synthetic accounts removed from gym-QAE, ${skipped} skipped because they have no e2e_synthetic marker, credentials removed from apps/web/.env.e2e.local`);
} finally {
  await sql.end({ timeout: 5 });
}
