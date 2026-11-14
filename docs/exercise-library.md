# Exercise library

## Resumen

* La biblioteca publica tiene 44 ejercicios en espanol e ingles y 5 barras del sistema, cargados por la migracion 0005
* Es solo texto: nombres, categoria, musculos, equipo y una descripcion corta. Aun no hay imagenes ni animaciones
* Las animaciones necesitan una decision de licencia, ver la seccion Animations

## The screen (issue 143)

* Resumen: Rutinas, opcion Ejercicios (`/app/programs/exercises`). Busca por nombre en es y en, filtra por origen, categoria y equipo, y muestra la ficha de cada ejercicio. Los propios (creados al importar o por la persona) se crean, editan y eliminan solo si ninguna linea de rutina, serie, maximo o entrenamiento los usa. Los publicos son de solo lectura. Detalle y decisiones en el ADR 0014 (seccion Exercise library screen)
* Summary: Routines, Exercises option (`/app/programs/exercises`). It searches by name in es and en, filters by origin, category and equipment and shows the detail of each exercise. Own exercises (created by the import or by the person) are created, edited and deleted only when no routine line, set, max or workout uses them. Public ones are read only. Details and decisions in ADR 0014 (section Exercise library screen)
* Rule that matters: the foreign keys of routine lines and maxes cascade and the prescriptions a workout kept (`workout_log_prescriptions`) have no foreign key, so the database alone would not stop the delete. Since migration 0033 the delete is the function `public.delete_own_exercise`: it locks the exercise row, counts the four uses (of any owner) and deletes in one transaction, so a line added in another tab cannot go with the exercise. `packages/db/src/exercise-delete-merge.test.ts` and `packages/db/scripts/exercise-concurrency.mjs` prove it

## Delete and merge (issues 162 and 163, ADR 0023)

* Resumen: en la ficha de un ejercicio propio hay dos acciones, ambas funciones de la base de datos en una sola transaccion y con las politicas de la persona (SECURITY INVOKER). Eliminar solo si nada lo usa. Unir con un ejercicio publico mueve a el tus lineas de rutina, maximos, series registradas y registros de entrenamientos, y quita el propio
* Lo realizado no se reescribe: de cada serie solo cambia a que ejercicio apunta. Si un entrenamiento tiene series de los dos ejercicios con el mismo numero, no se une nada y se avisa. Los nombres y descripciones propios se pierden, los publicos se usan. No hay deshacer
* Una linea de un programa de otra persona (por ejemplo un entrenador) que use tu ejercicio nunca se toca: bloquea el borrado y la union, y no se cambia nada
* Summary: the detail of an own exercise has two actions, both database functions in one transaction and with the rights of the person (SECURITY INVOKER). Delete only when nothing uses it. Merge into a public exercise moves your routine lines, maxes, logged sets and workout records to it, and removes the own one
* What was performed is not rewritten: a set only changes which exercise it points to. A workout that holds sets of both exercises with the same number refuses the merge and nothing changes. The own names and descriptions are lost, the public ones are used. There is no undo
* A line in somebody else's program (a coach, for example) that uses your exercise is never touched: it blocks the delete and the merge, and nothing changes

## Defaults per exercise (issue 143, ADR 0028)

* Resumen: cada ejercicio puede tener una medida (repeticiones, segundos, metros) y una regla de carga por defecto, columnas `default_measure` y `default_load_rule` de la migracion 0037. Los 195 publicos las traen. En un ejercicio propio se eligen al crear o editar. Son solo el punto de partida: el importador las usa para lo que el archivo no dice y la serie libre empieza con la medida del ejercicio. Lo que escribes siempre manda
* Summary: each exercise can hold a default measure (reps, seconds, meters) and a default load rule, columns `default_measure` and `default_load_rule` of migration 0037. The 195 public ones have them. On an own exercise they are set when you create or edit it. They are only a starting point: the importer uses them for what the file does not say and a free set starts with the measure of its exercise. What you type always wins

## What is in it

* Public exercises have no owner and only an admin can change them. Every person can read them
* Each exercise has a slug, a category, primary muscles, equipment, an optional default bar and a translation in Spanish and in English with a short description
* System bars: olympic 20 kg, women olympic 15 kg, technique 7 kg, EZ curl 10 kg and trap bar 25 kg. Real bars vary, so a person can create a bar of their own and use that weight instead
* Bar names carry no number or unit, so they read the same for a person who works in pounds
* The seed covers every exercise of the reference training block, a test checks it

## Conventions

* Slugs are lowercase words joined by hyphens and unique among public exercises. A private exercise can reuse a slug, they are unique per owner
* Muscles and equipment are stored as plain identifiers such as `lower_back` or `trap_bar`, the interface translates them
* Descriptions say what the movement is, they do not coach technique or make health claims. Technique needs a person, as the reference plan says
* A new exercise goes in a new migration, never by editing an old one. Use the same pattern as 0005: insert if missing, so it can run again without duplicates

## Animations

* Open question, tracked in an issue. Nothing from a third party is included
* `free-exercise-db` is published as public domain (Unlicense) with more than 800 exercises, but its README does not say where its images come from, so the origin has to be checked before using them
* `wger` publishes exercise data under Creative Commons licenses chosen per entry, which brings attribution and share alike conditions that are a poor fit for a product
* The safest option is our own illustrations, like the position diagrams of the reference plan, with an original license, stored in Supabase Storage and referenced by `exercises.animation_path`
* Until then the interface shows the name and the description

## Not done yet

* Images or animations
* Undoing a merge (it removes the own exercise, so the audit queries in the header of migration 0033 are the only trace)
* More exercises: 151 curated ones are prepared in `docs/exercise-catalog.md`, their migration is 0030. People can add private ones
* Translations of muscles and equipment in the interface
* Variants and progressions of an exercise
