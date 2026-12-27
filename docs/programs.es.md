English: [programs.md](programs.md)

# Programas de entrenamiento

Un programa es un plan de semanas, sesiones y líneas de ejercicio. La interfaz lo llama rutina.

## Qué puede hacer una persona

* Crear un programa desde una plantilla o vacío
* Importar un programa desde un archivo JSON o markdown, ver [Importar desde un archivo](#importar-desde-un-archivo)
* Ver un programa semana por semana y día por día, con la prescripción de cada ejercicio
* Activar un borrador con una fecha de inicio. Una persona tiene un solo programa activo a la vez
* Mover la fecha de inicio del programa activo, terminarlo o eliminar cualquier programa
* Empezar un entrenamiento desde una sesión de gimnasio, ver [workout-log.es.md](workout-log.es.md)

## Prescrito y realizado

* Un programa guarda lo prescrito. Lo que la persona hizo vive en el registro de entrenamientos, nunca en las tablas del programa
* Las cargas por porcentaje se guardan como porcentaje del 1RM. Los kilos se calculan al mostrarlos, con el máximo actual, en la unidad de la persona y redondeados a los discos. Ver
  [one-rep-max.es.md](one-rep-max.es.md)
* Sin un máximo registrado, una línea por porcentaje muestra el porcentaje y pide el máximo
* Tablas: ver [Prescribed](data-model.md#prescribed) en el modelo de datos

## Pantallas y rutas

* `/app/programs`: los programas propios. El activo, los borradores y los terminados. Con enlaces para crear e importar
* `/app/programs/new`: formulario de creación con nombre, objetivo y plantilla
* `/app/programs/[id]`: un programa. Selector de semana, una tira de siete días, las sesiones del día elegido con sus bloques y el contexto de la semana (fase, etiqueta, notas, km de
  carrera, nivel de core)
* `/app/programs/[id]/sessions/[workoutId]`: una sesión con sus bloques y líneas, y el panel para empezar un entrenamiento. Una sesión pasada pregunta qué día se hizo, ver [workout-log.es.md](workout-log.es.md#registrar-una-sesión-pasada)
* `/app/programs/import`: importar desde un archivo
* `/app/programs/exercises`: la biblioteca de ejercicios, ver [exercise-library.es.md](exercise-library.es.md)
* `/app/programs/history`: entrenamientos terminados, ver [workout-log.es.md](workout-log.es.md)
* La página del programa no muestra líneas de ejercicio. Las líneas están en la página de la sesión
* Una línea se lee así: `4 sets of 5`, luego la carga (`75% of 1RM, 112.5 kg`), el descanso, el equipo y la indicación
* Las medidas se muestran como `30 s` o `20 m`. `each side` aparece cuando el objetivo es por lado. Una regla de carga aparece cuando no es el total simple, por ejemplo `24 kg (per dumbbell)`
* Una línea guardada como `bodyweight` en un ejercicio con carga externa no tiene peso indicado y no muestra carga, ver [Líneas sin peso indicado](#líneas-sin-peso-indicado)
* El panel de inicio sigue al programa activo, o al borrador más nuevo si no hay uno activo. Un programa terminado nunca se sigue
* Toda consulta que parte de un programa nombra a la persona dueña. Un entrenador con consentimiento puede leer el programa de un cliente por la seguridad por fila, y nunca aparece como
  propio del entrenador
* El id del programa de otra persona responde 404. Una consulta que falla muestra un error y nunca una lista vacía

## Activación

* El panel de activación está en la página del programa. Un borrador muestra el campo de fecha y el botón de activar. Un programa activo muestra "cambiar fecha de inicio" y "terminar"
* La fecha de inicio es hoy por defecto, en la zona horaria del perfil. Puede estar hasta 90 días adelante
* Puede ir atrás 14 días, o más mientras hoy siga dentro del programa: 7 días por semana del programa, menos 1. Vale el mayor de los dos (`programStartWindow`)
* Un programa sin semanas, de 1 o de 2 semanas va 14 días atrás, así que uno de 1 o 2 semanas puede estar ya terminado. Un programa de 4 semanas va 27 días atrás
* Si hay otro programa activo, la página avisa que activar este lo termina
* Activar termina al otro programa activo en la misma transacción. Su `ends_on` es el día anterior al nuevo inicio, u hoy cuando el nuevo inicio es posterior, nunca antes de su propio inicio
* Activar de nuevo el programa activo solo mueve su fecha de inicio, dentro de la misma ventana
* Elegir o mover una fecha de inicio nunca cambia un entrenamiento registrado
* Un programa terminado no se puede activar otra vez
* Terminar pone `status` en `finished` y llena `ends_on` cuando está vacío con el mayor entre hoy y `starts_on`. Terminar dos veces no cambia nada
* Terminar pide una confirmación. Solo un programa activo lo ofrece
* El estado se muestra con un icono y una palabra: borrador, activo, terminado
* La semana del programa activo se cuenta desde `starts_on`. Un inicio futuro muestra cuándo empieza
* Hoy es la fecha en `profiles.timezone`, y UTC cuando la zona falta o no es válida. La app y la base de datos usan la misma regla
* Registros de las decisiones: [ADR 0015](adr/0015-one-active-program-per-person.md) y [ADR 0034](adr/0034-program-start-window-follows-weeks.md) para la ventana

## Eliminar un programa

* Eliminar está detrás de una confirmación que nombra el programa
* Borra el programa y su prescripción. Los entrenamientos registrados se quedan, y su vínculo con la sesión pasa a nulo
* Si la eliminación falla, la lista muestra un error

## Crear un programa

* El formulario envía un nombre (hasta 120 caracteres), un objetivo opcional (hasta 500) y una plantilla. `programInputSchema` los valida
* `buildProgramPlan` devuelve el plan de la plantilla en el idioma de la persona. El texto se guarda en el idioma del momento y no cambia después
* Las plantillas son puntos de partida, no una prescripción para una persona:
  * `full_body_3`: cuatro semanas, tres sesiones de gimnasio por semana (lunes, miércoles y viernes). Las semanas 1 a 3 son una fase de construcción y la semana 4 es una fase de descarga
  * `conditioning_2`: dos semanas, dos sesiones por semana. Usa segundos, metros, por lado y reglas de carga, con cargas por esfuerzo y sin pesos
  * `blank`: sin semanas. La app no tiene pantalla para agregar semanas, sesiones o líneas a un programa
* La acción busca los ejercicios de la plantilla en la biblioteca pública por slug. Si falta alguno, no se crea nada
* `public.create_program(p_name, p_goal, p_plan)` construye todo el programa en una transacción. Corre como quien llama (`SECURITY INVOKER`), así que la seguridad por fila y los topes se
  aplican a cada fila
* La persona dueña siempre es quien llama, el origen siempre es `manual` y quien lo crea es la misma persona. Nada del formulario ni del plan puede cambiarlo
* Si una respuesta nunca llega, la lista muestra lo que existe. La persona no reintenta a ciegas

## Importar desde un archivo

* `/app/programs/import` recibe un archivo `.json`, `.md` o `.markdown`, o texto pegado. El botón revisa el archivo primero
* La vista previa muestra semanas, sesiones, líneas y fases, una semana a la vez, con las cargas calculadas desde el 1RM. Muestra los errores con su línea y avisos como un 1RM que falta
* Los ejercicios que no están en la biblioteca se listan. La persona elige uno de la biblioteca o crea uno propio. Nada se adivina, y no se puede guardar hasta responder todos
* Guardar como borrador crea el programa con una llamada a `create_program`. Una importación siempre es un borrador
* La pantalla trae un texto de ejemplo para dar a un asistente, con las reglas del formato
* Ejemplos ficticios: `docs/examples/routine-import.example.json` y `docs/examples/routine-import.example.md`
* Las rutinas reales, los 1RM y los pesos corporales nunca van al repositorio. La carpeta `programs-private/` la ignora git
* El texto de un archivo es dato y nunca se ejecuta ni se envía a un asistente. El texto de ataque está probado, ver [prompt-injection.es.md](prompt-injection.es.md)

### Lectura del archivo

* `parseRoutineText(text, locale)` en `packages/shared/src/program-import-parse.ts` corre en el navegador y otra vez en el servidor
* Límites: 200000 bytes de texto, profundidad de anidación 14, una clave `__proto__` se rechaza, hasta 30 problemas informados con su línea
* Un texto que no empieza con `{` o `[` se lee como markdown con `readRoutineMarkdown` y produce el mismo objeto que el JSON.
  El mismo esquema `programImportSchema` valida los dos. Ver [ADR 0018](adr/0018-markdown-routine-format.md)

### El formato, versión 1

* Nivel superior: `version`, `name`, `goal`, `weeks`, `phases`, `weekLabels`, `weekNotes`, `weekRunKm`, `coreLevels`, `sessions`, `progressions`
* `weeks` va de 1 a 60. `phases` es opcional y, si está, cubre todas las semanas en orden sin huecos ni solapes
* Las listas con una entrada por semana deben tener exactamente `weeks` entradas
* `sessions[]`: `weekday` (1 lunes a 7 domingo, una sesión por día), `title`, `kind` (`gym`, `run`, `rest`, `mobility`), `weeks` opcional y `sections[]`
* `sections[]`: `label`, `kind`, `durationMinutes` y `weeks` opcionales, y `exercises[]`
* `exercises[]`: `exercise` (slug) o `name`, `loadType` (`percent_1rm`, `fixed_kg`, `bodyweight`, `rpe`; `bodyweight` por defecto), `measure`, `perSide`, `loadRule`, `unit`, `cue`,
  `equipment`, `barKg`
* Cada ejercicio tiene exactamente uno de `fixed` (un paso para todas las semanas) o `progression` (el nombre de una tabla)
* Un paso tiene `sets` y `reps` juntos (reps es un número o `[min, max]`), o `text` para lo que no son series y repeticiones. Puede agregar `percent1rm`, `fixedKg`, `rpe` y `restSeconds`
* Un paso `null` en una tabla de progresión significa que el ejercicio no se hace esa semana
* En un ejercicio de peso corporal, `fixedKg` es la carga añadida al cuerpo
* Si falta `measure` o `loadRule`, el ejercicio de la biblioteca que coincide aporta su valor por defecto, luego repeticiones y total ([ADR 0028](adr/0028-exercise-default-measure-and-load-rule.md)).
  La vista previa anota cada línea que tomó un valor por defecto
* Un ejercicio de tiempo debe decir `measure: seconds`. Una plancha con `reps: 300` y sin medida se rechaza por el tope de 200 repeticiones
* El formato no tiene campo para un 1RM ni para un peso corporal

### Coincidencia y guardado

* La coincidencia está en `program-import-match.ts`. Primero el slug, luego el nombre sin importar mayúsculas ni acentos en cualquier idioma. Un ejercicio propio gana sobre uno público
* Los nombres desconocidos reciben hasta tres sugerencias que nunca se eligen por la persona. Una decisión es `use` o `create`
* `buildImportPreview` y `analyzeImport` construyen la vista previa. Una línea de la vista previa la lee el mismo `prescriptionText` que la página del programa
* `importProgramAction` lee la biblioteca con la sesión, llama a `prepareImport` y luego a `create_program`
* `create_program` también lee `new_exercises` (hasta 200 ejercicios privados creados en la misma transacción), los campos de texto de las líneas, las etiquetas de semana y los km de carrera
* Errores: `consent_required`, `invalid_input`, `catalog_too_large`, `invalid_file`, `unresolved`, `too_large`, `conflict` (un slug tomado al mismo tiempo),
  `invalid_group`, `limit_reached`, `value_out_of_range`, `save_failed`, `unavailable`
* El plan enviado a la base de datos está limitado a 600000 bytes
* `importProgram(db, file)` en `packages/shared/src/program-import.ts` es una función para scripts. La conexión debe actuar como la persona dueña. No hay línea de comandos para ejecutarla
* La carga se guarda como porcentaje. El 1RM nunca se lee del archivo, la persona lo registra en la app

## Grupos de ejercicios

* Una biserie, triserie o circuito es un grupo de líneas en un bloque. Ver [ADR 0022](adr/0022-exercise-groups-supersets.md)
* Columnas en `workout_exercises` y `workout_log_prescriptions`: `group_label`, `group_position`, `group_rounds`, `group_rest_seconds`
* Un grupo tiene de 2 a 10 líneas (una regla de la base de datos) y de 1 a 100 rondas. Una sección tiene como máximo 30 líneas, así que el esquema de importación permite como máximo 15 grupos por bloque. El nombre biserie, triserie o circuito sale del número de líneas y no se guarda
* En un grupo, las series de una línea son las rondas, y una línea no tiene descanso propio. El único descanso viene después de cada ronda
* En markdown: `* group: A | rounds: 3 | rest: 90 s`, luego cada ejercicio con `| group: A`
* Los errores de `create_program` para grupos empiezan con `invalid_group:` o `limit_reached:`
* `GroupCard` muestra un grupo en la página de la sesión, el entrenamiento abierto, el detalle terminado y la vista previa de la importación. El entrenamiento abierto se registra por rondas
  con `planRounds`

## Medidas, lados y reglas de carga

* Cada línea tiene una medida (`reps`, `seconds`, `meters`), `per_side` y una regla de carga (`total`, `per_dumbbell`, `combined`, `added_to_bodyweight`, `sled`)
* Topes: 200 repeticiones, 3600 segundos, 2000 metros (`MEASURE_CEILING`). Es el límite de la app, la base de datos permite más, ver [ADR 0050](adr/0050-long-aerobic-sets.md)
* `programPlanSchema` revisa el plan antes de enviarlo: series de 1 a 100, la cantidad hasta el tope de su medida, mínimo no mayor que el máximo, esfuerzo de 1 a 10, descanso hasta 7200,
  nivel de core de 1 a 10
* Una semana puede llevar un nivel de core (1 a 10), que se muestra en la página del programa
* Un plan que no pasa esta revisión no se envía y la acción responde `save_failed`

## Líneas sin peso indicado

* Una línea para la que el archivo no da tipo de carga se guarda como `bodyweight`. Si el ejercicio usa carga externa, las pantallas la leen como sin peso indicado y no muestran carga, nunca "peso corporal"
* La regla de carga se mantiene cuando no es el total simple, por ejemplo `4 sets of 10 · per dumbbell`
* La regla es `usesExternalLoad` en `packages/shared/src/exercise-load.ts`. Se aplica al dibujar la pantalla, no cambia nada guardado y los programas guardados se leen igual
* En orden: una línea leída como sumada al peso corporal es peso corporal. Una línea por mancuerna, combinada o de trineo es externa
* Luego el ejercicio: un valor por defecto de sumado al peso corporal o el equipo `bodyweight` es peso corporal. El equipo `barbell`, `dumbbell`, `machine`, `cable`, `trap_bar`, `sled`,
  `kettlebell`, `ez_bar`, `landmine`, `sandbag` o `medicine_ball`, una barra usual, o un valor por defecto por mancuerna, combinado o de trineo es externo
* Una bicicleta o una cuerda (`bike`, `jump_rope`, `battle_rope`) sin barra habitual ni otra regla de carga no muestra carga ni "peso corporal" (`takesNoLoad`)
* Una línea con texto libre no muestra "peso corporal", y sí su regla de carga cuando no es el total simple
* Cualquier otro ejercicio se lee "peso corporal" como antes. Incluye una banda, un cajón o una barra de dominadas, y un ejercicio propio sin equipo, barra ni regla por defecto, como uno creado al importar
* Un archivo que dice `bodyweight` en un ejercicio con carga externa tampoco muestra carga, porque la línea guardada no permite distinguirlo
* Para conservar "peso corporal" en una línea sin peso, escribe la regla sumado al peso corporal (`loadRule: added_to_bodyweight` en JSON, `rule: added to bodyweight` en markdown).
  Se lee `bodyweight (added to body weight)`
* Aplica a la vista previa de la importación, Hoy, la página de la sesión, el entrenamiento abierto y terminado y el historial del ejercicio
* El formulario de serie no cambia: el peso de estas líneas se puede escribir o dejar vacío

## Límites en la base de datos

* Por persona: 20 programas, contando los manuales y los de un entrenador
* Por programa: 60 semanas, 60 fases, 3000 líneas
* Por semana: 14 sesiones. Por sesión: 12 secciones. Por sección: 30 líneas
* Porcentaje mayor que 0 y hasta 120, series de 1 a 100, repeticiones de 1 a 200 (3600 segundos, 2000 metros), esfuerzo de 1 a 10, descanso hasta 7200 segundos, día de la semana de 1 a 7
* Un tope alcanzado y un valor fuera de rango dan el mismo código 23514. El mensaje de un tope empieza con `limit_reached:`. La app muestra "límite alcanzado" o "valor fuera de rango"
* Un plan de más de 600000 bytes se rechaza con `limit_reached: plan too large`
* Los topes corren con bloqueos consultivos, así que dos solicitudes a la vez no pueden pasar las dos
* El padre de una fila no puede cambiar, así que un tope no se salta moviendo filas
* Los límites de texto siguen el [ADR 0009](adr/0009-training-scope-and-database-limits.md)
* `failure()` en `apps/web/src/app/actions/programs.ts` traduce los errores: 23514 con el prefijo a `limit_reached`, otro 23514 a `value_out_of_range`, sin código o un 5xx a `unavailable`,
  cualquier otro a `save_failed`
* Subir un tope requiere una migración

## Acciones del servidor

* `apps/web/src/app/actions/programs.ts`: `createProgramAction`, `deleteProgramAction`, `activateProgramAction`, `finishProgramAction`
* `apps/web/src/app/actions/program-import.ts`: `importProgramAction`
* `apps/web/src/app/actions/workouts.ts`: `startPlannedWorkoutAction`
* Los formularios envían ids y valores, nunca una persona dueña. Las entradas se validan con esquemas zod de `packages/shared`, por ejemplo `activateProgramInputSchema`
* Los errores de activación tienen mensajes en es y en bajo `Programs.activation.errors`

## Objetos de la base de datos

* Tablas: `programs`, `program_phases`, `program_weeks`, `workouts`, `workout_sections`, `workout_exercises`. Ver [Prescribed](data-model.md#prescribed)
* Funciones: `public.create_program`, `public.activate_program(p_program, p_starts_on)`, `public.finish_program(p_program)`. Todas tienen ruta de búsqueda vacía y ningún argumento de dueño,
  y solo `authenticated` puede ejecutarlas
* `create_program` es `SECURITY INVOKER`. Las otras dos son `SECURITY DEFINER` y actúan solo sobre los programas de `auth.uid()` (migración 0045, [ADR 0036](adr/0036-program-status-only-through-functions.md))
* Una llamada directa no puede actualizar `status`, `starts_on` ni `ends_on`, y solo puede insertar un borrador sin fechas. `name` y `goal` siguen actualizables
* Índice: `programs_one_active_per_user`, un índice único parcial sobre `user_id` donde `status = 'active'`
* `activate_program` rechaza un programa terminado (`program_finished`), un programa que no es de quien llama (`program_not_found`) y una fecha fuera de la ventana (`start_out_of_window`)
* `activate_program` devuelve el id del programa que terminó, o nulo

## Comprobaciones manuales

* Ningún agente puede llegar a una base de datos real. La llamada por la Data API se comprueba a mano después de las migraciones, en una base de pruebas con una cuenta de prueba
* `public.create_program(p_name text, p_goal text, p_plan jsonb)` devuelve un uuid, es `VOLATILE` y se puede llamar con argumentos con nombre
* Comprobación 1: inicia sesión para obtener un token de acceso. Llama a `POST $SUPABASE_URL/rest/v1/rpc/create_program` con la cabecera `apikey` y `Authorization: Bearer <token>`. Con el
  plan `{"phases":[],"weeks":[]}` responde 200 con un uuid
* Comprobación 2: la misma llamada con la clave anon como `Authorization` responde 401 o 403, nunca un uuid
* Comprobación 3: un plan con un texto `padding` de más de 600000 bytes responde 400 con código 23514 y un mensaje que empieza con `limit_reached:`
* Comprobación 4: una línea con `target_rpe` 11 responde 400 con código 23514 y un mensaje sobre una restricción check. Usa el id de cualquier ejercicio público como `<EXERCISE_ID>`:

```json
{
  "p_name": "check",
  "p_goal": null,
  "p_plan": {
    "phases": [{ "name": "Block", "kind": "strength", "first_week": 1, "last_week": 1 }],
    "weeks": [
      {
        "week_number": 1,
        "phase_index": 0,
        "workouts": [
          {
            "weekday": 1,
            "title": "Day 1",
            "kind": "gym",
            "sections": [
              {
                "position": 1,
                "label": "Main",
                "kind": "strength",
                "duration_minutes": 40,
                "exercises": [{ "exercise_id": "<EXERCISE_ID>", "position": 1, "sets": 3, "reps_min": 5, "reps_max": 5, "load_type": "rpe", "target_rpe": 11 }]
              }
            ]
          }
        ]
      }
    ]
  }
}
```

* Si no se encuentra la función (404, PGRST202), recarga la caché del esquema con `NOTIFY pgrst, 'reload schema';`
* Después, borra el programa de prueba desde la app
* Comprobación de bloqueo mutuo con dos sesiones SQL sobre un programa con secciones S1 y S2: A inserta una línea en S1, B inserta una línea en S2, luego A inserta en S2 y B en S1, sin
  confirmar. Una espera a la otra y ninguna falla con 40P01
* Comprobación de tope con dos sesiones SQL sobre una sección con 29 líneas: las dos insertan una línea sin confirmar la primera. La segunda espera y, cuando la primera confirma, falla con
  `limit_reached: too many rows in workout_exercises`

## Pruebas

* `packages/shared/src/program.test.ts`: plantillas y cálculo de la carga. `program-measures.test.ts`: medidas y topes
* `packages/shared/src/exercise-load.test.ts`: qué líneas se leen sin peso indicado
* `packages/shared/src/program-import.test.ts`, `routine-import.test.ts`, `exercise-groups.test.ts`: esquema, límites, markdown, coincidencia, vista previa y carga útil
* `packages/db/src/program-contract.test.ts`, `program-limits.test.ts`, `program-activation.test.ts`: las funciones y políticas reales en PostgreSQL
* `packages/db/src/program-activation-window.test.ts`: los dos límites de la fecha de inicio, la app y la base de datos lado a lado, y la migración 0043
* `packages/db/src/program-import.test.ts`, `routine-import.test.ts`, `exercise-groups.test.ts`, `exercise-groups-import.test.ts`: importación y grupos
* `packages/db/src/program-caps-followup.test.ts` corre en pglite, una sola conexión. Prueba que cada inserción toma y libera los bloqueos consultivos y que el bloqueo del programa va antes
  que el de la sección en el código de la función. No puede probar que un segundo escritor espera, por eso las comprobaciones manuales lo cubren
* `apps/web/src/app/actions/programs.test.ts`, `program-activation.test.ts`, `program-import.test.ts`: las acciones
* `apps/web/src/app/[locale]/app/programs/programs-pages.test.ts`: las páginas, incluido el 404 para el programa de otra persona
* `apps/web/src/components/program-activation.test.ts`, `program-import.test.ts`, `apps/web/src/lib/import-analysis.test.ts`, `prescription-wording.test.ts`: componentes y textos
* De extremo a extremo: `apps/web/e2e/20-routine-and-workout.spec.ts`, ver [e2e.md](e2e.md)

## Pendiente

* Un programa no se puede editar después de crearlo. No hay acción que cambie sus semanas, sesiones o líneas. Activar, la fecha de inicio, terminar y eliminar son los únicos cambios
* Un programa terminado no se puede activar otra vez. Hay que crear o importar uno nuevo
* La app ofrece terminar solo para un programa activo. Un borrador se elimina, no se termina
* Las plantillas no permiten elegir días, nivel ni equipo
* Una línea por porcentaje muestra su peso con el máximo actual, no con el máximo del día en que se hizo el programa
* No hay línea de comandos para ejecutar el importador, y registrar el 1RM desde un archivo no está soportado
* Todavía no existe una pantalla de entrenador para programas
