# ADR 0009: What the training scope covers and the limits kept in the database

Español: [0009-training-scope-and-database-limits.es.md](0009-training-scope-and-database-limits.es.md)

* Status: accepted, merged on 2026-11-04 (PR #68)
* Date: 2026-11-04

## Resumen

* El ambito `training` cubre metas, resultados de pruebas, carreras, entrenamientos, 1RM y revisiones del plan, nada de salud corporal ni nutricion
* El texto libre y el json tienen limites de tamano en la base de datos, no solo en la app
* Una persona puede tener como maximo 5 solicitudes de entrenador pendientes, y un entrenador 50

## Context

* A coach with the `training` scope reads goals, test results, run logs, workout logs, one rep maxes and the plan revisions of the program
* Free text and json columns can be filled with anything by someone who calls the API with their own token and skips the app
* Nothing limited how many coaches could ask the same person, and the person could not see who was asking

## Options

* A. Keep the scope as the data model describes it, add size limits in the database and decide what each table may hold
* B. Split `training` into smaller scopes, rejected for the pilot, it adds screens and few people would use the finer choice
* C. Limits only in the app: rejected, the database is the line of defense (ADR 0007)

## Decision

* `goals` and `test_results` hold a metric name, a number and a unit. They must not hold body measures such as weight, body fat or resting heart rate, those go to `body_metrics` and `health_samples`, which have their own scopes. The app offers only training metrics
* `run_logs` stays in `training`. The average heart rate of a session is part of the session, resting or daily heart rate is not and goes to `health_samples`
* `plan_revisions` have no owner column, they are visible with the scope of their program. Their json input summary must never contain nutrition, body or health sample data, unless that scope was granted. The database cannot check this, the code that builds the summary must. It is also size limited
* Every free text column a person can write has a character limit, every json column a size limit, and every list a length limit, as CHECK constraints. Limits count characters, not bytes. The size of json is measured with `pg_column_size`, in bytes, which is enough to stop abuse and is not exact
* A trigger refuses a sixth pending request for the same person and a fifty first for the same coach. It takes advisory locks so two requests at once cannot both pass
* The trigger runs on insert and when a link goes back to `pending`, so the cap cannot be skipped by moving old links. It assumes READ COMMITTED, the default of Supabase. It raises code 23514, which the app does not report as a service failure. The request action should map it to its own error, and the person needs a "forget" action to delete a revoked link
* A coach can delete only `pending` and `accepted` links. A `revoked` link stays, because one row joins a coach and a person, the coach cannot ask that person again. Only the person can delete it
* The function `public.pending_coach_requests()` returns to the signed in person the pending requests they received, with the coach name and a short identifier. It is callable only by signed in people. The name is written by the coach and not verified, it can be null, the screen must say it is unverified

## Open decisions

* `goals.metric` and `test_results.metric` are free text, so a person can write a body measure and a coach with `training` scope reads it. Accepted for the pilot, decide before the coach role opens whether to use a closed list of metrics
* The consent screen must say that `run_logs` includes the average heart rate of a session

## Rollback

* There is no reverse migration. To undo: `DROP TRIGGER coach_clients_limit_pending ON public.coach_clients`, `DROP FUNCTION app.limit_pending_coach_requests()`, `DROP FUNCTION public.pending_coach_requests()`, recreate the old delete policy of the coach, and `DROP CONSTRAINT` for each limit
* Adding a constraint locks its table while it validates, which is fine with a handful of people

## Consequences

* Easier: a bad or hostile client cannot store megabytes of text or flood a person with requests
* Easier: the person sees who is asking before accepting
* Harder: a limit that is too small blocks a real use, raising it needs a migration
* Harder: the rule about what goes into goals and the json summary lives in code review and in the app, not in the database
* Reverse this if coaches need to see body data as part of training, then add a scope instead of widening this one
