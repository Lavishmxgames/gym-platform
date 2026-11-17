# ADR 0010: Daily check-ins are readable only by their owner

Español: [0010-daily-check-in-access.es.md](0010-daily-check-in-access.es.md)

* Status: accepted, merged on 2026-11-05 (PR #80). The scope question for coaches is still open in issue 81
* Date: 2026-11-05
* Amended by: ADR 0013 (day rule)

## Resumen

* El registro diario (sueno, esfuerzo de la sesion, molestias) es dato de salud subjetivo y solo lo lee y escribe su dueno
* Un entrenador no tiene ambito para este dato todavia. Ni siquiera con los cuatro ambitos actuales lo ve
* Queda una decision abierta: crear un ambito propio (`check_ins`) antes de abrir el rol de entrenador

## Context

* Issue 59 asks for a daily log of sleep, session effort and discomfort, and says a coach gets "its own scope"
* The enum `coach_scope` has `training`, `nutrition`, `body_metrics` and `health_samples`. ADR 0009 keeps `training` to goals, tests, runs, workouts, 1RM and plan revisions, nothing about the body
* Sleep and discomfort are about the body and may reveal injuries or conditions, so they must not leak through `training`
* `ALTER TYPE ... ADD VALUE` cannot be used in the same transaction that adds it, and our migrations run as one file each, so a new scope and the policies that use it need two steps and a review of the consent screen, which does not exist yet

## Options

* A. Owner only now, add a scope when the coach role opens
* B. Add the scope `check_ins` now and a coach policy
* C. Reuse `health_samples`, rejected: that scope is about data synced from Apple Health and Health Connect and the consent text would be wrong

## Decision

* Choose A. The two tables `daily_check_ins` and `check_in_discomforts` have policies for the owner only, for `authenticated`. No policy mentions `app.coach_can`, so no link, scope or role gives access. Admins get nothing either
* One row per person per day: `UNIQUE (user_id, checked_on)`, the day is a `date` in the time zone of the person
* The discomforts have no `user_id`. Their owner is the owner of the check-in, checked by the policies, so there is no column to forge. The primary key `(check_in_id, zone)` caps a day at one entry per zone, 11 at most
* Column grants keep `user_id`, `checked_on` and `created_at` from changing after the insert
* Limits as CHECK constraints (ADR 0009): sleep 0 to 24 hours with one decimal, quality 1 to 5, effort 1 to 10, intensity 1 to 10, notes 500 characters, day not before 2020 and, in the insert policy, not later than tomorrow in UTC
* The app shows a fixed, neutral line: if you feel unwell, stop and seek medical help or local emergency services. It lists no symptoms and does no triage
* The only interpretation of the numbers is one threshold: a discomfort of intensity 7 or more (`STRONG_DISCOMFORT_INTENSITY` in `packages/shared`) shows an extra notice that suggests stopping and talking to a health professional. Nothing else is read from the numbers, there is no score, trend or advice. The threshold and the copy are a product decision and a person with health knowledge should review both before the pilot
* The whole save is one database function, `public.save_check_in`, `SECURITY INVOKER` with an empty search path, executable only by `authenticated`. It upserts the day, upserts the zones and deletes the removed ones in one transaction, so RLS and the CHECK constraints apply to every row and a failure leaves the day as it was. The owner is `auth.uid()` and is not an argument. The day is an argument validated against the same future-day rule as the insert policy
* That rule is only an upper bound (tomorrow in UTC) plus the floor of 2020. A signed in person can backfill any past day through the function with their own token. This is accepted: the data is their own and the app writes only today. A stricter rule would need the time zone of the profile in the database
* That two simultaneous saves of the same day do not fail is reasoning about row locks, not something the sequential pglite tests prove

## Open decisions

* Whether a coach should see check-ins at all, and with which consent text. If yes, add `check_ins` to `coach_scope` in one migration and the policies in the next, then update the consent screen. Tracked in issue 81
* Weekly body weight, digestive tolerance and filling a missed day: decided in ADR 0013 (issue 82). That ADR also replaces the day rule above (tomorrow in UTC) with today and 14 days back in the time zone of the profile

## Rollback

* There is no reverse migration. To undo: `DROP FUNCTION public.save_check_in(date, numeric, smallint, smallint, text, jsonb)`, `DROP TABLE public.check_in_discomforts`, `DROP TABLE public.daily_check_ins`, `DROP TYPE public.discomfort_zone`

## Consequences

* Easier: the strictest access rule there is, and a test proves a coach with every scope reads nothing
* Easier: adding a scope later widens access on purpose, with a review
* Harder: a coach cannot use sleep or discomfort to adapt a client's plan until the scope exists
* Reverse this if the pilot coaches need the data, then follow the open decision above
