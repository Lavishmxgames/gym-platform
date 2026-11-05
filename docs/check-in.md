# Daily check-in

## Resumen

* Cada dia la persona puede anotar horas y calidad de sueno, esfuerzo de la sesion (1 a 10) y molestias por zona con intensidad (1 a 10), mas una nota corta
* Es dato subjetivo que escribe la persona. No es lo prescrito ni un registro de entrenamiento, vive en sus propias tablas
* Solo el dueno lo lee y lo escribe, la base de datos lo exige. Un entrenador no lo ve, ver ADR 0010
* La pantalla muestra siempre una linea neutra: si te sientes mal, para y busca ayuda medica o emergencias. No lista sintomas ni hace triaje
* Desde intensidad 7 en una zona aparece un aviso extra que sugiere parar y hablar con un profesional. Es la unica interpretacion de los numeros
* Una persona con conocimiento de salud debe revisar los textos y el umbral antes del piloto

## Screen

* `/app/check-in`: the fixed notice, the form for today, and the last 14 days
* The form edits today's entry if there is one. Saving twice in a day updates the same row
* Every field is optional but an empty check-in is not saved
* The fixed notice says: if you feel unwell, stop and seek medical help or local emergency services. It has no symptom list and no triage
* From intensity 7 in any zone (`STRONG_DISCOMFORT_INTENSITY`) the form shows an extra notice that suggests stopping and talking to a health professional. This threshold is the only place where the numbers are interpreted, there is no score, trend or advice. A person with health knowledge should review the copy and the threshold before the pilot
* Each recent day has a Remove button, and removing a day removes its discomforts
* Day means today in the time zone of the profile. The form shows which time zone it uses, and says so when the profile has no valid one and UTC is used
* The day is computed on the server and never read from the form, so a past or future day cannot be written from the app
* The form also sends the day it showed. If the server finds another day (a form loaded at 23:59 and sent at 00:01) nothing is saved and the person is asked to reload the page, so an answer is never filed under a day the person did not see
* Before React hydrates the submit button is disabled (and the form has `method="post"`), so a tap or the Enter key cannot do a native GET that would put the answers in the address, history, logs and Referer. A test renders the server markup and checks this, and another test checks that every form of the app has a server action or a method
* If the day changed (`day_changed`) the form offers a button to save under the new day with the same answers
* After a failed save the focus goes to the first field with a problem, or to the message when there is none. The word saved disappears as soon as the person edits again
* The fields keep what the person typed after a failed save, the form is sent from a handler and not through the action prop, which would reset it
* Each problem is shown next to its field (hours not in steps of 0.1, out of range, notes too long or with control characters, a repeated zone), linked with `aria-describedby`
* Removing a day asks for a second tap, and the buttons are at least 44 px high

## Data

* `daily_check_ins`: id, user_id, checked_on, sleep_hours (0 to 24, one decimal), sleep_quality (1 to 5), session_effort (1 to 10), notes (500 characters), created_at, unique on user_id and checked_on
* `check_in_discomforts`: check_in_id, zone, intensity (1 to 10), primary key on check_in_id and zone. Zones: neck, shoulder, elbow, wrist, upper_back, lower_back, hip, knee, ankle, foot, other
* `session_effort` is how hard the person felt the day's session. It is separate from `workout_logs.perceived_effort` and from the effort of each set, which stay with the performed data of a workout

## Rules in the database (migration 0015)

* Row level security on both tables, `authenticated` only, `anon` has no privilege
* Select, insert, update and delete are one policy each and only for `user_id = auth.uid()`. The discomforts check the owner through their check-in
* `public.save_check_in(day, sleep_hours, sleep_quality, session_effort, notes, discomforts)` does the whole save in one transaction: upsert of the day on (user_id, checked_on), upsert of the zones on (check_in_id, zone) and delete of the zones that are no longer in the list. It is `SECURITY INVOKER` with an empty search path, executable by `authenticated` only, and has no owner argument, the owner is `auth.uid()`. It refuses a signed out caller (42501), a day later than tomorrow in UTC, more than 11 zones, a repeated zone, and an entry that is not an object with a zone and an intensity (23514)
* The day rule in the database is only an upper bound (tomorrow in UTC) plus the floor of 2020. An authenticated person can write any past day from 2020 through the function or the table with their own token. The data is their own and only they read it, so this is accepted. The app only ever writes today
* Insert is refused for a day later than tomorrow in UTC (UTC+14 is the furthest ahead). A day before 2020 is a CHECK
* Column grants: only `sleep_hours`, `sleep_quality`, `session_effort` and `notes` can be updated, and only `intensity` on a discomfort. The owner, the day and the zone never change
* No policy uses `app.coach_can`, a coach with every scope reads, writes and removes nothing. Admins neither
* Deleting the account cascades from `profiles`, so every check-in goes with it
* Rollback: `DROP FUNCTION public.save_check_in(date, numeric, smallint, smallint, text, jsonb); DROP TABLE public.check_in_discomforts; DROP TABLE public.daily_check_ins; DROP TYPE public.discomfort_zone;`

## How a save works

* `checkInInputSchema` in `packages/shared` validates the answers (notes may not contain control characters, including U+0000) and `buildCheckInRecord` turns them into columns, with no owner and no day
* The action reads the profile for the time zone, checks that the day shown is still today, validates, and makes one call to `save_check_in`. There is no other write
* Because it is one transaction, a failure in the middle changes nothing: the scalars and the zones stay as they were, and repeated saves of the same day never fail. That two saves at the same moment do not fail and the last one wins is reasoning about the row locks of `INSERT ... ON CONFLICT DO UPDATE`, it is not proven: the pglite tests run one statement at a time and there is no real concurrency test
* Errors tell apart wrong data (with the field), a rejected write, a changed day and an unavailable service. A failed query on the page stops it with the error page, an empty list would invite the person to enter the day again
* Nothing from the answers goes to logs and the error messages shown never contain the answers

## Tests

* `packages/db/src/check-in.test.ts`: another person reading, writing, forging the owner, moving a row, attaching a discomfort to a check-in of someone else, a coach with every scope, an admin, anonymous visitors, the ranges and text limit, one row per day, the future day, cascades and account deletion
* `packages/db/src/check-in-save.test.ts`: the function creates and edits, removes zones, never errors on repeated saves, leaves everything unchanged when a discomfort or a scalar fails, refuses anonymous, signed out, future days and repeated zones, has no owner argument, and runs as the caller with an empty search path
* `packages/db/src/check-in-contract.test.ts`: the record the app builds is accepted at the edges of every range
* `packages/shared/src/check-in.test.ts`: validation, empty check-in, one decimal of sleep, repeated zones
* `apps/web/src/app/actions/check-in.test.ts`: invalid input with the field, owner and day never from the form, the day changed between load and send, the single database call, outages, logs
* `apps/web/src/app/[locale]/app/check-in/check-in-page.test.ts`: own rows only, the notice, today in the time zone, the time zone and its fallback passed to the form, outages and wrong shapes

## Known limits

* Weekly body weight, digestive tolerance and filling a missed day are tracked in issue 82, and a coach scope for check-ins in issue 81
* The form, the confirmation of a removal and the accessibility attributes have no component test yet (issue 56), they are checked by the build and by reading the code
* The extra notice from intensity 7 and the fixed notice need a review by a person with health knowledge before the pilot
* There is no trend view, that belongs to the adaptation of phase 3
* The screens were not tried by a person in a browser yet, they are covered by tests and the build
* Migration 0015 is applied to gym-dev (2026-11-05)
