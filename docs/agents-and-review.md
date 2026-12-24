Español: [agents-and-review.es.md](agents-and-review.es.md)

# Agents and review

How work runs in this repository. The binding rules are in [CONTRIBUTING.md](../CONTRIBUTING.md) and `CLAUDE.md`.

## How work runs

* Plan in issues. Use the templates in `.github/ISSUE_TEMPLATE`, one per type
* Every issue has the labels `type:`, `area:` and `phase:`, and a milestone that matches a roadmap phase
* Work in a branch named `feat/`, `fix/`, `chore/` or `docs/` plus a short name
* Open a pull request that closes the issue with `Closes #n`
* Merge by squash through the pull request. Never push to `main`
* `main` is protected by a GitHub ruleset: only the owner merges into it. Changes go through pull requests and are squash merged
* `.github/CODEOWNERS` lists the owner of every path
* Decisions that are costly to reverse go into an ADR in `docs/adr/`
* Access control lives in the database with row level security, never only in middleware or a proxy
* Prescribed data stays separate from performed data
* Roles exist from day one: user, coach and admin

## Agent roles

The roles live in `.claude/agents/*.md`. Each file has a name, a description, a list of tools and the rules of the role.

* `dev`: implements issues in the monorepo with tests, migrations and small commits
  * Tools: Read, Write, Edit, Grep, Glob, Bash
  * Follows the existing patterns, keeps the change small and validates inputs with zod
  * Opens the pull request with the template and keeps it green
* `tech-lead`: plans work, writes ADRs and reviews pull requests for design
  * Tools: Read, Grep, Glob, Bash, WebSearch, WebFetch
  * Turns goals into small issues with acceptance criteria, labels and a milestone
  * Writes an ADR with at least two alternatives for each decision that is costly to reverse
  * Rejects pull requests without tests for new behavior and flags any change that forces a paid service
* `reviewer-qa-security`: reviews quality, tests and application security
  * Tools: Read, Grep, Glob, Bash. It has no Write or Edit tool, so it is read only by role
  * Bash is still available, so the read only rule is also an instruction
  * Used before merging any pull request, especially for auth, database, roles and health data
* `reviewer-legal-privacy`: first pass legal and privacy review for features with health data
  * Tools: Read, Grep, Glob, Bash, WebSearch, WebFetch. Read only by role
  * Compares the privacy notice and consent texts with what the code does, and prepares the questions for a lawyer
  * It is not a lawyer: it gives no legal advice, cites every source with its date and marks what a person must confirm
* `reviewer-health`: first pass review of health and exercise content, evidence and safety texts
  * Tools: Read, Grep, Glob, Bash, WebSearch, WebFetch and the PubMed and Consensus search tools. Read only by role
  * Checks the evidence behind a suggestion, the wording and the warning signs, and prepares the questions for a health professional
  * It is not a clinician: it gives no medical advice and marks what a person must confirm
* All roles follow CONTRIBUTING.md, write comments in Spanish first and then English, and never add attribution to commits, PRs or comments

## Independent review

* An independent review is done by a separate reviewer agent, and by a human when one is available
* The reviewer is not the agent that wrote the change
* Add the label `risk: health data` only for the cases listed in the label usage section of [CONTRIBUTING.md](../CONTRIBUTING.md)
* Use `status: needs review` while waiting and `status: blocked` when the pull request cannot move

What the reviewer checks:

* Correctness: edge cases, error handling and race conditions
* Tests: new behavior is covered and the tests are deterministic
* Security based on OWASP: injection, broken access control, auth and session handling, SSRF, unsafe deserialization and vulnerable dependencies
* Access control: every query checks the role and the ownership, and a coach only sees clients who accepted
* Database: row level security on tables with personal data
* Privacy: health data is minimized, never logged and deletable on request
* Secrets: none in code, history or logs
* i18n: no hardcoded user facing text
* Accessibility and performance basics for UI changes
* What is missing: tests, error paths, permission checks and rollbacks

Findings:

* Each finding is labeled blocking, suggestion or question
* Blocking means the pull request cannot be merged until the point is fixed
* A suggestion or a question does not block. It separates what must change from a preference
* The reviewer approves only when no blocking finding is open and CI is green
* When CI cannot run, the reviewer approves only if the conditions of the billing section of CONTRIBUTING.md hold and it has seen evidence of the local checks on the exact head
* Otherwise it does not approve and says which condition is missing

How findings are applied:

* The author fixes each blocking finding in a new commit on the same branch
* The head commit changes, so the local checks run again on the exact new head (see the billing section below)
* The reviewer looks at the fixes before approving

## Review comment format

* Every review comment is written in Spanish first, then in English
* Short, polite, with bullets using `*` and no dashes as punctuation
* Explain the risk and show the fix, and never shame

```
ES
* Gracias por el cambio. ¿Podrías validar este campo antes de guardarlo?

EN
* Thanks for the change. Could you validate this field before saving it?
```

## When CI cannot run because of billing

* If every GitHub Actions job fails to start with the message about failed payments or the spending limit, it is a billing block and not a code failure
* The monthly free minutes can run out. They reset on the billing cycle date
* The agent decides whether to merge or wait. It may merge only if all of this holds, and waits if anything fails:
  * Lint, typecheck, all tests and build pass locally on the exact head commit of the pull request, after merging the latest `main` into the branch
  * An independent review approved the pull request and its blocking items are fixed
  * The added lines were scanned for secrets, personal health data and `Ejemplo referencia/`
  * The commits and the PR body follow the commit and attribution rules
  * A migration was rehearsed on gym-QAE and audited, then applied to gym-dev before the merge
* The local checks are the same ones CI runs: `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build`
* When billing is fixed, CI runs again, and any failure is fixed in a new pull request
* The merge and the reason are logged in the Notion log

## Migrations

* An agent never applies a migration to any real database, gym-dev and gym-QAE included
* The rehearsal on gym-QAE and the apply to gym-dev belong to the owner flow
* The procedure is in [migrations.md](migrations.md): rehearse on gym-QAE, audit, back up gym-dev, apply to gym-dev before the merge, verify and log
* Reversible means the migration header has a rollback note in SQL. No tool runs it for you
* A backup of gym-dev comes before each migration. See [backups.md](backups.md)

## Daily security review and the Notion log

* Every day, security news and advisories for our stack are reviewed: Next.js, npm, Supabase, GitHub Actions, authentication and health data
* Each review is logged in the Notion page "Boletin de ciberseguridad" with sources and concrete actions
* Actions that need code become issues with the label `type: security`
* The Notion workspace is private. It holds the project log, the handoff page and the cybersecurity bulletin
* Log in the project log what was learned or decided, each merge made under the billing clause, each migration and each backup

## Commits and pull requests

Commits:

* In English, with Conventional Commits: `type(scope): subject`
* Types: feat, fix, docs, chore, refactor, test, ci, perf and build
* One logical change per commit, with a subject of up to 72 characters in the imperative mood
* Turn on the hook once per clone: `git config core.hooksPath .githooks`

Pull requests:

* Title: `type(scope): English title / título en español`, with a slash and one space on each side
* Body: `## Resumen` first, then `## Summary`, using `.github/PULL_REQUEST_TEMPLATE.md`
* Labels and milestone are copied from the issue the pull request closes
* The Policy workflow checks the title, the two sections, the labels and the milestone
* Squash merge. The squash body comes from the PR body

Never:

* Add a co-author line, a signature or a mention of an AI tool to commits, PRs, issues, comments or reviews
* Commit the folder `Ejemplo referencia/` or any personal health data
* Write a password, a key or a connection string in a chat, an issue, a PR or a commit

## Words the commit hook rejects

* `.githooks/commit-msg` rejects a message that contains, in any letter case: `co-authored-by`, `claude`, `anthropic`, `generated with` or the robot emoji
* The Policy workflow checks the same words in the PR title, the PR body and every commit message
* The hook does not block the bare word AI, but the rule against mentioning an AI tool still applies
* The hook also rejects a first line that is not in the form `type(scope): subject`, with a subject of at least 3 characters
* The scope uses only lowercase letters, digits and hyphens
* In files, the `.claude/agents` role files and this document may describe the reviewer agent role factually, with plain words
