# ADR 0028: Default measure and load rule per exercise

Español: [0028-exercise-default-measure-and-load-rule.es.md](0028-exercise-default-measure-and-load-rule.es.md)

* Status: accepted, merged on 2026-11-14 (PR #216)
* Date: 2026-11-14
* Issue: 143 (the last database backed gap of "equipment and load type per exercise")

## Resumen

* Migracion 0037, aditiva: dos columnas nulas en `public.exercises`, `default_measure` (`prescription_measure`: reps, seconds, meters) y `default_load_rule` (`load_rule`: total, per_dumbbell, combined, added_to_bodyweight, sled). Los enums ya existentes son la restriccion, nulo significa "sin opinion". `default_bar_id` y `equipment` no cambian
* Equipamiento sigue siendo texto (hasta 80 caracteres) con identificadores de la lista compartida. No se agrega un CHECK contra la lista: rechazaria ejercicios propios viejos con texto libre y la lista crece con el catalogo. La app solo escribe identificadores de la lista y un test mantiene los 195 publicos dentro de ella
* Los 195 ejercicios publicos (44 de la 0005 y 151 de la 0030) reciben sus valores con un solo UPDATE por slug, generado desde `packages/db/src/catalog/exercise-defaults.ts`. Cada columna es `COALESCE(actual, catalogo)`: se puede repetir, nunca pisa un valor que alguien ya puso, y solo toca filas publicas. Un ejercicio propio, aunque tenga el mismo slug, no se toca
* RLS sin cambios: la persona escribe las columnas de SUS ejercicios propios, los publicos siguen de solo lectura salvo las herramientas de administracion. No hay funciones nuevas, asi que `function-grants.test.ts` no cambia
* Son valores de partida y nada mas. Lo que la persona escribe o lo que dice una prescripcion siempre gana, y una linea o serie ya guardada no se lee ni se reescribe desde estas columnas (lo prescrito y lo realizado siguen separados)
* Unir un ejercicio propio con uno publico (ADR 0023): el publico conserva SUS valores, los del propio se van con la fila, igual que los nombres. La funcion de union no cambia y las lineas movidas conservan su medida y regla guardadas
* Orden de despliegue: primero la migracion, luego la app. Para volver atras: primero la app anterior, luego el rollback del encabezado de la migracion

## Context

* Today a line starts from "reps / total" whatever the exercise is, so a plank, a farmer walk or a pull-up with weight need the same two answers every time. The catalog module already carries the right values for the 151 new exercises but the table had no column, and the doc `docs/exercise-catalog.md` listed it as a model gap
* CLAUDE.md: prescribed and performed data stay apart. A default must never become a prescription or a performed value by itself

## Options

* A. Only in code (the module). Rejected: own exercises could never have one, and a coach or the importer could not read it from the database
* B. A child table. Rejected: two scalar values per exercise, a join for nothing
* C. Two nullable columns with the existing enums. Chosen. Additive, no rewrite, no new type
* D. NOT NULL with a default of reps and total. Rejected: it cannot tell "no opinion" from "reps and total", so a default would override a typed value less reliably and every existing own exercise would claim an opinion

## Decision

* Columns, data step and rules as in the Resumen. The migration header holds the audit queries before and after and the rollback
* How a default is used, the same rule everywhere: `typed value ?? default of the exercise ?? reps / total`
  * Own exercise forms (create and edit, es and en): two optional selects, "Measure" and "How the load is read". Empty saves null. The server action validates both with the shared zod schema and writes only to the own private row
  * Detail screen: shows both values when set
  * Routine importer: `measure` and `loadRule` of a line are no longer filled with `reps` and `total` when the file does not say them. If the file does not state them, the exercise it matches (public or own) supplies them, then `reps / total`. A `barKg` in the line means the load is the total with the bar, so it keeps `total`. A default of `added_to_bodyweight` is used only when the line carries a weight added to the body (the importer already derives that case), and never invents a load. Nothing the file states is overridden, and the reps ceiling check keeps using the measure the file states or `reps`
  * Set form: a free set (no prescription line) starts with the measure of the chosen exercise and lets the person change it. A set linked to a line keeps the measure of the line, which is the prescription. The load rule is not asked in a free set (the set does not store it), so it is not used there
  * Program editor: there is no line editor yet, only the importer and the templates. The shared helper `resolveLineDefaults` is the single place a future editor will call
* A merge keeps the public exercise values (see the Resumen). The screen already says that own names and descriptions are lost, and now says it for the defaults too

## Consequences

* Existing lines, sets, maxes and workout copies are untouched. Every screen behaves as before for an exercise without defaults
* The importer now reads the library defaults when it matches an exercise. A file that states `measure` and `loadRule` imports exactly as before
* Not done here: animated figures (issue 48), a filter by default measure in the library list, a line editor, using the load rule in the free set form, aliases of names
