Español: [supply-chain-and-installers.es.md](supply-chain-and-installers.es.md)

# Files and installers

* Review of the risk of a file or program that looks legitimate but runs harmful code. Issue 34, item 3 of the threat list
* It covers the files the app receives, and what is installed on work machines and where it comes from
* It lists controls. It says nothing about the live state of any machine or dashboard
* Related: [security.md](security.md), [secrets-inventory.md](secrets-inventory.md), [backups.md](backups.md), [setup.md](setup.md)

## 1. Files the app receives

* The app has no upload to storage. No storage bucket is created by the migrations, see `packages/db/src/storage-buckets.test.ts`
* No route takes a file. The only API route that accepts a body from the public is the CSP report endpoint
* The account export takes a POST from a form with no file. The auth callback and the manifest route are GET and take no file
* Every file is read in the browser as text and sent to a server action as a string. The server reads it again and never stores the file itself

| Input | Where | Type | Size | Content |
| --- | --- | --- | --- | --- |
| Routine import | `components/program-import.tsx`, `actions/program-import.ts`, `program-import-parse.ts` | The picker accepts `.json`, `.md`, `.markdown` and plain text. It is a hint only, the server judges the text | 200,000 bytes, checked before reading in the browser and again on the server. At most 3,000 lines | Nesting depth is counted before parsing. `__proto__` is refused. A strict zod schema with caps. Unsafe characters are refused. Nothing is evaluated or fetched. The database function checks the stored plan again |
| Nutrition import | `components/nutrition/import-form.tsx`, `actions/nutrition-import.ts`, `nutrition-import-parse.ts` | Same picker and same rule | 100,000 bytes, at most 10,000 lines, 4,000 characters per line, checked in the browser and on the server | Depth at most 8. Reserved and duplicate keys are refused. One strict zod schema for JSON and markdown. Errors are codes and lines, never text of the file. The file is not stored or logged |
| Decisions of the import | `actions/program-import.ts` | A JSON string in a hidden field | 100,000 characters, at most 400 entries | Parsed inside zod, then each entry is a uuid or a fixed action |
| CSP report | `app/api/csp-report/route.ts` | Public JSON | 8 KiB, read as a stream and cut | Only known fields are kept, query strings are dropped, ids are masked, log lines per minute are capped |
| Encrypted backup restore | `packages/db/scripts/verify.mjs`, `restore-check.mjs` | A local file, owner only, not reachable from the web. The name must match `gym-dev-<date>.dump.gpg` or `gym-qae-<date>.dump.gpg` | Not limited, it is the owner's own file | gpg must end with exit 0, which proves the file is intact. Decrypted data goes into a pipe, never to a file |

### Planned hardening, neutral

* Set `serverActions.bodySizeLimit` explicitly in `apps/web/next.config` to a value that matches the largest import. Today the framework default applies and the zod limits already cap each field
* Add a test that every server action reading a `file` field has a size cap in its schema
* Both items are tracked in [issue 227](https://github.com/Lavishmxgames/gym-platform/issues/227). No gap was found that needed an urgent fix

## 2. Scripts that download or run code

* No script, hook, workflow or setup doc downloads and runs code in one step
* `packages/db/src/supply-chain.test.ts` scans the root and package scripts, `.githooks`, the workflows, the docs and every `package.json`
* It fails on a download piped into a shell or an interpreter, on `npx`, `pnpm dlx` or `npm exec` of a package without an exact version, and on a GitHub Action not pinned to a full commit SHA
* It reads text only. A command typed by hand on a machine is outside its reach
* Docs and comments are scanned too, so a doc cannot show a bad example, not even inside a code fence

## 3. What is installed on work machines

| Tool | Where it comes from | How it is fixed |
| --- | --- | --- |
| Node.js 24 | The official release channel of your choice. The repository does not install it | `engines` in `package.json` and the floor `MIN_NODE` in `scripts/check-node-version.mjs`. CI fails below the floor. There is no `.nvmrc` |
| pnpm | `pnpm/action-setup` in CI. On a machine, the owner installs it | `packageManager` in `package.json` is `pnpm@11.29.0` |
| Dependencies | The npm registry, through `pnpm install` | `pnpm-lock.yaml`, `pnpm install --frozen-lockfile` in CI, `minimumReleaseAge` of 24 hours, install scripts denied by default with `allowBuilds` |
| Chromium for the end to end tests | `pnpm --filter @gym/web e2e:browsers`, which runs `playwright install chromium` | The Playwright version is an exact pin, `@playwright/test` 1.65.1 |
| gitleaks | CI uses `gitleaks/gitleaks-action` pinned to a SHA. On a machine, the official releases page, see [setup.md](setup.md) | `scripts/check-local.sh` fails when it is missing, unless `ALLOW_SKIP_GITLEAKS=1` is set |
| PostgreSQL client tools 17 or newer | The PostgreSQL packages of the operating system or the official installer | The scripts in `packages/db/scripts` look for `pg_dump` and `pg_restore` in fixed folders if they are not on PATH. See [backups.md](backups.md) |
| gpg | The operating system, or Git for Windows | Called with fixed flags, the passphrase goes through standard input only, see [backups.md](backups.md) |
| Git hooks | The folder `.githooks`, turned on with `git config core.hooksPath .githooks` | Reviewed as code. The hook has no network access |

## 4. Integrity measures that exist

* Lockfile committed, installed with `--frozen-lockfile` in CI
* The Supabase root certificate in `packages/db/certs` was downloaded from the address Supabase publishes and compared with the chain its pooler serves. `packages/db/src/tls.test.ts` pins its fingerprint, see [ADR 0049](adr/0049-verified-tls-for-every-connection.md)
* `minimumReleaseAge` of 1,440 minutes in `pnpm-workspace.yaml`, and a `cooldown` of 1 day in Dependabot
* Install scripts denied by default, each exception has a written reason
* Overrides for known advisories, with the reason in comments
* Every GitHub Action pinned to a full commit SHA with the version in a comment, updated by Dependabot with a cooldown
* Workflows with least privilege tokens, see [security.md](security.md)
* `pnpm audit --audit-level high` and gitleaks on pull requests, pushes to main and weekly
* CODEOWNERS covers the workflows and the tool configuration files

## 5. Owner checks

* The repository cannot show these. Only the owner can read them
* Which Node.js, pnpm, gitleaks, PostgreSQL client and gpg versions are installed on each work machine, and that they came from the official source
* That the binary of gitleaks was checked against the checksums of its release page when it was downloaded
* The setting of the repository under Settings, Actions, General, that limits which actions may run, and the default workflow token permission
* That the Dependabot alerts and security updates are on
* Run `node scripts/check-node-version.mjs` and `gitleaks version` on each machine from time to time
