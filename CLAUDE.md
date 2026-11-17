# Project rules

Read `CONTRIBUTING.md` before any change. It is binding for every agent.

## Non negotiable

* Never add co-author lines, signatures or mentions of an AI tool to commits, PRs, issues, comments or reviews
* Do not pass any flag or template that adds attribution
* Commits in English, Conventional Commits
* PR title: `type(scope): English / español` (a slash with spaces)
* Documents: English in `NAME.md` with a Spanish counterpart `NAME.es.md`, see `CONTRIBUTING.md`
* PR body and every review comment: Spanish first, then English
* Polite, human, clear, short, with bullet points using `*`, no dashes as punctuation
* Daily rule: review cybersecurity news and advisories for our stack, log them in the Notion page "Boletin de ciberseguridad", open issues for the actions
* Pin GitHub Actions to a full commit SHA, never trust a floating tag
* Never rely only on middleware or proxy to authorize, enforce access in the database with row level security

## Product context

* Gym and nutrition platform with adaptive routines
* Pilot users: five close people, health data is sensitive
* Monorepo: apps/web, apps/mobile (later), packages/db, packages/shared
* Stack: Next.js, TypeScript, Tailwind, PostgreSQL, next-intl (es, en)
* Always keep prescribed data separate from performed data
* Roles from day one: user, coach, admin

## Workflow

* Plan in issues, work in branches, merge by squash through PRs
* Decisions that matter go into an ADR in `docs/adr/`
* Notion holds the project documentation, update the log when something important is learned
* Never commit the folder `Ejemplo referencia/` or any personal health data
