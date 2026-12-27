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
  * Opens the pull request with the template and keeps it green, with labels and milestone set at creation
  * Before the last push it runs `git fetch`, rebases on `origin/main`, reruns the checks of the touched area and classifies new tables, views and definer functions in the RLS matrix and definer scope tests
* `tech-lead`: plans work, writes ADRs and reviews pull requests for design
  * Tools: Read, Grep, Glob, Bash, WebSearch, WebFetch
  * Turns goals into small issues with acceptance criteria, labels and a milestone
  * Writes an ADR with at least two alternatives for each decision that is costly to reverse
  * Rejects pull requests without tests for new behavior and flags any change that forces a paid service
  * Closes a usage test issue only with a comment that names the inputs and the evidence for each criterion, and says in the readiness check which items existing tests or docs already cover
* `qa`: designs the test plan, finds edge cases and checks results against an independent reference
  * Tools: Read, Write, Edit, Grep, Glob, Bash
  * Writes and edits tests only and does not change the code under test: it reports the defect to `dev`
  * Breaks the code on purpose to see the test fail, then restores it. Returns its report to the caller and never merges or approves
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
* `security-watch`: gathers public security advisories for the daily review and prepares the bulletin entry
  * Tools: Read, Grep, Glob, Bash, WebSearch, WebFetch. Read only by role
  * Checks the direct dependencies, `pnpm audit`, Next.js, Node.js, Supabase and GitHub Actions against our versions, and proposes a concrete action
  * It never writes to Notion or opens issues: the caller publishes. A finding about our own code is never written down, it goes private
* All roles follow CONTRIBUTING.md, write comments in Spanish first and then English, and never add attribution to commits, PRs or comments

## Skills

Project skills live in `.claude/skills/<name>/SKILL.md`. They are text and are reviewed like code (`.claude/` has a code owner).

* `gym-ui-craft`: UI craft for `apps/web`. It is subordinate to `CLAUDE.md`, `CONTRIBUTING.md` and ADR 0014, and says so in its precedence section
* A project skill has no scripts, no hooks and no downloads. A skill that needs any of those goes through an ADR first
* Third party skills are never copied into this repository. Vet them read only, pin them to a commit and keep them in the user folder of each machine, never updated with `git pull`
* A skill that changes the design rules changes in the same pull request as the ADR that sets them

## How an issue flows

* `tech-lead` makes sure the issue is ready, see [work-batches.md](work-batches.md)
* `dev` works it in a branch and opens the pull request
* `qa` verifies it and returns its report to the caller, who posts it in the pull request
* `dev` fixes the blocking findings
* `reviewer-qa-security` does the final independent review
* The owner confirms and the pull request is squash merged
* `reviewer-legal-privacy` and `reviewer-health` join before a feature with health data opens to the pilot
  * `reviewer-legal-privacy` also joins for any change to the privacy notice, the consent box or the provider list
* Both return the report to the caller
  * The caller keeps the full private version outside the repository and posts only a summary safe for a public repository
  * Human confirmation is recorded in the issue, never by the agent
* Each step is asked for in plain words, for example "Work issue 64 with dev" or "Have the reviewer check pull request 80"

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

Severity of findings:

* Blocking:
  * missing or weak access control on a table, function or route with health data
  * a secret or real health data in the repository
  * a migration without a rollback note
  * a wrong value, or one that goes missing without a warning, that can reach a result
  * a check that is red or was not read
* Suggestion: names, structure, an extra test for an unlikely edge, and wider coverage that can wait for a follow up issue
* Question: something the author must explain. It does not block
* Denial of service:
  * blocking when one request of realistic size, from an anonymous or a signed in person, can hang the server, exhaust memory or lock a table
  * a suggestion when it needs far more traffic than the pilot has. Traffic floods and bots have their own issues
* A partly met criterion is blocking. It is not blocking only when all of this holds:
  * the pull request says what is missing
  * it uses `Refs` instead of `Closes` or names a follow up issue
  * no result depends on the missing part
  * the owner accepts it
* Pull request 60 and issue 63 are an example of a partly met criterion that does not block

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

## Finding shape

* Reviewers, `qa` and `tech-lead` (when reviewing) report each finding with the same fields:
  * id
  * finding
  * evidence, with file and line
  * severity: blocking, suggestion or question
  * who confirms
  * public or private
* `reviewer-legal-privacy` keeps its High, Medium and Low scale, read as blocking for the opening, blocking before opening and suggestion
* `reviewer-health` and `reviewer-legal-privacy` keep their table and add their own columns (source and date, risk) to these fields
* Every report ends with a one line verdict in Spanish and in English
* `reviewer-health` and `reviewer-legal-privacy` also end with "Inputs read" (paths), "Searches made" (generic queries or none), "Not reviewed" and "Open sign-offs"
  * Open sign-offs are listed and never marked as confirmed by the agent: the caller asks the human
* A finding already known from an earlier pass is cited as N-k (issue N, item k). The questions for the human end in the questions issue the caller names, with `status: needs owner`. Who may sign is set by role and recorded without names
* A private finding: a real flaw goes only through the private channel in [SECURITY.md](../SECURITY.md)
  * The public summary says only "a private finding exists, use the SECURITY.md channel", with no detail
  * Reports describe controls, never flaws, because the repository is public. This holds for every reviewer and for `security-watch`

## Hand off without a pull request

* When the caller has no pull request yet, the report gives:
  * the branch and the commit
  * what changed
  * what was verified and against what, and what was not verified
  * what is still needed before the pull request
* A review without a pull request or without a QA report still reads the diff against `origin/main` and says which of the three is missing: pull request, CI or QA report
* The verdict then holds only for that commit and is not an approval

## Report language to the caller

* A report to whoever called the agent is written in Spanish first, then in English, like a comment
* Anything published on GitHub follows the same order

## Who publishes and who merges

* Reviewer agents return the report to whoever called them. They do not post comments, open issues or merge, even when they have `Bash`
* The caller posts the verdict as a comment, Spanish first, then English, and names the exact commit it covers
* "Approves" in this document means a verdict with no blockers in the report. It is not the approve button of GitHub
* Nobody merges without the explicit OK of the owner for that pull request
* The billing section below sets the conditions for when CI cannot run
* It does not replace that OK, unless the owner delegates in writing, see [work-batches.md](work-batches.md)

## State of the checks

* Read the latest result of each check and not the summary of the pull request. `gh pr view N --json statusCheckRollup` lists every run, and the latest run of each name counts
* `policy` can fail on the first run when it starts before GitHub applies the labels. The later runs pass. Check that the latest one is green before merging
* `mergeable` can say `UNKNOWN` for a few seconds after `main` moves. Ask again
* Add labels to a pull request with the REST API: `gh api -X POST repos/OWNER/REPO/issues/N/labels -f 'labels[]=NAME'`. `gh pr edit` fails with a GraphQL error about classic projects. `gh issue view` can fail the same way: use `gh api repos/OWNER/REPO/issues/N`

## When CI cannot run because of billing

* If every GitHub Actions job fails to start with the message about failed payments or the spending limit, it is a billing block and not a code failure
* The monthly free minutes can run out. They reset on the billing cycle date
* Without the owner's OK for that pull request, or a written delegation, the agent waits. With it, the agent may merge only if all of this holds, and waits if anything fails:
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

## Public repository

* The repository is public. Anyone can read issues, pull requests, comments and reviews
* A real security finding never goes in an issue, a pull request, a comment or a review. Report it through the private channel in [SECURITY.md](../SECURITY.md) and tell the owner
* A hardening issue says what to verify, test or document. It does not describe a known flaw
* An advisory of a public package may go in an issue labeled `type: security`
* No names, emails, keys or personal health data anywhere. Commits use the GitHub noreply email

## Real data used only for validation

* Real health data and real databases (gym-dev, gym-QAE and production) are only read, and only through the owner flow. An agent never applies a migration or writes to them, see the migrations section
* Never send them or their values to outside services, searches included
* Exports go to a temporary folder outside the repository and are deleted when the check ends
* No names, values or identifiers from them in the repository, commits, issues, pull requests or reports. Report counts and matches
* Tests use invented data

## One worktree per agent

* Several agents can work at the same time. Never share the main folder: a branch switch there breaks the others
* Every agent that writes works in its own `git worktree`, in a temporary folder (the session scratchpad if you have one), never in the main folder
* Create it from `origin/main`: `git fetch origin && git worktree add /tmp/NAME/wt-ISSUE -b TYPE/short-name origin/main`
* Link the dependencies instead of installing them again: `ln -s /path/to/main/node_modules /tmp/NAME/wt-ISSUE/node_modules`. Repeat for the `node_modules` of each package you run
* Work, commit and push only from that folder
* Stage files by name, never `git add -A`, and check `git status` before committing, so the symlink is never committed
* Leave no temporary uncommitted edits, in migrations or anywhere else. If a check needs a change, commit it or revert it
* Remove the tree when done: `git worktree remove --force /tmp/NAME/wt-ISSUE`, then `git worktree prune`. The symlink goes with it, the real `node_modules` stays
* Read only agents review from the tree of the PR branch (`git worktree add` of that branch, or `gh api` GET). They never switch branches in the main folder

## Local tests with little memory

* An uncached full run can exhaust the memory of a laptop and close the session, as happened on 2026-11-28
* Run one package at a time and with few workers, for example `pnpm exec vitest run FILE --maxWorkers=1`
* `scripts/check-local.sh` runs one package at a time with 2 workers by default, set with `CHECK_TEST_WORKERS`. A full run was measured at about 4.5 minutes and about 2.7 GB
* Tell the owner before a full uncached run. Never run two heavy runs at once, agents included

## Daily security review and the Notion log

* Every day, security news and advisories for our stack are reviewed: Next.js, npm, Supabase, GitHub Actions, authentication and health data
* Each review is logged in the Notion page "Boletin de ciberseguridad" with sources and concrete actions
* Actions that need code become issues with the label `type: security`
* Call `security-watch` once a day, and also when a security advisory is announced for the stack
* The caller publishes its result: the entry in the Notion bulletin and an issue for each public advisory that needs action. The agent never writes to Notion or opens issues
* Before opening a public `type: security` issue for a severe advisory, the caller checks [vulnerability-triage.md](vulnerability-triage.md)
* A real finding about our own code is not written in an issue, a pull request or the bulletin: it goes through the private channel in [SECURITY.md](../SECURITY.md)
* The Notion workspace is private. It holds the project log, the handoff page and the cybersecurity bulletin
* Log in the project log what was learned or decided, each merge made under the billing clause, each migration and each backup

## Working from two computers (pc1 and pc2)

* pc1 is the Linux laptop and pc2 is the Windows computer. Both use the same GitHub account, so everything looks like it comes from the owner
* The state lives in GitHub: the `status:` labels, `pc1` and `pc2`, the assignee and the milestone. It does not live in the memory of a session
* Every issue and pull request that a computer takes carries `pc1` or `pc2`
* Before starting and after each merge, update the local copy with `git fetch --prune` and `git pull --ff-only`, so no change is lost
* Before pushing to a branch, run `git fetch` and look at who touched it last. If it changed recently, ask first
* One session per pull request at a time. Say it in a comment when a round of corrections starts
* Commits use the GitHub noreply email, whatever computer makes them

## The review computer

* The owner picks one computer for the final review. The others implement
* It runs `scripts/check-local.sh` and the final review of `reviewer-qa-security` on each pull request
* The session on that computer is the caller of the reviewer agent, so it posts the report as a comment
* The verdict names the exact commit and holds only for it. A new commit needs a new review
* It does not approve or merge on GitHub. The owner decides each merge and says it for that pull request
* Before merging, check that no commit came after the verdict. Merge one pull request at a time and rebase the next on `main`
* GitHub CI still runs. The review computer adds to it and does not replace it

## Decisions only for the owner

* ADRs, the license, the GitHub settings (rulesets, secrets and protection) and every merge
* Agents prepare them and mark the issue `status: needs owner`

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
* In commits and PR text, never write the agents folder path or those words, even to describe the change. Say "agent definitions"
