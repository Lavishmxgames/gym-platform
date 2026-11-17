English: [exercise-catalog.md](exercise-catalog.md)

# Catálogo de ejercicios

El catálogo es el conjunto de ejercicios públicos que todas las personas pueden leer. Tiene 195 ejercicios. Las pantallas que lo usan se describen en [exercise-library.es.md](exercise-library.es.md).

## Qué contiene

* 44 ejercicios de la migración `0005_seed_exercise_library` y 151 de la migración `0030_public_exercise_catalog_2026_11`
* Ejercicios públicos por categoría después de la 0030: strength 82, plyometric 18, sprint 22, core 21, mobility 28, neck 7, conditioning 17
* Cada ejercicio tiene nombres en español e inglés, una descripción corta, una categoría, equipo, músculos principales, y una medida y regla de carga por defecto
* Los 151 ejercicios nuevos son datos revisados en `packages/db/src/catalog/exercises-2026-11.ts`. El SQL de la migración 0030 se genera desde ese módulo con el patrón de la 0005
* La migración 0030 es solo datos y aditiva. Es idempotente (`ON CONFLICT DO NOTHING` por slug) y no cambia esquema, políticas ni permisos
* La migración 0037 guarda la medida y la regla de carga por defecto de los 195 en `exercises.default_measure` y `exercises.default_load_rule`. Los valores salen de
  `packages/db/src/catalog/exercise-defaults.ts`, que lista los 44 de la 0005 y lee los 151 del módulo
* Un ejercicio privado con el mismo slug no estorba. El índice único del slug cubre solo las filas públicas, y un slug privado es único por persona. Las migraciones no tocan ejercicios
  privados, programas ni historial
* El catálogo guarda solo nombres de ejercicios, sin datos personales

## Reglas de curación

* Un ejercicio por movimiento. Una línea con varios ejercicios se separa en ejercicios sueltos. `combinedLines` guarda líneas de ejemplo genéricas del patrón para las superseries
* Nada de casi duplicados. Si el movimiento ya existe con otra grafía, se agrega un alias en `aliasesOfExisting` y no un ejercicio nuevo
* Una variante solo entra cuando un entrenador la prescribe por separado, por ejemplo con otro agarre, equipo o patrón
* Nombres como los dice un entrenador en cada idioma. En inglés se mantiene el nombre usual del gimnasio, en español el usual de la sala
* Slug en minúsculas con guiones, único entre los ejercicios públicos, de 80 caracteres como máximo
* Categoría del enum: `strength`, `plyometric`, `sprint`, `core`, `mobility`, `neck`, `conditioning`
* Equipo y músculos como identificadores (`trap_bar`, `lower_back`) de las listas del módulo. La interfaz los traduce
* Medida (`reps`, `seconds`, `meters`) y regla de carga (`total`, `per_dumbbell`, `combined`, `added_to_bodyweight`, `sled`) por defecto
* La descripción dice qué es el movimiento. No enseña técnica ni hace afirmaciones de salud

## Cómo proponer un ejercicio

* Abre un issue con la plantilla de feature. Indica los nombres en español e inglés, categoría, equipo, músculos y para qué se usa
* Revisa antes la lista del módulo y `aliasesOfExisting`, porque puede que ya exista
* Para escribirlo tú, agrega una entrada en un módulo nuevo `packages/db/src/catalog/exercises-YYYY-MM.ts`. Un módulo ya migrado no se edita. Luego corre `pnpm --filter @gym/db test`
* Las pruebas comprueban slug, nombres, categorías, equipo, duplicados, y que las líneas combinadas apunten a ejercicios que existen
* La migración siempre es nueva y sigue el patrón de la 0005 (inserta si falta). Su encabezado lleva las consultas de auditoría, el rollback y los conteos por categoría
* Las pruebas de PGlite corren la migración sobre una base con programas y ejercicios privados

## Pruebas

* `packages/db/src/catalog/exercises-2026-11.test.ts`
* `packages/db/src/catalog/exercises-2026-11-migration.test.ts`
* `packages/db/src/catalog/library-ids.test.ts`

## Pendiente

* El equipo es una columna de texto de hasta 80 caracteres sin tabla. La biblioteca filtra por él con la lista de identificadores
* No hay alias de nombre en la base de datos, por eso el importador no une el nombre "Knee-to-wall" con el ejercicio `ankle-mobility`. El alias solo está anotado en `aliasesOfExisting`
* No hay categoría de potencia ni de habilidad. Las cargadas y el lanzamiento de touch quedan en `strength` y `plyometric`
* Las secuencias, como un calentamiento o una plantilla de movilidad, no son un ejercicio. Son una lista de ejercicios
