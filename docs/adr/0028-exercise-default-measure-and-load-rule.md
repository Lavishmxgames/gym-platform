# ADR 0028: Default measure and load rule per exercise

Español: [0028-exercise-default-measure-and-load-rule.es.md](0028-exercise-default-measure-and-load-rule.es.md)

* Status: accepted, merged on 2026-11-14 (PR #216)
* Date: 2026-11-14
* Issue: 143 (the last database backed gap of "equipment and load type per exercise")

## Summary

* Migration 0037, additive: two nullable columns in `public.exercises`, `default_measure` (`prescription_measure`: reps, seconds, meters) and `default_load_rule` (`load_rule`: total, per_dumbbell, combined, added_to_bodyweight, sled). The existing enums are the constraint, null means "no opinion". `default_bar_id` and `equipment` do not change
* Equipment stays text (up to 80 characters) with identifiers from the shared list. No CHECK against the list is added: it would refuse old own exercises with free text and the list grows with the catalog. The app only writes identifiers from the list and a test keeps the 195 public ones inside it
* The 195 public exercises (44 from 0005 and 151 from 0030) get their values with a single UPDATE per slug, generated from `packages/db/src/catalog/exercise-defaults.ts`. Each column is `COALESCE(current, catalog)`: it can be repeated, it never overwrites a value somebody already set, and it only touches public rows. An own exercise, even with the same slug, is not touched
* RLS unchanged: the person writes the columns of THEIR own exercises, the public ones stay read only except for the admin tools. There are no new functions, so `function-grants.test.ts` does not change
* These are starting values and nothing more. What the person types or what a prescription says always wins, and a line or set already saved is not read or rewritten from these columns (prescribed and performed stay separate)
* Merging an own exercise into a public one (ADR 0023): the public one keeps ITS values, the own ones go with the row, like the names. The merge function does not change and the moved lines keep their saved measure and rule
* Deploy order: first the migration, then the app. To go back: first the previous app, then the rollback in the header of the migration

## Context

* Today a line starts from "reps / total" whatever the exercise is, so a plank, a farmer walk or a pull-up with weight need the same two answers every time. The catalog module already carries the right values for the 151 new exercises but the table had no column, and the doc `docs/exercise-catalog.md` listed it as a model gap
* CLAUDE.md: prescribed and performed data stay apart. A default must never become a prescription or a performed value by itself

## Options

* A. Only in code (the module). Rejected: own exercises could never have one, and a coach or the importer could not read it from the database
* B. A child table. Rejected: two scalar values per exercise, a join for nothing
* C. Two nullable columns with the existing enums. Chosen. Additive, no rewrite, no new type
* D. NOT NULL with a default of reps and total. Rejected: it cannot tell "no opinion" from "reps and total", so a default would override a typed value less reliably and every existing own exercise would claim an opinion

## Decision

* Columns, data step and rules as in the Summary. The migration header holds the audit queries before and after and the rollback
* How a default is used, the same rule everywhere: `typed value ?? default of the exercise ?? reps / total`
  * Own exercise forms (create and edit, es and en): two optional selects, "Measure" and "How the load is read". Empty saves null. The server action validates both with the shared zod schema and writes only to the own private row
  * Detail screen: shows both values when set
  * Routine importer: `measure` and `loadRule` of a line are no longer filled with `reps` and `total` when the file does not say them. If the file does not state them, the exercise it matches (public or own) supplies them, then `reps / total`. A `barKg` in the line means the load is the total with the bar, so it keeps `total`. A default of `added_to_bodyweight` is used only when the line carries a weight added to the body (the importer already derives that case), and never invents a load. Nothing the file states is overridden, and the reps ceiling check keeps using the measure the file states or `reps`
  * Set form: a free set (no prescription line) starts with the measure of the chosen exercise and lets the person change it. A set linked to a line keeps the measure of the line, which is the prescription. The load rule is not asked in a free set (the set does not store it), so it is not used there
  * Program editor: there is no line editor yet, only the importer and the templates. The shared helper `resolveLineDefaults` is the single place a future editor will call
* A merge keeps the public exercise values (see the Summary). The screen already says that own names and descriptions are lost, and now says it for the defaults too

## Consequences

* Existing lines, sets, maxes and workout copies are untouched. Every screen behaves as before for an exercise without defaults
* The importer now reads the library defaults when it matches an exercise. A file that states `measure` and `loadRule` imports exactly as before
* Not done here: animated figures (issue 48), a filter by default measure in the library list, a line editor, using the load rule in the free set form, aliases of names
