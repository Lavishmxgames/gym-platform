Español: [runbooks.es.md](runbooks.es.md)

# Runbooks

* Short step lists for operational tasks. Environments: [environments.md](environments.md)
* Never write a password, a key or a connection string in a chat, an issue, a PR or a commit
* Log each task in the Notion project log

## A person lost their second factor

Full detail and the owner phone case: [mfa.md](mfa.md). Only the owner can remove a factor, in the Supabase dashboard (Authentication, Users).

## Add a pilot user

Full detail: [pilot-invitations.md](pilot-invitations.md).

1. In the Supabase project that the published app uses (gym-dev), open Authentication, Users, Add user, Create new user
2. Type the email of the person and a long random temporary password, at least 15 characters. A password manager can generate it
3. Check "Auto Confirm User" and create the user
4. Give the temporary password through a channel other than the one that announced the account. Never a group chat. Ask the person to delete the message
5. The person signs in and accepts the privacy consent when asked
6. The person opens My account, Security, and changes the temporary password
7. Check that the temporary password no longer works

## Rotate a leaked database password or key

Database password:

1. In Supabase, open the project that holds the secret, then Project Settings, Database, and reset its password
2. Copy the new Session pooler connection string from Connect
3. Replace the single `DATABASE_URL` line in `packages/db/.env.dev.local` or `packages/db/.env.qae.local`
4. Check the new value with a command that connects
   * `pnpm db:backup:qae` or `pnpm db:backup:dev` inside `packages/db` works
   * It writes an encrypted dump file and asks for a passphrase
   * Run `pnpm db:backup:verify -- <file>` on it. Delete the file if you do not need it
5. If another checkout uses the file through `QAE_ENV_FILE`, update that file too
6. If the value reached git, a chat or an issue, tell the owner. Remove it from where it was posted
7. Log what leaked, where, and when it was rotated

Keys:

* The publishable key is public by design. It ships to the browser
* The Supabase secret key is not used. If one was created, delete it in the Supabase dashboard
* To replace a publishable key, change `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in Vercel and in your local files, then redeploy. `NEXT_PUBLIC_` values are read at build time
* For gym-QAE, also update `E2E_SUPABASE_PUBLISHABLE_KEY` in `apps/web/.env.e2e.local`

## Sign out everywhere, and the access token limit

Decision: ADR 0032. Code: `apps/web/src/app/actions/sign-out-everywhere.ts`.

1. The person signs in on a device they trust
2. They open My account, Security, press "Sign out on all devices" and confirm
3. Every device, this one included, must sign in again
4. For a stolen device or a leaked password, they also change the password

Limits:

* The menu sign out closes only the current device
* "Sign out on all devices" revokes every refresh token. It does not revoke access tokens already issued
* A copied access token works until it expires. The default is one hour. See [auth.md](auth.md)
* Shortening the token lifetime is a Supabase dashboard setting that the owner changes

## Restore from a backup

Full detail: [backups.md](backups.md).

1. Never restore on top of gym-dev. Restore into a new, empty Supabase project in the same region
2. Open the encrypted file only with the passphrase kept apart from it
3. Follow the restore order in [backups.md](backups.md). Step 4 of that order always runs, even if step 3 fails halfway
4. Compare the table row counts, the policies and the grants with the source
5. Sign in with a test account and check that one person cannot see the data of another
6. Point the app variables to the new project and configure again the Auth providers, SMTP, CAPTCHA and redirect URLs. A backup does not hold them

## Respond to a Dependabot or audit alert

Rules: [CONTRIBUTING.md](../CONTRIBUTING.md) and [security.md](security.md). For a flaw with no fix yet: [zero-day-response.md](zero-day-response.md).

1. Read the advisory. Find out if our code reaches the affected part
2. If a fixed version exists, update it in a `chore/` or `fix/` branch. Dependabot PRs follow the same rules
3. For GitHub Actions, keep the full commit SHA and the version in a comment
4. Run `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build`
5. If no fix exists and the package is only a development tool, write the finding under "Known audit findings" in [security.md](security.md). `pnpm-workspace.yaml` holds the overrides
6. If code changes are needed, open an issue with the label `type: security`
7. Log the alert and the action in the Notion page "Boletin de ciberseguridad"

Notes:

* The audit step fails on high severity. Moderate findings are reviewed by hand
* New dependency versions wait 24 hours before they are installed (`minimumReleaseAge`)

## Raise the Node minimum

1. Read the Node.js security release you want to require
2. In `scripts/check-node-version.mjs`, change `MIN_NODE` and the comment that names the release
3. Run `node scripts/check-node-version.mjs` and `node --test scripts/check-node-version.test.mjs`
4. Update the version written in [setup.md](setup.md) and [setup.es.md](setup.es.md)
5. Open a PR. CI and the weekly security job run the same check and fail below the minimum
6. Tell the team to update their local Node

## Turn the CAPTCHA on

Full detail and checklist: [pilot-invitations.md](pilot-invitations.md), part 3. The order matters.

0. Merge and deploy the privacy notice that names Cloudflare, with its new version, see ADR 0012
1. Create a Cloudflare Turnstile widget for the Production domain only
2. In Vercel, add `NEXT_PUBLIC_TURNSTILE_SITE_KEY` for Production only, never Preview
3. Redeploy
4. Check `/es/login` and `/es/forgot-password` in Production, also at 320 px wide
5. Check the content policy report for new violations
6. Only then, in Supabase, open Authentication, Attack Protection, enable CAPTCHA protection and paste the secret key
7. Test sign in and the password change in My account
8. If sign in breaks, turn the CAPTCHA protection off in Supabase first

The secret key goes only in the Supabase dashboard. Never in the repository or in Vercel.

## Turn the release switch on

The switch is `NUTRITION_ENABLED`. Decision: ADR 0029, addendum. Code: `apps/web/src/lib/nutrition-switch.ts`. It is on in Production since 2026-11-30, see [release-switch.md](release-switch.md).

1. Wait for the written sign off of the health reviewer. See [nutrition-copy-review.md](nutrition-copy-review.md)
2. In Vercel, add `NUTRITION_ENABLED` for Production with the exact text `true`
3. Never use a `NEXT_PUBLIC_` name for it
4. Redeploy
5. Sign in and check that My account shows the nutrition block and `/app/nutrition` opens
6. To turn it off, remove the variable and redeploy

Each person still chooses to use nutrition. The preference is off by default.
