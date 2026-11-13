# Contributing / Contribuir

* This file is bilingual on purpose, one source of truth for both languages
* Este archivo es bilingue a proposito, una sola fuente de verdad para los dos idiomas
* Setup guide / Guia de arranque: [docs/setup.md](docs/setup.md)
* README: [English](README.md), [Espanol](README.es.md)

## Hard rules / Reglas obligatorias

* Never add a co-author line, a signature or any mention of an AI tool to commits, PRs, issues, comments or reviews
* Nunca agregar coautor, firma ni mencion a una herramienta de IA en commits, PRs, issues, comentarios o reviews
* Enforced by the local hook in `.githooks/` and by the Policy workflow in CI
* Se hace cumplir con el hook local en `.githooks/` y con el workflow Policy en CI

## Writing style / Estilo de escritura

* Polite, human, clear, short and concise
* Amable, humano, claro, corto y conciso
* Bullet points with `*`, never `-` and never long paragraphs
* Vinetas con `*`, nunca `-` y nunca parrafos largos
* No dashes as punctuation, no emojis, no exclamation marks, no decorative symbols
* Sin guiones como puntuacion, sin emojis, sin signos de exclamacion, sin simbolos decorativos
* Spanish first, then English

## Commits

* Language: English
* Format: Conventional Commits, for example `feat(web): add workout log`
* Types: feat, fix, docs, chore, refactor, test, ci, perf, build
* One logical change per commit
* Short subject, up to 72 characters, imperative mood

## Branches

* `feat/short-name`, `fix/short-name`, `chore/short-name`, `docs/short-name`
* `main` is protected: changes only through pull requests

## Pull requests

* Title format: `type(scope): English title - titulo en espanol`
* No number needed in the title, GitHub adds `(#N)` at the end when squashing
* Body is bilingual: `## Resumen` first, then `## Summary`
* Link the issue with `Closes #n`
* Labels and milestone are copied from the issue the PR closes, the Policy workflow checks for a `type:`, an `area:` and a `phase:` label and a milestone
* Use `status: needs review` while waiting for a review and `status: blocked` when it cannot move
* Squash merge, CI must be green
* With many commits, the squash body explains the change in bullet points, it comes from the PR body

### When CI cannot run because of billing / Cuando el CI no puede correr por facturacion

* If every GitHub Actions job fails to start with the message about failed payments or the spending limit, for example because the monthly free minutes ran out, it is a billing block and not a code failure
* En ese caso el agente decide si mezcla o espera. Puede mezclar solo si todo lo siguiente se cumple, y si algo falla espera
* The agent may merge only if all of this holds, and waits if anything fails:
  * lint, typecheck, all tests and build pass locally on the exact head commit of the PR, after merging the latest `main` into the branch
  * an independent review approved the PR and its blocking items are fixed
  * the added lines were scanned for secrets, personal health data and `Ejemplo referencia/`, and the commits and the PR body follow the commit and attribution rules
  * a migration was rehearsed on gym-QAE and audited, then applied to gym-dev before the merge
* Se vuelve a pasar el CI cuando la facturacion se arregle, y cualquier fallo se corrige en un PR nuevo
* The merge and the reason are logged in the Notion log, and the minutes quota resets monthly on the billing cycle date

## Reviews and comments / Reviews y comentarios

* Every review comment is written in Spanish first, then in English
* Cada comentario de review se escribe primero en espanol y luego en ingles
* Example:

```
ES
* Gracias por el cambio. Podrias validar este campo antes de guardarlo?

EN
* Thanks for the change. Could you validate this field before saving it?
```

## Security routine / Rutina de seguridad

* Every day, security news and advisories for our stack are reviewed: Next.js, npm, Supabase, GitHub Actions, authentication and health data
* Cada dia se revisan noticias y avisos de seguridad de nuestro stack: Next.js, npm, Supabase, GitHub Actions, autenticacion y datos de salud
* Each review is logged in the Notion page "Boletin de ciberseguridad" with sources and concrete actions
* Actions that need code become issues labeled `type: security`
* GitHub Actions are pinned to a full commit SHA with the version in a comment
* New dependency versions wait 24 hours before being installed

## Issues and labels

* Use the templates, one per type
* Labels: `type:`, `area:`, `priority:`, `phase:`, and `status:` when it applies
* Every issue belongs to a milestone that matches a roadmap phase
