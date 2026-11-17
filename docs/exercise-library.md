Español: [exercise-library.es.md](exercise-library.es.md)

# Exercise library

The library is the list of exercises that programs, maxes and workouts point to. It has public exercises and the own exercises of each person.

## What a person can do

* Browse and search the library at `/app/programs/exercises`
* Filter by origin (all, public, own), category, equipment and primary muscle
* Open the detail of an exercise, and go from there to its progress history
* Create an own exercise, with names in Spanish and English, a description, category, equipment and defaults
* Edit or delete an own exercise
* Merge an own exercise into a public one
* Public exercises are read only for everyone, except for the admin tools

## What is in it

* 195 public exercises: 44 from migration 0005 and 151 from migration 0030, see [exercise-catalog.md](exercise-catalog.md)
* Each exercise has a slug, a category, primary muscles, equipment, an optional default bar, and a translation in Spanish and English with a short description
* Categories: `strength`, `plyometric`, `sprint`, `core`, `mobility`, `neck`, `conditioning`
* Muscles and equipment are stored as plain identifiers such as `lower_back` or `trap_bar`. The interface translates them in both languages. An own exercise can hold free equipment text up
  to 80 characters, shown as written
* Descriptions say what the movement is. They do not coach technique or make health claims
* System bars, with no owner: Olympic bar 20 kg, Women olympic bar 15 kg, Technique bar 7 kg, EZ curl bar 10 kg, Trap bar 25 kg. Real bars vary
* Bar names carry no number or unit, so they read the same for a person who works in pounds
* Tables: see [Exercise library](data-model.md#exercise-library) in the data model
* The app has no screen to create a bar of your own yet. The data model allows it

## Screens and routes

* `/app/programs/exercises`: the list. The query string is read with whitelists, and a bad value falls back to its default. Pages of 20
* The search text is never part of a database query. Up to 1000 rows are read and compared in code, ignoring case and accents, against names in every language, the slug and the equipment
  text. If the read reaches the limit, the list says it may be incomplete
* `/app/programs/exercises/new`: create an own exercise
* `/app/programs/exercises/[id]`: the detail of a public or own exercise. Own ones show edit, delete and merge
* `/app/programs/exercises/[id]/edit`: edit an own exercise
* `/app/progress/[exerciseId]`: the progress history, linked from the detail, see [exercise-history.md](exercise-history.md)
* The list is one block. When it fails it shows an error with a retry link, never an empty list
* Row level security shows only public exercises and the own ones, and rows are checked again in code

## Own exercises

* Created by the signed in person, private, and unique by slug per owner. A private slug can equal a public one
* `createExerciseAction` never reads the owner, origin or slug from the form. The slug comes from the name and avoids every slug the person can see. If a race takes the slug first, the next
  free one is tried
* The names are saved right after the exercise. If that fails, the exercise is removed again so none is left without names
* At least one name is needed, and the other language copies it. Names are up to 120 characters on one line. Descriptions are up to 2000 characters. Unsafe characters are refused
* Actions: `createExerciseAction`, `updateExerciseAction`, `deleteExerciseAction`, `mergeExerciseAction` in `apps/web/src/app/actions/exercises.ts`
* Rows created by the importer are own exercises too, see [programs.md](programs.md)

### Delete

* `public.delete_own_exercise(p_exercise)` locks the exercise row, counts four uses (routine lines, logged sets, saved maxes, and the prescriptions kept by workouts), and deletes, all in one
  transaction
* The count covers any owner. Any use refuses with 23503 `exercise_in_use`, and nothing is lost
* Lines of routines and maxes cascade, and the copies in `workout_log_prescriptions` have no foreign key, so the database alone would not stop the delete. The function does
* A public exercise is never deleted here. Somebody else's private exercise looks like a missing one

### Merge

* `public.merge_own_exercise(p_own, p_public)` moves the caller's routine lines, maxes, logged sets and workout prescription copies to the public exercise, then removes the own one
* Only `exercise_id` changes in those rows. Reps, loads and dates are not touched
* If a workout has sets of both exercises with the same number, the merge is refused with `merge_conflict` and nothing changes
* A line in somebody else's program, for example a coach program, that uses the own exercise is never touched. It blocks the merge with `merge_blocked`
* Own names and descriptions are lost. The public ones are used. There is no undo
* Both functions are `SECURITY INVOKER` and run with the policies of the caller
* Decision record: [ADR 0023](adr/0023-atomic-delete-and-merge-of-own-exercises.md)

## Defaults per exercise

* Columns `default_measure` (`reps`, `seconds`, `meters`) and `default_load_rule` (`total`, `per_dumbbell`, `combined`, `added_to_bodyweight`, `sled`) on `exercises`
* All 195 public exercises have them. On an own exercise they are optional and set when creating or editing
* They are a starting point only. The importer uses them for what a file does not say, and a free set starts with the measure of its exercise. What the person types always wins
* Decision record: [ADR 0028](adr/0028-exercise-default-measure-and-load-rule.md)

## Conventions

* Slugs are lowercase words joined by hyphens, unique among public exercises. A private slug is unique per owner
* A new public exercise goes in a new migration, never by editing an old one, with the pattern of 0005: insert if missing, so it can run again without duplicates. See
  [exercise-catalog.md](exercise-catalog.md)

## Tests

* `packages/shared/src/exercise-library.test.ts`
* `packages/db/src/exercise-delete-merge.test.ts` and the script `packages/db/scripts/exercise-concurrency.mjs`
* `packages/db/src/catalog/*.test.ts`
* `apps/web/src/app/actions/exercises.test.ts`
* End to end: `apps/web/e2e/30-history-progress-library.spec.ts` (search by name, filter by muscle)

## Not done yet

* Images and animations. The column `exercises.animation_path` exists and no screen reads it. The interface shows the name and the description. The license research is in issue #48
* Undoing a merge
* Variants and progressions of an exercise
* A screen to create a bar of your own
