Español: [exercise-catalog.es.md](exercise-catalog.es.md)

# Exercise catalog

The catalog is the set of public exercises that every person can read. It has 195 exercises. The screens that use it are described in [exercise-library.md](exercise-library.md).

## What it holds

* 44 exercises from migration `0005_seed_exercise_library` and 151 from migration `0030_public_exercise_catalog_2026_11`
* Public exercises by category after 0030: strength 82, plyometric 18, sprint 22, core 21, mobility 28, neck 7, conditioning 17
* Each exercise has Spanish and English names, a short description, a category, equipment, primary muscles, and a default measure and load rule
* The 151 new exercises are reviewed data in `packages/db/src/catalog/exercises-2026-11.ts`. The SQL of migration 0030 is generated from that module with the pattern of 0005
* Migration 0030 is data only and additive. It is idempotent (`ON CONFLICT DO NOTHING` by slug) and changes no schema, policy or grant
* Migration 0037 stores the default measure and load rule of all 195 in `exercises.default_measure` and `exercises.default_load_rule`. The values come from
  `packages/db/src/catalog/exercise-defaults.ts`, which lists the 44 of 0005 and reads the 151 from the module
* A private exercise with the same slug does not get in the way. The unique index on slug covers public rows only, and a private slug is unique per person. The migrations do not touch
  private exercises, programs or history
* The catalog holds exercise names only, with no personal data

## Curation rules

* One exercise per movement. A line with several exercises is split into single exercises. `combinedLines` keeps generic example lines of the pattern for supersets
* No near duplicates. If the movement exists with another spelling, add an alias in `aliasesOfExisting` and not a new exercise
* A variant only enters when a coach prescribes it on its own, for example a different grip, equipment or pattern
* Names the way a coach says them in each language. English keeps the usual gym name, Spanish the usual name on the floor
* Slug in lowercase with hyphens, unique among public exercises, 80 characters at most
* Category from the enum: `strength`, `plyometric`, `sprint`, `core`, `mobility`, `neck`, `conditioning`
* Equipment and muscles as identifiers (`trap_bar`, `lower_back`) from the lists in the module. The interface translates them
* Default measure (`reps`, `seconds`, `meters`) and load rule (`total`, `per_dumbbell`, `combined`, `added_to_bodyweight`, `sled`)
* The description says what the movement is. It does not teach technique or make health claims

## How to propose an exercise

* Open an issue with the feature template. Give the Spanish and English names, category, equipment, muscles and what it is used for
* Check the module list and `aliasesOfExisting` first, because it may already exist
* To write it yourself, add an entry in a new module `packages/db/src/catalog/exercises-YYYY-MM.ts`. A module that was already migrated is not edited. Then run `pnpm --filter @gym/db test`
* The tests check slug, names, categories, equipment, duplicates, and that combined lines point to exercises that exist
* The migration is always a new one and follows the pattern of 0005 (insert if missing). Its header holds the audit queries, the rollback and the counts per category
* PGlite tests run the migration on a database with programs and private exercises

## Tests

* `packages/db/src/catalog/exercises-2026-11.test.ts`
* `packages/db/src/catalog/exercises-2026-11-migration.test.ts`
* `packages/db/src/catalog/library-ids.test.ts`

## Not done yet

* Equipment is a text column up to 80 characters with no table. The library filters by it using the identifier list
* There are no name aliases in the database, so the importer does not join the name "Knee-to-wall" with the exercise `ankle-mobility`. The alias is only noted in `aliasesOfExisting`
* There is no power or skill category. Cleans and the lineout throw sit in `strength` and `plyometric`
* Sequences, such as a warm up or a mobility template, are not an exercise. They are a list of exercises
