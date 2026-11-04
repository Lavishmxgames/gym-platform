# Training programs

## Resumen

* Una persona crea un programa desde una plantilla o vacio y lo ve semana por semana, con la prescripcion de cada ejercicio
* Lo prescrito vive aqui y lo realizado en el registro de entrenamientos, nunca se mezclan
* Las cargas por porcentaje salen del 1RM actual de la persona y se muestran en su unidad, redondeadas a los discos

## Screens

* `/app/programs` lists the own programs, creates one and removes one
* `/app/programs/[id]` shows the phases, a link per week and the selected week: each session with its sections and lines
* A line reads like `4 sets of 5 · 75% of 1RM, 112.5 kg · rest 180 s`. Without a recorded max it shows only the percent and asks for the max. Effort lines show the target effort, bodyweight lines say so

## How a program is created

* The form sends a name, an optional goal and a template. `programInputSchema` in `packages/shared` validates them, an unknown template or a long name is rejected
* `buildProgramPlan` in `packages/shared` returns the structure of the template in the language of the person. The only template today is a generic four week, three session program with a deload in week 4. It is a starting point, not a prescription for a person
* The action looks up the exercises of the template in the public library by slug. If one is missing nothing is created
* The whole program is built by the database function `public.create_program(name, goal, plan)` in one transaction: either all of it exists or none of it. The plan carries the library id of every exercise
* The function runs as the person (SECURITY INVOKER), so row level security, the checks and the caps apply to every row. The owner is always the caller, the origin is always manual and the creator the same person. Nothing in the form or in the plan can change that
* An answer that never arrives leaves the question of whether the program exists, the list shows the truth, the person does not have to retry blindly

## Rules this code follows

* Queries that start from a program name the owner (`user_id`): a coach with consent can read the programs of a client, and those must not be listed as the coach's own. Queries below a program use its already checked id and row level security
* The detail page asks for the program first, someone else's id gives 404 and nothing else is read
* Removing a program asks for confirmation, it deletes the prescription and the logged workouts keep existing but lose the link to it
* A failed query shows an error page and never an empty list, which would invite creating the program twice
* Access is decided by the database, see ADR 0007

## Limits in the database

* At most 20 programs per person, 60 weeks per program, 14 sessions per week, 12 sections per session and 30 lines per section. The check runs under a lock, so two requests at once cannot both pass. The error code is 23514, the app shows it as "limit reached"
* Ranges on every line: percent above 0 and up to 120, sets 1 to 100, reps 1 to 200 with the minimum not above the maximum, effort 1 to 10, rest up to 7200 seconds, weekday 1 to 7
* Text keeps the limits of ADR 0009

## Tests

* `packages/shared/src/program.test.ts` covers the template and the load calculation
* `apps/web/src/app/actions/programs.test.ts` covers the action: invalid input, forged owner, the plan sent to the function, limits, outages and a call that throws
* `apps/web/src/app/[locale]/app/programs/programs-pages.test.ts` covers the pages: the owner in every query, 404 for someone else's program, an error and not an empty list, a stored percent that cannot become a load
* `packages/db/src/program-contract.test.ts` and `program-limits.test.ts` build the template with the real function on PostgreSQL and prove that others cannot read, extend, change or create in the name of the owner, that a wrong line leaves nothing behind, and the caps and ranges

## Known limits

* A program cannot be edited yet, only created and removed. Editing and activating a program come with issue 53 and later
* The template has one list of exercises and no choice of days, level or equipment
* A percent line shows its weight with the current max of the exercise, not the max of the day the program was made
* The template text is stored in the language of the moment it was created and stays fixed if the person changes language
* Not covered by tests on a running app: the pages read from Supabase, they need a real session to be checked by eye
* Migrations 0010 and 0011 are not applied to gym-dev yet
