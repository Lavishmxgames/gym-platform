/* global console */
// Creates the synthetic accounts of the end to end suite in gym-QAE ONLY (issue 56, docs/e2e.md).
//   pnpm --filter @gym/db e2e:seed
// * Refuses to run when the database is not gym-QAE (qae-only.mjs). Never touches gym-dev or production
// * Every account carries e2e_synthetic in raw_app_meta_data. Only marked accounts are ever deleted, and an account with one of the addresses but no marker aborts the run (exit 2)
// * Deletes the synthetic accounts if they exist and creates them again, so every run starts from empty data (the cascade removes what they owned)
// * The passwords are random (24 bytes) and are written ONLY to apps/web/.env.e2e.local, which git ignores. Nothing is printed
// * the accounts without "NoConsent" in the name have the privacy consent recorded, the others have none, like an account made in the Supabase dashboard (ADR 0021)
import { randomBytes, randomUUID } from "node:crypto";
import { QAE_REF } from "./qae-only.mjs";
import { ACCOUNTS, connectQae, deleteAccounts, privacyNoticeVersion, updateEnvFile } from "./e2e-common.mjs";

const sql = connectQae();
try {
  const { removed } = await deleteAccounts(sql, { abortOnUnmarked: true });
  const version = privacyNoticeVersion();
  const values = {};

  for (const account of Object.values(ACCOUNTS)) {
    const id = randomUUID();
    const password = randomBytes(24).toString("base64url");
    await sql.begin(async (tx) => {
      await tx`
        INSERT INTO auth.users (
          instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
          confirmation_token, recovery_token, email_change_token_new, email_change
        ) VALUES (
          '00000000-0000-0000-0000-000000000000', ${id}, 'authenticated', 'authenticated', ${account.email},
          extensions.crypt(${password}, extensions.gen_salt('bf')), now(),
          '{"provider":"email","providers":["email"],"e2e_synthetic":true}'::jsonb, '{}'::jsonb, now(), now(),
          '', '', '', ''
        )`;
      await tx`
        INSERT INTO auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
        VALUES (${id}, ${id}, ${tx.json({ sub: id, email: account.email, email_verified: true })}, 'email', now(), now(), now())`;
      if (account.consent) {
        const done = await tx`UPDATE public.profiles SET privacy_consent_at = now(), privacy_notice_version = ${version} WHERE id = ${id} RETURNING id`;
        if (done.length !== 1) throw new Error("the profile of the synthetic account was not created by the trigger");
      }
    });
    values[account.emailVar] = account.email;
    values[account.passwordVar] = password;
  }

  // The public URL of the QAE project follows from its reference, it is not a secret. The publishable key cannot be derived, the owner adds it
  values.E2E_SUPABASE_URL = `https://${QAE_REF}.supabase.co`;
  updateEnvFile(values);
  console.log(`e2e: ${Object.keys(ACCOUNTS).length} synthetic accounts ready in gym-QAE (${removed} old ones replaced). Credentials written to apps/web/.env.e2e.local`);
} finally {
  await sql.end({ timeout: 5 });
}
