Español: [CONTRIBUTING.es.md](CONTRIBUTING.es.md)

# Contributing

* Setup guide: [docs/setup.md](docs/setup.md)
* Code of conduct: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
* README: [README.md](README.md)
* Documentation index: [docs/README.md](docs/README.md)

## Hard rules

* Never add a co-author line, a signature or any mention of an AI tool to commits, PRs, issues, comments or reviews
* The local hook in `.githooks/commit-msg` and the Policy workflow in CI enforce this
* Turn the hook on once per clone: `git config core.hooksPath .githooks`
* Never commit the folder `Ejemplo referencia/` or any personal health data
* Access control lives in the database with row level security, never only in middleware or a proxy

## Language of the documents

* Every document is written in plain, polite, clear and short English, in `NAME.md`
* Next to it sits a Spanish counterpart, `NAME.es.md`, with the same structure and headings
* The Spanish text is natural neutral Spanish with accents and the letter n with tilde, not a machine translation
* Each file has one link line to its counterpart within its first 5 lines. ADRs put it right below the title
  * In the English file: `Español: [NAME.es.md](NAME.es.md)`
  * In the Spanish file: `English: [NAME.md](NAME.md)`
* ADRs are the exception. The Spanish counterpart has only the status, a short summary and the decision, in 2 to 4 lines. The long text stays English only
* Files that are data or templates have no counterpart: `docs/examples` and `docs/adr/0000-template.md`
* The Spanish counterpart is updated in the same PR as the English file

### Check the pairs

* Run `node scripts/check-docs-pairs.mjs` from the repository root
* It fails when a file has no counterpart, or when the first 5 lines have no link to it (`LINK_LINES = 5` in the script)
* The exempt files are listed in the header of the script
* It is not part of CI yet

## Writing style

* Polite, human, clear, short and concise
* Short sentences and short paragraphs, lines under about 200 characters
* Bullet points with `*`, never `-` and never long paragraphs
* No dashes as punctuation. A hyphen is fine inside compound words, file names, command flags and code
* No em dashes or en dashes, no emojis, no decorative symbols, no exclamation marks, no hype, no capital letters for shouting
* No history stories in reference docs, say what is true now
* PR bodies and review comments follow a different order: Spanish first, then English

## Commits

* Language: English
* Format: Conventional Commits, for example `feat(web): add workout log`
* Types: feat, fix, docs, chore, refactor, test, ci, perf, build
* One logical change per commit
* Short subject, up to 72 characters, imperative mood
* The hook checks the format and the attribution rule. The automatic message of a merge, such as `Merge branch 'main' into ...`, is exempt from the format check
* The 72 characters limit is by convention

## Branches

* `feat/short-name`, `fix/short-name`, `chore/short-name`, `docs/short-name`
* A `docs/` branch is never deployed by Vercel, so use it for documents only
* Work from an issue
* `main` is protected by a GitHub ruleset: only the owner merges into it. Changes go through pull requests and are squash merged
* `.github/CODEOWNERS` lists the owner of every path

## Pull requests

* Title format: `type(scope): English title / título en español`
  * A slash with one space on each side separates the two languages
  * Example: `docs(root): language convention / convención de idioma`
  * The Policy workflow checks this format
* No number needed in the title, GitHub adds `(#N)` at the end when squashing
* Body is bilingual: `## Resumen` first, then `## Summary`. Use the template in `.github/PULL_REQUEST_TEMPLATE.md`
* Link the issue with `Closes #n`
* Labels and milestone are copied from the issue the PR closes
  * The Policy workflow checks for a `type:`, an `area:` and a `phase:` label and a milestone
  * Add `risk: health data` only in the cases listed in the label usage section below
* Use `status: needs review` while waiting for a review and `status: blocked` when it cannot move
* Squash merge, CI must be green
* With many commits, the squash body explains the change in bullet points, it comes from the PR body

### When CI cannot run because of billing

* If every GitHub Actions job fails to start with the message about failed payments or the spending limit, it is a billing block and not a code failure
* The monthly free minutes can run out. They reset on the billing cycle date
* Without the owner's OK for that pull request, or a written delegation, the agent waits. With it, the agent may merge only if all of this holds, and waits if anything fails:
  * lint, typecheck, all tests and build pass locally on the exact head commit of the PR, after merging the latest `main` into the branch
  * an independent review approved the PR and its blocking items are fixed
  * the added lines were scanned for secrets, personal health data and `Ejemplo referencia/`, and the commits and the PR body follow the commit and attribution rules
  * a migration was rehearsed on gym-QAE and audited, then applied to gym-dev before the merge
* When billing is fixed, CI runs again, and any failure is fixed in a new PR
* The merge and the reason are logged in the Notion log

## Reviews and comments

* Every review comment is written in Spanish first, then in English
* An independent review is done by a separate reviewer agent, and by a human when one is available
* Example:

```
ES
* Gracias por el cambio. ¿Podrías validar este campo antes de guardarlo?

EN
* Thanks for the change. Could you validate this field before saving it?
```

## Security routine

* Every day, security news and advisories for our stack are reviewed: Next.js, npm, Supabase, GitHub Actions, authentication and health data
* Each review is logged in the Notion page "Boletin de ciberseguridad" with sources and concrete actions
* The Notion workspace is private
* Actions that need code become issues labeled `type: security`
* Reports are received, ranked and fixed as in [docs/vulnerability-triage.md](docs/vulnerability-triage.md)
* Every security fix ships with a regression test that fails without it, in the same pull request
  * The Policy workflow fails a `type: security` or `fix(security)` pull request that changes code and no test
  * A fix made in a temporary private fork is checked by hand, since no workflow runs there
  * A fix that cannot be tested says why in the body, on a line that starts with `Sin prueba de regresión:` or `No regression test:`
* GitHub Actions are pinned to a full commit SHA with the version in a comment
* New dependency versions wait 24 hours before being installed, see `minimumReleaseAge` in `pnpm-workspace.yaml`

## Database access rule

* No SQL concatenation, parameters only. A reviewer rejects a change that joins text into a query
* The app talks to PostgreSQL through the Supabase client (`from`, `rpc`, with values as arguments) and the scripts use tagged templates of postgres.js. Both send every value as a parameter
* Not allowed: `unsafe`, `sql.raw`, `.or()` or `.filter()` strings with a person's text, a table or function name taken from input, a SQL string built with `${}` or `+`
* In SQL functions, never run a text built from an argument. If dynamic SQL is truly needed, use `format` with `%I` for names and `%L` for values, and say why in the PR
* Every `SECURITY DEFINER` function sets `search_path = ''`
* A LIKE pattern from a person escapes `\`, `%` and `_` first
* `packages/db/src/sql-guard.test.ts` fails on these shapes. An exception goes into its allowlist with a written reason
* A new server action that stores free text adds its case to `apps/web/src/app/actions/sql-injection.test.ts`. A new table or function that takes free text adds its case to `packages/db/src/sql-injection.test.ts`
* Details: [docs/security.md](docs/security.md)

## Issues and labels

* Use the templates, one per type
* Labels: `type:`, `area:`, `priority:`, `phase:`, and `status:` or `risk:` when it applies
* The script `scripts/setup-github.sh` creates the project labels and the milestones. The GitHub default labels are not used. Dependabot pull requests get `type: chore` and `area: infra`
* Every issue belongs to a milestone that matches a roadmap phase

### Label usage

* The labels that start with `type:`, `area:`, `priority:` and `phase:` are the project scheme. The GitHub default labels such as `bug` and `enhancement` are not used
* `status: needs review` is for pull requests only. Remove it when the review is approved or the pull request is merged
* `status: blocked` is for issues and pull requests that cannot move
* `status: needs owner` is for issues that wait for the owner: credentials, the Supabase panel, a decision or a design approval
* `tanda: NAME` puts an issue in a work batch. One per issue. See [docs/work-batches.md](docs/work-batches.md)
* `risk: health data` means the change needs the independent security review. Put it on the issue first, then copy it to the pull request
* Apply `risk: health data` only when the change does one of these:
  * adds, changes or removes a table or column that holds health data: body metrics, nutrition logs, workouts performed, targets, pain or injury notes
  * changes row level security policies, grants or roles on such a table
  * changes how that data is read, exported, deleted, shared with a coach, or sent to a third party or to the AI
  * adds or changes code that reads or writes that data, including paths that use the service role key or a security definer function
  * changes coach access or consent, sign up consent, or role assignment
  * changes logging, analytics or error reporting in a way that could capture that data
* Do not apply it to interface copy, styling, translations, docs, dependency updates, or tests that touch no real data path
* When in doubt, add it. The reviewer may also add it to a pull request that missed it
