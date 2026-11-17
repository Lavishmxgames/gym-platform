# ADR 0022: Groups of exercises done back to back (supersets)

Español: [0022-exercise-groups-supersets.es.md](0022-exercise-groups-supersets.es.md)

* Status: accepted, merged on 2026-11-13 (PR #175)
* Date: 2026-11-11
* Number: 0020 and 0021 were taken by the invite only pilot and the consent gate, so this one is 0022

## Resumen

* Issue 146: la capa de datos y el importador (fase 1) y las pantallas (fase 2). Una biserie, triserie o circuito es un grupo de lineas de un bloque que se hacen seguidas, ronda tras ronda, con un solo descanso al terminar cada ronda
* Modelo mas pequeno posible y aditivo: cuatro columnas opcionales en `workout_exercises` (`group_label`, `group_position`, `group_rounds`, `group_rest_seconds`) y las mismas cuatro en `workout_log_prescriptions`. Sin tabla nueva
* La etiqueta se deriva (2 lineas biserie, 3 triserie, mas circuito) y no se guarda. Las letras A, B, C nombran el grupo y cada ejercicio lleva su numero (A1, A2), como pidio la persona duena del producto
* Las reglas de una sola linea son CHECK. Las reglas entre lineas (minimo dos, numeros 1..n en orden, rondas y descanso iguales, lineas seguidas) las revisa un trigger diferido al hacer commit. La base de datos es la autoridad, no la app
* Lo prescrito sigue separado de lo realizado: el grupo se copia a `workout_log_prescriptions` al terminar el entrenamiento y `set_logs` no cambia
* El importador (JSON y markdown) acepta grupos con campos solo opcionales: todo archivo que era valido sigue siendo valido. La clave `group:` del markdown, que el ADR 0018 dejo reservada, ahora funciona
* Migracion 0032 solo aditiva. La app anterior sigue funcionando sobre el esquema nuevo

## Context

* Issue 146, idea of the owner: his routine has supersets, two or three exercises done one after another inside the same set before resting. Today a line is one exercise, so a line such as "Easy bike + ankle mobility + hip circles" was imported as one text exercise that cannot be split or logged
* Decisions of the owner for this phase: groups are named with the letters A, B, C and each exercise in a group is numbered (A1, A2). A group has a number of rounds (the shared sets) and ONE rest per round, taken after finishing the round. Two lines are a biserie, three a triserie, more a circuit, and that name is derived. Free text lines can be part of a group. Prescribed and performed data stay apart. No points, records or judgment
* The previous app must keep working on the new schema, so the migration only adds. The database enforces the rules with row level security and constraints; the app is never the only guard
* The catalog module `packages/db/src/catalog/exercises-2026-11.ts` has `combinedLines`, generic made up examples of lines that join exercises. They are the shape this feature has to be able to express and they are used in the tests. No data of a real person is in the repository

## Options

* A. A table `workout_groups` (id, section, label, rounds, rest) and a nullable `group_id` plus `group_position` on the lines. Rounds and rest live once, so they cannot disagree. Costs: a new table with its own RLS policies, caps, parent protection, export, erasure and test data, a join in every read, and a copy of the group at finish into yet another table or into the lines anyway
* B. Four nullable columns on `workout_exercises`, rounds and rest repeated on each line of the group, equality guarded by the database (row CHECKs plus a deferred trigger for the rules between lines). Nothing new to protect with RLS, the lines are already read with their section, and the export and the copy at finish take the columns with the row
* C. Only a group id (A1, A2 as text) on the line and nothing else, rounds taken from the first line. It cannot hold a rest and it leaves the equality of the rounds unchecked

## Decision

* Option B. It is the smallest change that cannot get inconsistent: the only duplicated values are rounds and rest, and the database refuses a group where they differ. The table of option A removes that duplication but multiplies the surface that has to be secured on health data, and a group has at most 10 lines. Option A stays open: it can be added later with a backfill from these columns

### The columns

| Column | Type | Meaning |
| --- | --- | --- |
| `group_label` | `char(1)`, `A` to `Z` | names the group inside its section |
| `group_position` | `smallint`, 1 to 10 | number of the line inside the group (A1, A2) |
| `group_rounds` | `smallint`, 1 to 100 | the sets the group shares |
| `group_rest_seconds` | `smallint`, 0 to 7200, optional | the one rest after finishing a round |

* All four are null on a line that is not in a group, and all of them are nullable and without default, so the previous app never sees a difference. `group_rest_seconds` may stay null inside a group: the plan did not say a rest and nothing is invented
* The letter names the group only inside its section (block). The same letter can be used in another block of the same day
* Free text lines: `sets` stays null on them, the rounds still come from the group

### What the database enforces

Row CHECKs on `workout_exercises` (the same five, without the last one, on the copy `workout_log_prescriptions`):

* `*_group_together`: label, position and rounds are all present or all absent, and a rest needs a label
* `*_group_label_letter` (`^[A-Z]$`), `*_group_position_range` (1 to 10), `*_group_rounds_range` (1 to 100), `*_group_rest_range` (0 to 7200)
* `workout_exercises_group_sets_match`: in a group, `sets` is null or equal to `group_rounds`, and the line has no `rest_seconds` of its own. The rest belongs to the group, so a line cannot carry a second, contradicting rest

The trigger `workout_exercises_group_check` (a constraint trigger, `DEFERRABLE INITIALLY DEFERRED`, after insert or update of `position` and the group columns), function `app.check_exercise_group()`. At commit, for each section an insert or update touched, for each group in it:

* the group has at least two lines (and at most 10, from the range of the position)
* the positions are exactly 1..n, with no gap or repeat, and follow the order of the lines by `position`
* rounds and rest are equal on all of its lines
* the lines have different positions in the section, and no line that is not of the group (grouped or not) lies between its first and its last line

* The trigger does NOT fire on DELETE. A delete can come from a cascade (deleting an exercise, an account or a program) and erasure on request must never be blocked by a group rule. A delete that leaves a group broken is caught by the next insert or update in that section. The screens must renumber the positions of a group in the same transaction as the delete of one of its lines, and delete a whole group in one statement. Tests cover the cascade from an exercise, `erase_my_account`, an auth user deleted from the dashboard, an admin deleting a public exercise, and deleting a group, a section and a program
* The rest of a group is the rest after each round, the last one included: it is the rest before the next exercise. NULL means not specified and 0 means no rest
* The limit of 15 groups per block exists only in the importer, the database only limits the lines of a block (30). On a bigger table, `ADD CONSTRAINT` should be written `NOT VALID` and then `VALIDATE CONSTRAINT`, to avoid a long lock
* Errors are SQLSTATE 23514 with the prefix `invalid_group:` and a sentence that says which group and why. A limit uses the existing prefix `limit_reached:`. The app tells them apart by the prefix, as it does for the caps
* Why deferred: a group is built line by line (`create_program` inserts one line at a time) and a group of one line is a valid step in the middle of a transaction. A statement that edits all the lines of a group at once is checked once, at the end, and passes
* Consequence for the screens: the lines of a group must be written in one statement (a bulk insert or update, which PostgREST runs in one transaction) or in one function call. A request that leaves a group with one line fails at commit, which is the intended behavior
* The function is `SECURITY INVOKER` with an empty `search_path`. Whoever may write a line of a section may read the others (same policies), so it needs no more power, and it cannot become an oracle on sections of other people. It takes an advisory lock per section before reading, so two transactions that edit the same group take turns and neither validates a view the other is about to change. EXECUTE is revoked from PUBLIC, anon and authenticated, as for every trigger function (`function-grants.test.ts` covers it)

### The copy made at finish

* `app.fill_log_prescription()` (the `BEFORE INSERT` trigger of `workout_log_prescriptions`) is replaced with `CREATE OR REPLACE`, same signature, `SECURITY INVOKER`, empty `search_path` and grants, and copies the four columns of the line like every other value. The browser still names the line and nothing else (the INSERT grant is `(workout_log_id, workout_exercise_id)`), so nobody can write or forge the group of the copy
* The copy has the row CHECKs but no rule between rows: it is a frozen snapshot made by the trigger from a line that was valid. If a workout does not copy every line of the session, the copy of a group may hold only some of them, and that is a fact about what was prescribed that day, not an inconsistency
* `set_logs` does not change. A round of a group is the set number of each exercise: round 2 of A1 is `set_number = 2` of the A1 exercise. Prescribed (the group) and performed (the sets) stay in different tables. Old copies keep null and there is no backfill, history is not rewritten with a group that did not exist then

### `create_program`

* `CREATE OR REPLACE`, same signature `(p_name text, p_goal text, p_plan jsonb)`, `SECURITY INVOKER`, empty `search_path`, grants stated again. Each line of the plan may carry `group_label`, `group_position`, `group_rounds` and `group_rest_seconds`
* Before the insert of a line it checks the shape and answers with a clear message: `invalid_group:` for a label that is not one letter, a missing position or rounds, values that are not whole numbers, or group values without a label; `limit_reached: a group has at most 10 lines` for a position above 10. The rules between lines come from the trigger at commit, with the same prefix. Everything is one transaction: a failure leaves no program and no line (tested)
* A plan without the new keys builds the same program as before. The plan limit of 600000 bytes and the caps do not change

### Export and erasure

* `export_my_data` builds the rows of both tables with `to_jsonb(row)`, so the four columns are in the export without changing the function (tested). The erasure goes through the existing cascades

### The importer

* The canonical JSON format (ADR 0016) and the markdown (ADR 0018) get optional fields only
  * A block may declare `groups`: a list of `{ label, rounds, restSeconds? }` (at most 15 per block). A line says `group: "A"`
  * The number of the line inside the group (A1, A2) is the order of the lines in the block and is never written. The group is declared in one place, so rounds and rest cannot disagree in the file
* Rules of the schema, with a code and a line in Spanish and English: a label is one capital letter and declared once, a line names a declared group, a group has 2 to 10 lines that are one after another, the sets of a line are the rounds of the group (or it is a text line), a line has no rest of its own, and no line of a group is skipped in a week the block is done (a table with an empty week for a grouped line is an error, so a group never shrinks silently)
* Markdown. The key `group:` was reserved and refused with a message that pointed to issue 146 (ADR 0018). Now:

```
### Accessories

kind: strength

* group: A | rounds: 3 | rest: 90 s
* Dumbbell row | 3 x 8-10 | per side | group: A
* Push-up | 3 x 12 | group: A
```

  * A list item whose first part is `group: A` declares the group (`rounds:` is required, `rest:` is `90`, `90 s` or `3 min`, Spanish `grupo`, `rondas`, `descanso` work). The exercises are the following items with `group: A` at the end. The reader only reads the shape and the schema judges the rules, so JSON and markdown cannot disagree, and a test proves they read to the same model and expand to the same plan
  * Errors have the line of the markdown, in es and en: missing or bad rounds, a bad label, a part that is not understood, a group never declared, a group with fewer than two exercises, exercises that are not one after another, a rest or sets that do not fit
* Expansion: a line in a group becomes a planned line with `group: { label, position, rounds, restSeconds }`, its `restSeconds` null. `programPlanPayload` sends the four keys to `create_program`, and the plan schema checks the same rules as the database before sending
* Limits do not change (200 KB, 30 lines per block, 3000 lines per program) and the new input is as hostile as the rest: it is text, nothing is evaluated, labels are one letter, rounds and rest are bounded integers, the reader refuses control, invisible and direction characters on every line first. Tests cover hostile labels, `__proto__`, very long values and many groups
* The example prompt for assistants and the fictional fixtures `docs/examples/routine-import.example.json` and `.md` have a superset (and a triset of text lines), no data of a real person

### The screens (phase 2)

* One component draws a group everywhere: `GroupCard` (`apps/web/src/components/group-card.tsx`), a light blue frame with the letter, the name (biserie, triserie, circuito), the rounds and the rest, and `PositionTag` (A1, A2). The words come from `groupHeading` (`lib/group-text.ts`): "Biserie A, 3 rondas, descanso 90 s". A rest of null is not said, a rest of 0 is said as "sin descanso"
* The order of lines and rounds is pure code in `packages/shared/src/program-group-rounds.ts`: `arrangeGroups` puts the consecutive lines of one group together (a group of one line stays a plain line, nothing is hidden) and `planRounds` walks a group by rounds
* Session page and program page: the session shows the frame with each exercise numbered; the day card of the program adds "N groups done back to back" to the summary of a block. Today (home) was not changed in phase 2, it shows groups since issue 132 (ADR 0014, "Today shows exercise groups")
* Open workout (log): what is PRESCRIBED is listed once at the top of the frame, then the rounds hold what was PERFORMED. A round is one set of each exercise in order, and the rest comes after each round. The n-th set recorded for an exercise is its round n (the sets are the same rows of `set_logs`, linked to the line, nothing changed in the table). The first missing set in the order of the group opens its form, the others stay closed. A set beyond the rounds of the plan shows as an extra round, so no performed set is ever hidden. The delete control of every set keeps its 44 px target
* Finished detail: the group saved in the copy frames its exercises, and each exercise keeps its Prescribed box (the copy) and its Performed box (the sets). A copy saved before groups shows as before
* Import preview: the week by week view draws the groups from the JSON `groups` or the markdown `* group:` lines
* Errors: a database error that starts with `invalid_group:` is its own message in the import and in the create actions, es and en
* Groups are created only through the importer. The edit form is not changed: it would need a control that writes all the lines of a group in one statement, which is a design for a later issue

## Consequences

* Easier: the data layer is complete and tested before any design is approved. The screens can read the four columns and group by `(section, group_label)`
* Easier: the previous app keeps working, the migration adds only, and the rollback is a drop of eight columns and a restore of two function bodies (written in the header of 0031)
* Easier: rounds and rest are on each line, so a query never needs a join to know them, and the log copy is self contained
* Harder: rounds and rest are duplicated on the lines of a group. Mitigated by the database check; a screen must write them with one statement over the whole group
* Harder: the write path has a rule that fails at commit and not at the statement. Clear `invalid_group:` messages and the documented consequence are the answer
* Risk, accepted: the check runs for every line inserted (one indexed read of the section, plus an advisory lock). A test builds a 1050 line plan full of groups through `create_program` with a limit of 30 seconds, and measured on PGlite a plan of 1365 lines takes about 480 ms without groups and 730 ms with groups. If it ever shows up, a per transaction memo of the sections already checked is the fix
* Risk, accepted: the screens and the data layer ship together (migrate first, then deploy). The new app against the schema without 0032 fails to read the group columns
* Not covered by tests: two real concurrent transactions on one section (PGlite has one connection). The advisory lock follows the pattern of the caps in 0021, rehearse on gym-QAE
* Would make us reverse: if a group ever needs data of its own (a name, a note, different rest per round), move to option A with a backfill from these columns

## Open questions

* Does a round start with the first exercise of the group on every round? (yes in this model, the order is fixed by the numbers)
* Should the rest be allowed to differ per round (a longer rest after the last)? Not now: one rest per round, as decided
* Labels are per block. Should the screens show the letters across the day (A in the first block, B in the second) or restart per block? The data allows both
* Should an exercise be allowed in two groups of the same block? Not now, a line has one group
* Add `section_id` to the `UPDATE OF` column list of the trigger `workout_exercises_group_check` in a later migration. It is defensive: nothing moves a line to another section today (`keep_program_parent` refuses it), but the list would then cover it. Migration 0032 is already applied and rehearsed, so it is not edited
* Count the advisory locks per transaction. The check takes one lock per section it validates, and a plan with many sections takes one per section until commit. A 1050 line plan in 7 sections is fine; a plan that touches hundreds of sections in one transaction should be measured against `max_locks_per_transaction`
* In markdown, a bullet that starts with `Grupo: A` or `Group: A` (one capital letter) is read as the declaration of a group, as documented; a real exercise called "Grupo: A" would need another name. A name such as `Grupo: Core` is an exercise
* A free text line of a group is an instruction in the log: it shows as text in its round, has no set form, and never blocks a round from counting as complete

## Rollback

* See the header of migration 0032. Roll the app back first. Drop the trigger and its function, restore the bodies of `create_program` (0027) and `app.fill_log_prescription()` (0029), drop the eight columns. Save `group_*` first if there are groups, they are lost on rollback
