# Exercise library

## Resumen

* La biblioteca publica tiene 44 ejercicios en espanol e ingles y 5 barras del sistema, cargados por la migracion 0005
* Es solo texto: nombres, categoria, musculos, equipo y una descripcion corta. Aun no hay imagenes ni animaciones
* Las animaciones necesitan una decision de licencia, ver la seccion Animations

## The screen (issue 143)

* Resumen: Rutinas, opcion Ejercicios (`/app/programs/exercises`). Busca por nombre en es y en, filtra por origen, categoria y equipo, y muestra la ficha de cada ejercicio. Los propios (creados al importar o por la persona) se crean, editan y eliminan solo si ninguna linea de rutina, serie, maximo o entrenamiento los usa. Los publicos son de solo lectura. Detalle y decisiones en el ADR 0014 (seccion Exercise library screen)
* Summary: Routines, Exercises option (`/app/programs/exercises`). It searches by name in es and en, filters by origin, category and equipment and shows the detail of each exercise. Own exercises (created by the import or by the person) are created, edited and deleted only when no routine line, set, max or workout uses them. Public ones are read only. Details and decisions in ADR 0014 (section Exercise library screen)
* Rule that matters: the foreign keys of routine lines and maxes cascade and the prescriptions a workout kept (`workout_log_prescriptions`) have no foreign key, so the database would not stop the delete. The app counts the four uses first, `packages/db/src/exercise-library.test.ts` documents it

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
* Merging an own exercise into a public one, and an atomic delete function (follow up issues of #143)
* More exercises: 151 curated ones are prepared in `docs/exercise-catalog.md`, their migration is 0030. People can add private ones
* Translations of muscles and equipment in the interface
* Variants and progressions of an exercise
