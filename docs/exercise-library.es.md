English: [exercise-library.md](exercise-library.md)

# Biblioteca de ejercicios

La biblioteca es la lista de ejercicios a la que apuntan los programas, los máximos y los entrenamientos. Tiene ejercicios públicos y los ejercicios propios de cada persona.

## Qué puede hacer una persona

* Explorar y buscar en la biblioteca en `/app/programs/exercises`
* Filtrar por origen (todos, públicos, propios), categoría, equipo y músculo principal
* Abrir el detalle de un ejercicio, e ir desde ahí a su historial de progreso
* Crear un ejercicio propio, con nombres en español e inglés, una descripción, categoría, equipo y valores por defecto
* Editar o eliminar un ejercicio propio
* Unir un ejercicio propio con uno público
* Los ejercicios públicos son de solo lectura para todos, salvo para las herramientas de administración

## Qué contiene

* 195 ejercicios públicos: 44 de la migración 0005 y 151 de la migración 0030, ver [exercise-catalog.es.md](exercise-catalog.es.md)
* Cada ejercicio tiene un slug, una categoría, músculos principales, equipo, una barra por defecto opcional y una traducción en español e inglés con una descripción corta
* Categorías: `strength`, `plyometric`, `sprint`, `core`, `mobility`, `neck`, `conditioning`
* Los músculos y el equipo se guardan como identificadores simples como `lower_back` o `trap_bar`. La interfaz los traduce en los dos idiomas. Un ejercicio propio puede llevar texto libre de
  equipo de hasta 80 caracteres, que se muestra tal como se escribió
* Las descripciones dicen qué es el movimiento. No enseñan técnica ni hacen afirmaciones de salud
* Barras del sistema, sin persona dueña: barra olímpica 20 kg, barra olímpica de mujer 15 kg, barra de técnica 7 kg, barra EZ 10 kg, barra hexagonal 25 kg. Las barras reales varían
* Los nombres de las barras no llevan número ni unidad, así se leen igual para quien trabaja en libras
* Tablas: ver [Exercise library](data-model.md#exercise-library) en el modelo de datos
* La app todavía no tiene pantalla para crear una barra propia. El modelo de datos lo permite

## Pantallas y rutas

* `/app/programs/exercises`: la lista. La cadena de consulta se lee con listas permitidas, y un valor inválido vuelve a su valor por defecto. Páginas de 20
* El texto de búsqueda nunca forma parte de una consulta a la base de datos. Se leen hasta 1000 filas y se comparan en código, sin importar mayúsculas ni acentos, con los nombres en
  cualquier idioma, el slug y el texto del equipo. Si la lectura llega al límite, la lista avisa que puede estar incompleta
* `/app/programs/exercises/new`: crear un ejercicio propio
* `/app/programs/exercises/[id]`: el detalle de un ejercicio público o propio. Los propios muestran editar, eliminar y unir
* `/app/programs/exercises/[id]/edit`: editar un ejercicio propio
* `/app/progress/[exerciseId]`: el historial de progreso, enlazado desde el detalle, ver [exercise-history.es.md](exercise-history.es.md)
* La lista es un solo bloque. Cuando falla muestra un error con un enlace para reintentar, nunca una lista vacía
* La seguridad por fila muestra solo los ejercicios públicos y los propios, y las filas se revisan de nuevo en código

## Ejercicios propios

* Los crea la persona con la sesión iniciada, son privados y únicos por slug por persona dueña. Un slug privado puede ser igual a uno público
* `createExerciseAction` nunca lee la persona dueña, el origen ni el slug del formulario. El slug sale del nombre y evita todos los slugs que la persona puede ver. Si una carrera se queda
  con el slug primero, se prueba el siguiente libre
* Los nombres se guardan justo después del ejercicio. Si eso falla, el ejercicio se quita de nuevo para que ninguno quede sin nombres
* Se necesita al menos un nombre, y el otro idioma lo copia. Los nombres tienen hasta 120 caracteres en una línea. Las descripciones tienen hasta 2000 caracteres. Los caracteres inseguros se rechazan
* Acciones: `createExerciseAction`, `updateExerciseAction`, `deleteExerciseAction`, `mergeExerciseAction` en `apps/web/src/app/actions/exercises.ts`
* Las filas que crea el importador también son ejercicios propios, ver [programs.es.md](programs.es.md)

### Eliminar

* `public.delete_own_exercise(p_exercise)` bloquea la fila del ejercicio, cuenta cuatro usos (líneas de rutina, series registradas, máximos guardados y las prescripciones que guardan los
  entrenamientos) y elimina, todo en una transacción
* El conteo abarca a cualquier persona dueña. Cualquier uso se rechaza con 23503 `exercise_in_use`, y no se pierde nada
* Las líneas de rutinas y los máximos se borran en cascada, y las copias en `workout_log_prescriptions` no tienen llave foránea, así que la base de datos sola no detendría el borrado. La función sí
* Un ejercicio público nunca se elimina aquí. El ejercicio privado de otra persona se ve como uno inexistente

### Unir

* `public.merge_own_exercise(p_own, p_public)` mueve al ejercicio público las líneas de rutina, los máximos, las series registradas y las copias de prescripción de entrenamientos de quien
  llama, y luego quita el propio
* En esas filas solo cambia `exercise_id`. Las repeticiones, las cargas y las fechas no se tocan
* Si un entrenamiento tiene series de los dos ejercicios con el mismo número, la unión se rechaza con `merge_conflict` y no cambia nada
* Una línea en el programa de otra persona, por ejemplo un programa de entrenador, que use el ejercicio propio nunca se toca. Bloquea la unión con `merge_blocked`
* Los nombres y descripciones propios se pierden. Se usan los públicos. No hay deshacer
* Las dos funciones son `SECURITY INVOKER` y corren con las políticas de quien llama
* Registro de la decisión: [ADR 0023](adr/0023-atomic-delete-and-merge-of-own-exercises.md)

## Valores por defecto por ejercicio

* Columnas `default_measure` (`reps`, `seconds`, `meters`) y `default_load_rule` (`total`, `per_dumbbell`, `combined`, `added_to_bodyweight`, `sled`) en `exercises`
* Los 195 ejercicios públicos las tienen. En un ejercicio propio son opcionales y se eligen al crear o editar
* Son solo un punto de partida. El importador las usa para lo que un archivo no dice, y una serie libre empieza con la medida de su ejercicio. Lo que la persona escribe siempre manda
* Registro de la decisión: [ADR 0028](adr/0028-exercise-default-measure-and-load-rule.md)

## Convenciones

* Los slugs son palabras en minúscula unidas por guiones, únicos entre los ejercicios públicos. Un slug privado es único por persona dueña
* Un ejercicio público nuevo va en una migración nueva, nunca editando una vieja, con el patrón de la 0005: insertar si falta, para poder correr de nuevo sin duplicados. Ver
  [exercise-catalog.es.md](exercise-catalog.es.md)

## Pruebas

* `packages/shared/src/exercise-library.test.ts`
* `packages/db/src/exercise-delete-merge.test.ts` y el script `packages/db/scripts/exercise-concurrency.mjs`
* `packages/db/src/catalog/*.test.ts`
* `apps/web/src/app/actions/exercises.test.ts`
* De extremo a extremo: `apps/web/e2e/30-history-progress-library.spec.ts` (buscar por nombre, filtrar por músculo)

## Pendiente

* Imágenes y animaciones. La columna `exercises.animation_path` existe y ninguna pantalla la lee. La interfaz muestra el nombre y la descripción. La investigación de licencias está en el issue #48
* Deshacer una unión
* Variantes y progresiones de un ejercicio
* Una pantalla para crear una barra propia
