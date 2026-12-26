Español: [supply-chain.es.md](supply-chain.es.md)

# Supply chain controls

* Review of the defense against an infected npm package or GitHub Action. Issue 50, item 19 of the threat list
* It checks every control of [ADR 0033](adr/0033-dependency-policy.md) against the repository and says how each one is tested
* Checked on 2026-12-26. The state of GitHub settings was read with the API on that day
* Related: [security.md](security.md), [supply-chain-and-installers.md](supply-chain-and-installers.md) (files and installers), [vulnerability-triage.md](vulnerability-triage.md), [zero-day-response.md](zero-day-response.md), [secrets-inventory.md](secrets-inventory.md)

## 1. What was verified

* The guard tests are `packages/db/src/supply-chain-controls.test.ts` and `packages/db/src/supply-chain.test.ts`. They read files only and run on Windows and Linux
* "Gap fixed" means this review changed something. Everything else already held

| Control | Where | Result | Guard |
| --- | --- | --- | --- |
| Install scripts denied | `allowBuilds` in `pnpm-workspace.yaml`: `esbuild`, `@parcel/watcher` and `@swc/core` are `false`, each with a reason | Holds. The installed tree has exactly those packages with an install script, and `pnpm ignored-builds` lists them | No entry may be `true`, each needs a comment, no `onlyBuiltDependencies` or `dangerouslyAllowAllBuilds`, and any installed package with an install script must be listed |
| 24 hour wait | `minimumReleaseAge: 1440` | Holds | At least 1440, no `minimumReleaseAgeExclude` |
| Exact versions | `next-intl`, `@playwright/test` and `jsdom` in `apps/web/package.json`, `pnpm` in `packageManager` | Holds | Exact `x.y.z` for each |
| Frozen lockfile | `pnpm install --frozen-lockfile` in `ci.yml` and `security.yml` | Holds | Every `pnpm install` in a workflow has the flag, no `npm install` or `yarn install` |
| Weekly audit | `security.yml`, cron on Mondays 06:00 UTC, and on every pull request and push to main | Holds. `pnpm audit --audit-level high` reports no known vulnerability | The schedule and the audit step must exist |
| Registry signatures | `pnpm audit signatures` | Gap fixed: it was not run. It checks the ECDSA signature of every installed package, 386 verified today. It takes about 8 seconds. Added to `security.yml` and `scripts/check-local.sh` | The step must exist |
| Dependabot | `.github/dependabot.yml`: npm and github-actions, weekly, `cooldown` of 1 day, minor and patch grouped, majors alone, pins and auth and data clients out of the group | Holds | Both ecosystems, weekly, cooldown, groups, and the excluded names |
| CODEOWNERS | `.github/CODEOWNERS`: `*`, `/.github/`, `/scripts/`, `/pnpm-workspace.yaml` | Gap fixed: the lockfile and the manifests were covered only by the catch all line. They have their own lines now | The listed paths must be in the file |
| Workflow permissions | `permissions: contents: read` at the top of every workflow, plus `pull-requests: read` in `policy.yml` and `security.yml` | Holds. The default token of the repository is read only | Every job has permissions, no `write-all`, no `read-all`, no write permission |
| Fork safety | The workflows run on `pull_request` and `push`. Policy takes the title and body through `env`, never inline | Holds. No `pull_request_target` and no `workflow_run`. The only secret is the automatic `GITHUB_TOKEN` | No `pull_request_target`, no `workflow_run`, no secret other than `GITHUB_TOKEN` |
| Checkout without the token | `persist-credentials: false` on every `actions/checkout` | Gap fixed: the token stayed in `.git/config` during the job, so a later step or package could read it. No job pushes | Every checkout step needs the setting |
| SHA pinning | Every `uses:` is a full 40 character SHA with the version in a comment | Holds | SHA and a comment that starts with `v` and a number |
| Allowed actions | See section 2 | Holds, no mismatch | Every action must be `actions/*`, `github/*`, `gitleaks/gitleaks-action` or `pnpm/action-setup` |
| Our own scripts | No `preinstall`, `install`, `postinstall`, `prepare` or `prepack` in any `package.json` | Holds | Fails if one appears |
| Dependency sources | No git, URL, file or link dependency, only registry versions and `workspace:*` | Holds | Fails on any other spec |
| Registry setting | No `.npmrc`, no `registry` in `pnpm-workspace.yaml`, the default is `https://registry.npmjs.org/` | Holds | Fails on another registry |
| Lockfile integrity | 420 locked packages, each resolved by an `integrity` hash only. No tarball URL, no git commit, no directory | Holds | Fails on any other shape of `resolution` and on any URL outside a `deprecated` message |
| Recent new dependencies | The packages added by the December security raises (`@eloqnt/*` and `@next/safe-image-optimization`) are reviewed by hand in ADR 0033 | Holds. No install script in them | The install script guard |

## 2. Allowed actions

* Read with `gh api repos/Lavishmxgames/gym-platform/actions/permissions` and `.../actions/permissions/selected-actions` on 2026-12-26
* Setting: allowed actions are "selected", GitHub owned actions are allowed, verified creators are not allowed, and pinning to a full SHA is required by the repository (`sha_pinning_required: true`)
* Patterns allowed: `gitleaks/gitleaks-action@*` and `pnpm/action-setup@*`

| Action used | Allowed by | Version in the workflows |
| --- | --- | --- |
| `actions/checkout` | GitHub owned | v7 |
| `actions/setup-node` | GitHub owned | v7 |
| `pnpm/action-setup` | Pattern | v6.1.1 |
| `gitleaks/gitleaks-action` | Pattern | v3.0.0 |

* No mismatch: every action used is allowed and every allowed pattern is used
* Other settings read the same day: the default workflow token is `read`, workflows cannot approve pull requests, workflows from every external contributor wait for approval, Dependabot alerts and security updates are on, secret scanning and push protection are on
* The test keeps a copy of the allowed list. When the setting changes, change the test in the same PR

## 3. Direct dependencies and where to watch them

* Every direct dependency of the three `package.json` files and the root one. A test fails when a dependency is missing from this table
* GitHub advisories of a repository: `https://github.com/OWNER/REPO/security/advisories`. Releases: `https://github.com/OWNER/REPO/releases`
* OSV by package: `https://osv.dev/list?q=PACKAGE&ecosystem=npm`
* The command line version used by the watch agent: `gh api "/advisories?ecosystem=npm&affects=PACKAGE"`
* Also automatic: Dependabot alerts of the repository, and `pnpm audit` every week

| Package | Used in | Repository (OWNER/REPO) | Pin |
| --- | --- | --- | --- |
| `next` | web | vercel/next.js | caret |
| `next-intl` | web | amannn/next-intl | exact |
| `react` and `react-dom` | web | facebook/react | caret |
| `@supabase/supabase-js` | web | supabase/supabase-js | caret, 7 days |
| `@supabase/ssr` | web | supabase/ssr | caret, 7 days |
| `zod` | web, shared | colinhacks/zod | caret |
| `tailwindcss` and `@tailwindcss/postcss` | web | tailwindlabs/tailwindcss | caret |
| `postcss` | web | postcss/postcss | caret |
| `@playwright/test` | web | microsoft/playwright | exact |
| `jsdom` | web | jsdom/jsdom | exact |
| `@types/node`, `@types/react` and `@types/react-dom` | web | DefinitelyTyped/DefinitelyTyped | caret |
| `vitest` | root, web, db | vitest-dev/vitest | caret |
| `drizzle-orm` | db | drizzle-team/drizzle-orm | caret, 7 days |
| `drizzle-kit` | db | drizzle-team/drizzle-orm | caret |
| `postgres` | db | porsager/postgres | caret, 7 days |
| `@electric-sql/pglite` | db | electric-sql/pglite | caret, minor and major by hand |
| `eslint` and `@eslint/js` | root | eslint/eslint | caret |
| `typescript-eslint` | root | typescript-eslint/typescript-eslint | caret |
| `typescript` | root | microsoft/TypeScript | caret |
| `turbo` | root | vercel/turborepo | caret |

* Tools outside npm that run code in our machines or in CI: Node.js (`nodejs/node`, advisories on nodejs.org), pnpm (`pnpm/pnpm`), gitleaks (`gitleaks/gitleaks`), and the four actions of section 2
* The daily review is read only. The agent `.claude/agents/security-watch.md` (issue 68) prepares the entry and the owner or the coordinator publishes it, see [agents-and-review.md](agents-and-review.md)
* An advisory that applies becomes an issue with `type: security`, see [vulnerability-triage.md](vulnerability-triage.md)

## 4. First bulletin entry

Ready to paste into the Notion page "Boletin de ciberseguridad":

```
2026-12-26 Supply chain review (issue 50)
* Checked: install scripts denied (3 packages listed, all false), 24 hour wait, exact pins, frozen lockfile in CI, weekly audit, Dependabot, CODEOWNERS, workflow permissions, SHA pinning, allowed actions
* Result: all controls hold. pnpm audit at high level: no known vulnerabilities. 386 packages with verified registry signatures. 420 locked packages, all from the npm registry by integrity hash
* Fixed: registry signature check added to the weekly audit, checkout no longer keeps the token, lockfile and manifests have their own CODEOWNERS lines, new guard tests for every control
* Allowed actions: the repository setting matches the four actions in use, SHA pinning is required by the repository
* Daily review: table of direct dependencies with the repository to watch is in docs/supply-chain.md, section 3
* Open for the owner: see the checklist in docs/supply-chain.md
```

## 5. Owner checklist

* Only the owner can read or change these. The repository cannot show them
* [ ] Settings, Actions, General: confirm the allowed list still equals section 2 after any new action
* [ ] Settings, Rules: the ruleset "Only the owner merges into main" only restricts updates. Decide whether to require code owner review for `.github`, the lockfile and the manifests. It needs a second reviewer, so it waits for a second maintainer
* [ ] Two factor authentication with a security key or an authenticator on the GitHub account, and on the npm account if one is ever created
* [ ] Dependabot alerts email or notifications reach the owner
* [ ] On each work machine: Node.js, pnpm, gitleaks, PostgreSQL client and gpg come from the official source, see [supply-chain-and-installers.md](supply-chain-and-installers.md)
* [ ] Daily: paste the bulletin entry of the watch agent into Notion

## 6. Open points

* The daily review has no automation of its own yet. The agent of issue 68 prepares the entry, a person publishes it
* `pnpm audit --audit-level high` hides moderate and low advisories. The watch agent says so in the entry
* The two week age rule of the e2e docs is checked by hand, pnpm only enforces the 24 hours
* The audit and the signature check need the network. If the registry is down, the CI job fails and is re run
* A package can be infected and pass the 24 hour wait. The signatures prove who published it, not that the code is good. Install scripts being denied limits the damage, a hostile package that runs only when imported is not stopped by these controls
