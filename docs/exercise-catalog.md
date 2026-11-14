# Exercise catalog

## Resumen

* El catalogo publico crece con datos revisados en `packages/db/src/catalog/exercises-2026-11.ts` (issue 143): 151 ejercicios nuevos con nombre en espanol y en ingles, categoria, equipo, musculos y una descripcion corta
* La migracion `0030_public_exercise_catalog_2026_11` los inserta en la biblioteca publica: solo datos, aditiva, idempotente (`ON CONFLICT DO NOTHING` por slug), sin cambios de esquema, RLS ni permisos. El SQL se genera desde este modulo con el mismo patron de la 0005
* Un ejercicio propio (privado) con el mismo slug no estorba: el indice unico del slug cubre solo los publicos y el slug privado es unico por persona. La migracion no toca ejercicios privados, programas ni historial
* Los nombres salen de lo que se entrena de verdad (gimnasio y rugby), sin datos personales: solo nombres de ejercicio

### Reglas de curacion

* Un ejercicio por movimiento. Una linea con varios ejercicios se separa en ejercicios sueltos (`combinedLines` guarda ejemplos genericos del patron para las superseries, issue 146)
* Nada de casi duplicados: si ya existe el movimiento con otra grafia, se agrega un alias en `aliasesOfExisting` y no un ejercicio nuevo
* Una variante solo entra si un entrenador la prescribe por separado (agarre, equipo o patron distinto)
* Nombres como los dice un entrenador, en cada idioma. En ingles se mantiene el nombre usual del gimnasio, en espanol el usual de la sala
* Slug en minusculas con guiones, unico entre los publicos y de 80 caracteres como maximo
* Categoria del enum: `strength`, `plyometric`, `sprint`, `core`, `mobility`, `neck`, `conditioning`
* Equipo y musculos como identificadores (`trap_bar`, `lower_back`), la interfaz los traduce
* Medida (`reps`, `seconds`, `meters`) y regla de carga (`total`, `per_dumbbell`, `combined`, `added_to_bodyweight`, `sled`) por defecto del ejercicio; la migracion 0037 las guarda en `exercises` desde `exercise-defaults.ts` (los 44 de la 0005 estan ahi, los 151 salen de este modulo)
* La descripcion dice que es el movimiento, no ensena tecnica ni hace afirmaciones de salud. Los ejercicios de cuello no se prescriben a fallo
* Sin guiones como puntuacion, sin signos de exclamacion

### Como proponer un ejercicio

* Abre un issue con la plantilla de feature, indica nombre en espanol y en ingles, categoria, equipo, musculos y para que se usa
* Revisa antes la lista del modulo y `aliasesOfExisting`: puede que ya exista
* Para escribirlo tu, agrega una entrada en un modulo nuevo `packages/db/src/catalog/exercises-AAAA-MM.ts` (no se edita uno ya migrado) y corre `pnpm --filter @gym/db test`
* Los tests comprueban slug, nombres, categorias, equipo, duplicados y que las lineas combinadas apunten a ejercicios que existen
* La migracion siempre es nueva y usa el patron de la 0005 (inserta si falta). Su encabezado lleva las consultas de auditoria, el rollback y los conteos por categoria; los tests de PGlite la prueban sobre una base con programas y ejercicios privados

### Huecos del modelo

* Medida y regla de carga por defecto: resuelto con la migracion 0037 (ADR 0028), columnas `default_measure` y `default_load_rule`; los 195 publicos las tienen
* El equipo es texto libre de hasta 80 caracteres, sin tabla ni filtro
* No hay alias de nombre, por eso el importador no une "Knee-to-wall" con "Ankle mobility drill"
* No hay categoria de potencia ni de habilidad: las cargadas y el lanzamiento de touch quedan en `strength` y `plyometric`
* Las secuencias (calentamiento, plantilla de movilidad) no son un ejercicio, son una lista de ejercicios

## Summary

* The public catalog grows with reviewed data in `packages/db/src/catalog/exercises-2026-11.ts` (issue 143): 151 new exercises with Spanish and English names, category, equipment, muscles and a short description
* Migration `0030_public_exercise_catalog_2026_11` inserts them into the public library: data only, additive, idempotent (`ON CONFLICT DO NOTHING` by slug), no schema, RLS or grant changes. The SQL is generated from this module with the pattern of 0005
* A private exercise with the same slug does not get in the way: the unique index on slug covers public rows only and a private slug is unique per person. The migration does not touch private exercises, programs or history
* The names come from what people really train (gym and rugby), with no personal data: exercise names only

### Curation rules

* One exercise per movement. A line that holds several exercises is split into single exercises (`combinedLines` keeps generic example lines of the pattern for supersets, issue 146)
* No near duplicates: if the movement exists with another spelling, add an alias in `aliasesOfExisting` and not a new exercise
* A variant only enters when a coach prescribes it on its own (different grip, equipment or pattern)
* Names the way a coach says them, in each language. English keeps the usual gym name, Spanish the usual name on the floor
* Slug in lowercase with hyphens, unique among public ones and 80 characters at most
* Category from the enum: `strength`, `plyometric`, `sprint`, `core`, `mobility`, `neck`, `conditioning`
* Equipment and muscles as identifiers (`trap_bar`, `lower_back`), the interface translates them
* Default measure (`reps`, `seconds`, `meters`) and load rule (`total`, `per_dumbbell`, `combined`, `added_to_bodyweight`, `sled`) of the exercise; migration 0037 stores them in `exercises` from `exercise-defaults.ts` (the 44 of 0005 are listed there, the 151 come from this module)
* The description says what the movement is, it does not teach technique or make health claims. Neck exercises are never prescribed to failure
* No dashes as punctuation, no exclamation marks

### How to propose an exercise

* Open an issue with the feature template, with the Spanish and English names, category, equipment, muscles and what it is used for
* Check the module list and `aliasesOfExisting` first: it may already exist
* To write it yourself, add an entry in a new module `packages/db/src/catalog/exercises-YYYY-MM.ts` (a module that was already migrated is not edited) and run `pnpm --filter @gym/db test`
* The tests check slug, names, categories, equipment, duplicates and that combined lines point to exercises that exist
* The migration is always a new one and follows the pattern of 0005 (insert if missing). Its header holds the audit queries, the rollback and the counts per category; PGlite tests run it on a database with programs and private exercises

### Model gaps

* Default measure and load rule: solved by migration 0037 (ADR 0028), columns `default_measure` and `default_load_rule`; all 195 public ones have them
* Equipment is free text up to 80 characters, with no table and no filter
* There are no name aliases, so the importer does not join "Knee-to-wall" with "Ankle mobility drill"
* There is no power or skill category: cleans and the lineout throw sit in `strength` and `plyometric`
* Sequences (warm up, mobility template) are not an exercise, they are a list of exercises
