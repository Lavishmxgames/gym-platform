# ADR 0033: Dependency policy

Español: [0033-dependency-policy.es.md](0033-dependency-policy.es.md)

* Status: accepted, records the policy already in force on 2026-11-17. Amended on 2026-11-19 with the 7 day wait for the auth and data clients, on 2026-11-25 with the manual review of PGlite minor and major raises, on 2026-11-27 with the `@types/node` major ignore, and on 2026-12-07 when `next-intl` was raised to 4.16.3 as a security exception to the two week age rule for GHSA-xg96-vg5r-gpm6, with the young transitive packages reviewed by hand (issue 375), and on 2026-12-24 when `next-intl` was raised to 4.17.4 as a security exception for GHSA-xccw-x2vr-f6qm (non normalized pathnames served by the middleware), 7 days old, with the new `@eloqnt/*` packages (first published 2026-12-08, same maintainer, no install scripts) reviewed by hand, and on 2026-12-24 when Next.js was raised to ^16.5.2 (the lockfile resolves 16.5.3) for the December security release under the same exception, because 16.5.2 was 9 days old and the range 16.0.0 to 16.5.1 had five high severity advisories and two medium ones, with the new `@next/safe-image-optimization` package (published by Vercel, no install scripts, prebuilt binaries in optional packages) reviewed by hand (issue 2), and on 2026-12-24 when the Node.js floor was raised to 24.24.0 for the December security release (issue 24), and on 2026-12-24 when `next-intl` was raised to 4.17.5 as a security exception for GHSA-j99w-3q5v-q2cw, GHSA-j58q-rphr-6j2w and GHSA-c642-j4jg-pf7h (localized pathnames, a setting we do not use), 1 day old, with the same dependencies as 4.17.4 and no install scripts (issue 77)
* Date: 2026-11-17
* Supersedes: ADR 0003

## Context

* ADR 0003 pinned `next-intl` to 4.4.0 because of the Windows Application Control policy on the main machine
* PR #112 (merged on 2026-11-07) raised it to 4.14.9 to fix two advisories, and kept it exact
* Issue 375 raised it to 4.16.3 on 2026-12-07 for GHSA-xg96-vg5r-gpm6, before the two week wait, and kept it exact
* The rules that protect the supply chain were spread over several files and never written in one place
* This ADR records only what the files say today, it adds no new rule

## Decision

* Install scripts are denied by default. `allowBuilds` in `pnpm-workspace.yaml` sets `esbuild`, `@parcel/watcher` and `@swc/core` to `false`, each with a reason. A script is allowed only with a written reason
* New versions wait 24 hours. `minimumReleaseAge: 1440` (minutes) is set in `pnpm-workspace.yaml` and `CONTRIBUTING.md` states the same rule. The two week age rule is not enforced by pnpm and is checked by hand when a dependency is added or raised (`docs/e2e.md`)
* The auth and data clients, `@supabase/*`, `postgres` and `drizzle-orm`, wait 7 days from their publication before a raise is merged, unless the raise fixes a security advisory. They are excluded from the Dependabot group in `.github/dependabot.yml` and reviewed in their own PR. The 24 hour wait and the group stay for the other dependencies with a caret range
* PGlite runs the RLS and migration tests and embeds a PostgreSQL major: 0.5.16 has 18.6 and 0.6.0 has 19.0, while production is PostgreSQL 17. Its minor and major raises are reviewed by hand, and `.github/dependabot.yml` ignores them. Patches still arrive
* `@types/node` must match the Node runtime in `engines` (24.x). Its major raises are ignored in `.github/dependabot.yml` and made by hand together with a runtime change. Minor and patch raises still arrive
* Exact pins today: `next-intl` 4.17.5, `@playwright/test` 1.65.1 and `jsdom` 30.1.3 in `apps/web/package.json`, `jsdom` also in the `overrides` of `pnpm-workspace.yaml`, and `pnpm` 11.29.0 in `packageManager`. The other dependencies use caret ranges and `pnpm-lock.yaml` fixes what is installed
* `overrides` in `pnpm-workspace.yaml` lift development tools that still pull a package with an advisory (`esbuild` under `drizzle-kit`, `minimatch` under `eslint`), with the advisory named in a comment. `tldts-core` under `jsdom` is lifted from a partial release that npm marks as deprecated, with a selector that stops matching once `tldts` asks for a newer version
* Node.js: `engines` asks for `24.x` in the root and in `apps/web`. `scripts/check-node-version.mjs` fails below `MIN_NODE` (24.24.0 today) and runs in `ci.yml` and `security.yml`. Raise `MIN_NODE` when Node.js publishes a security release for the 24 line
* Audits: `pnpm audit --audit-level high` runs in `security.yml`, and `.github/dependabot.yml` checks npm and GitHub Actions every week
* GitHub Actions are pinned to a full commit SHA with the version in a comment

## Consequences

* Easier: one place to read the policy, and a reason for each exception
* Harder: an exact pin does not update by itself, so it needs a person to raise it
* Harder: if a file changes and this ADR does not, they drift apart. Change both in the same PR
* Reverse a rule only with a new ADR that names the rule and the reason
