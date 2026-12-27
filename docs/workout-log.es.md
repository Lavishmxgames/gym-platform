English: [workout-log.md](workout-log.md)

# Registro de entrenamientos

El registro de entrenamientos guarda lo que una persona hizo. Está separado del programa, que guarda lo prescrito.

## Qué puede hacer una persona

* Empezar un entrenamiento libre para hoy, o empezar uno desde una sesión de gimnasio de un programa
* Registrar una sesión pasada con el día en que se hizo, ver [Registrar una sesión pasada](#registrar-una-sesión-pasada)
* Agregar series con ejercicio, barra, cantidad, peso total y esfuerzo
* Quitar una serie de un entrenamiento abierto
* Terminar un entrenamiento, o descartar uno abierto
* Leer los entrenamientos terminados en el historial, del más nuevo al más antiguo, agrupados por mes
* Leer el historial de un ejercicio, ver [exercise-history.es.md](exercise-history.es.md)

## Prescrito y realizado

* La prescripción se lee del programa mientras el entrenamiento está abierto. Nunca se copia a `set_logs`
* Una serie guarda solo el vínculo con su línea (`set_logs.workout_exercise_id`), la regla de carga y el lado, y lo que la persona confirmó
* Al terminar el entrenamiento, la base de datos guarda una copia de lo prescrito en `workout_log_prescriptions`. Editar el programa después o registrar un 1RM nuevo no mueve la comparación
* Tablas: ver [Performed](data-model.md#performed) y [Prescribed](data-model.md#prescribed) en el modelo de datos

## Pantallas y rutas

* `/app/log`: los últimos 20 entrenamientos, del más nuevo al más antiguo, y un botón para empezar uno libre para hoy en la zona horaria de la persona
* `/app/log/[id]`: un entrenamiento abierto. Las líneas planificadas con sus formularios, las demás series agrupadas por ejercicio, un botón para quitar cada serie, terminar (arriba y abajo) y
  descartar, ver [El entrenamiento abierto](#el-entrenamiento-abierto)
* `/app/log/[id]` de un entrenamiento terminado: la prescripción guardada junto a las series registradas. Solo lectura, sin formulario ni botón para quitar
* `/app/programs/history`: entrenamientos terminados, del más nuevo al más antiguo, agrupados por mes. Filtros por mes y rutina, y páginas. Solo lectura
* `/app/programs/[id]/sessions/[workoutId]`: el panel para empezar un entrenamiento planificado, ver [programs.es.md](programs.es.md)
* El entrenamiento de otra persona responde 404. Las dos listas nombran a la persona dueña, porque un entrenador con consentimiento puede leer a un cliente por la seguridad por fila
* Una consulta que falla muestra una página de error y nunca una lista vacía
* Los pesos se muestran en la unidad del perfil. Una serie escrita en esa unidad muestra el valor exacto escrito. En la otra unidad se convierte y se redondea a pasos cómodos para los discos
* Una lectura de las series de un entrenamiento que llega a 1000 filas, el tope de la API, muestra la página de error, abierto o terminado. Nunca se muestra una parte como si fueran todas

## Empezar un entrenamiento

* `startWorkoutAction` crea un entrenamiento libre para hoy. `startPlannedWorkoutAction` crea uno vinculado a una sesión
* Un inicio planificado comprueba que la sesión sea de gimnasio y de un programa de la persona con la sesión iniciada
* Un entrenamiento abierto de la misma sesión se retoma. Otro entrenamiento abierto pide terminarlo primero y enlaza a él
* Una persona tiene como máximo un entrenamiento abierto. El índice único `workout_logs_one_open` lo exige, así que dos toques a la vez dejan uno
* El día es `performed_on`, en la zona horaria del perfil, y UTC cuando no tiene una que sirva. Un inicio queda con la fecha de hoy salvo que la persona elija otro día para una sesión pasada

## Registrar una sesión pasada

* Registro de la decisión: [ADR 0035](adr/0035-log-a-past-session-with-its-date.md)
* La página de la sesión pregunta qué día se hizo cuando el día planeado es anterior a hoy, la rutina está activa o terminada y ya empezó, y la sesión se puede empezar
* Las opciones son el día planeado (por defecto), hoy, y otro día con un campo de fecha desde el inicio de la rutina hasta hoy. El botón nombra el día elegido
* Una sesión de hoy o posterior, un borrador y la pestaña Hoy empiezan como antes, con la fecha de hoy
* El formulario envía `day` (una fecha, u `other` con `otherDay`). `startPlannedWorkoutAction` lee el inicio y el estado de la rutina, y rechaza cualquier otro día con `invalid_day`. Nunca cambia un día rechazado por hoy
* Un registro abierto de la misma sesión se retoma con el día que tiene. Cuando no es el día pedido (hoy en un inicio sin elección, también en uno libre), el registro lo dice con su fecha (`?notice=resumed_other_day`). Para cambiar el día, descártalo y empieza de nuevo
* Una fecha escrita junto al día planeado o a hoy se rechaza con `day_conflict`. Puede pasar antes de que la página sea interactiva o sin JavaScript. Hasta entonces el botón no nombra ningún día
* Elegir el día planeado u hoy vacía el campo de fecha. Sin JavaScript, un texto fuera de rango en ese campo impide enviar hasta borrarlo
* El panel dice que sus cargas usan el 1RM actual, y el registro el del día elegido
* El día no se puede cambiar una vez terminado el entrenamiento

### La fecha en la base de datos

* El disparador `workout_logs_day_window` (migración 0044) revisa `performed_on` al insertar, y en una actualización que lo cambia o vincula el registro a otra sesión
* Nunca después de hoy en la zona horaria del perfil. Hacia atrás hasta el inicio de la rutina de la sesión, cuando no es un borrador. Hoy y ayer se aceptan siempre, también en un entrenamiento libre
* "Nunca en el futuro" es relativo a la zona horaria del perfil, que la persona puede cambiar, así que un día puede ir por delante de la fecha en otra zona
* Un día fuera de los límites responde 23514 `performed_on_out_of_window`. Un cambio en un registro terminado responde 55000 `date_of_finished_workout`
* Terminar, las notas y quitar el vínculo no se revisan. Las filas ya guardadas no se revisan, tampoco cuando el inicio de una rutina se mueve más tarde
* El límite obliga a quien está sujeto a la seguridad por fila. La persona dueña de la base de datos, un rol que se la salta (el rol de servicio) y una función `SECURITY DEFINER` de un rol así no quedan sujetos
* Una persona puede mover el inicio de su propia rutina por la API y luego registrar días más antiguos
* Las series no tienen un día propio, siguen a su registro

### Qué sigue el día del registro

* El historial, la lista de registros, las semanas y las páginas de progreso usan `performed_on`
* El [último peso registrado](#último-peso-registrado) se lee hasta el día del registro abierto
* El registro abierto muestra las cargas del 1RM medido en o antes de su día, y la copia guardada usa el mismo
* Un registro con fecha anterior al día en que se abrió no muestra duración ni horas. Los paneles del entrenamiento abierto, el control para terminar y su confirmación nombran su día
* `/app/log` lee el registro abierto aparte, así uno antiguo sigue en la lista más allá de los 20 últimos

## El entrenamiento abierto

### Una sesión planificada

* Cada línea muestra lo prescrito, las series hechas con sus botones para quitarlas y el formulario de la siguiente serie, sin ningún enlace que abrir
* El formulario muestra la cantidad, el peso con su unidad en la etiqueta y Guardar. Debajo aparecen el total y la barra, y también el último peso registrado cuando lo hay
* La barra, total o solo discos, la unidad y el esfuerzo están dentro de "Barra, unidad y esfuerzo", un `details` nativo cerrado por defecto. Sus campos se envían con la serie. Su título dice el esfuerzo cuando hay uno escrito. Al guardar una serie el esfuerzo se vacía, y un error de estos campos lo abre
* El número sobre el formulario es el que tendrá la serie. Fuera de un grupo, al terminar las series previstas el formulario se queda y dice que la siguiente es extra
* En un grupo, cada ejercicio muestra el formulario de su siguiente serie dentro de su ronda, ver [programs.es.md](programs.es.md)
* Una línea de texto libre fuera de un grupo mantiene su formulario tras "Añadir serie: nombre". Dentro de un grupo no tiene formulario
* El formulario para un ejercicio fuera de la rutina está aparte, en una caja con borde discontinuo, tras el botón "Añadir ejercicio fuera de la rutina"
* Los botones de guardar son de contorno, salvo el de la siguiente serie en orden de lectura, en un grupo o no. Si no queda ninguna serie prevista, el relleno está en el formulario fuera de la rutina ([ADR 0014](adr/0014-design-direction-stone-and-royal-blue.md))
* Por debajo de 390 px el botón Guardar ocupa su propia fila bajo los dos campos

### Un entrenamiento libre

* El formulario de serie muestra todos los campos, sin desplegable

## Guardar una serie

* El formulario envía el ejercicio, la barra, la cantidad, el peso con su unidad, el esfuerzo y, con metros, el tiempo opcional. Los campos extra se ignoran
* `setInputSchema` valida: cantidad desde 1, hasta el tope de una serie realizada (200 repeticiones, 86400 segundos, 500000 metros, `LOGGED_CEILING`), un tiempo opcional solo con metros, peso mayor que 0 y hasta 2000, esfuerzo de 1 a 10 en medios puntos,
  ids como UUID
* El servidor lee el peso de la barra desde la base de datos. Una barra que la persona no puede ver no existe para ella
* `buildSetRecord` y `resolveBarLoad` construyen la fila: total en kilogramos con tres decimales, peso de la barra, valor escrito y unidad. Un total menor que la barra se rechaza
* La fila no lleva persona dueña. La seguridad por fila la deduce del entrenamiento
* El número de una serie es el mayor número de ese ejercicio en el entrenamiento más uno. Cuando dos series llegan a la vez, la que pierde vuelve a mirar e intenta una vez más
* El entrenamiento debe ser de la propia persona y seguir abierto
* La medida siempre se escribe. Una serie contada en segundos nunca se lee como repeticiones
* Una línea de peso corporal, o una línea cuya regla de carga es añadido al peso corporal, se puede guardar con el peso vacío o en cero. La serie no guarda carga ni barra. Cualquier otra
  serie necesita un peso mayor que cero, salvo una serie en metros de un ejercicio de acondicionamiento, de peso corporal o de bici, como una carrera, que también se puede guardar sin peso, sea libre o de una línea prevista que solo pide un esfuerzo
* Una serie guardada sin peso se lee "peso corporal", salvo en un ejercicio con carga externa, una bicicleta o una cuerda, donde se lee solo la cantidad, ver [programs.es.md](programs.es.md#líneas-sin-peso-indicado)
* Un peso tan pequeño que se redondea a cero kilogramos se rechaza
* Las restricciones de la base de datos se cumplen incluso con una llamada directa con un token: cantidad de 1 a 200 repeticiones (86400 segundos, 500000 metros, una rutina se detiene en 28800 y 30000, ver [ADR 0050](adr/0050-long-aerobic-sets.md)), tiempo solo en una serie en metros, carga de 0 a 2000 kg y nunca
  menor que la barra, barra de 0 a 100 kg, esfuerzo de 1 a 10, valor escrito mayor que cero
* El selector de ejercicio del formulario de serie libre es una lista agrupada por categoría. Lee hasta 1000 ejercicios ordenados por slug, y la página los ordena por nombre en código. No tiene búsqueda. La búsqueda está en la biblioteca,
  ver [exercise-library.es.md](exercise-library.es.md)
* El formulario muestra un mensaje por tipo de error, por ejemplo "Check the details of the set". Marca como inválidos los campos de peso, cantidad y esfuerzo, pero no señala el que falla
* El formulario parte de la línea: la cantidad de `reps_min` (o `reps_max`), y el peso del 1RM actual o de la carga fija, en la unidad de la persona.
  Sin peso prescrito parte del [último peso registrado](#último-peso-registrado). La persona confirma o cambia el valor

### Selector de barra

* Registro de la decisión: [ADR 0026](adr/0026-bar-selector-total-or-plates-only.md)
* El formulario de serie y el de máximo preguntan qué incluye el número: el total en la barra, o solo los discos
* El formulario envía `weightMode` (`total` o `plates`). Si falta, significa total
* En libras la barra olímpica es de 45 lb y la de mujer es de 35 lb, guardadas como los kilogramos exactos de esos valores
* Solo discos suma la barra en la unidad escrita. Una barra sola sin discos se rechaza con `plates_required`

### Último peso registrado

* Cada línea del programa con formulario de serie en un entrenamiento abierto lee el último peso que la persona registró del mismo ejercicio, medida, regla de carga y lado (por lado o ambos)
* Una línea sin peso prescrito parte de él. Incluye una línea por porcentaje sin 1RM, una por esfuerzo (RPE) y una sin peso indicado con carga externa, como la sentadilla goblet
* Una línea de peso corporal no parte de él: una línea guardada como peso corporal, o añadida al peso corporal, en un ejercicio que `usesExternalLoad` no lee con carga externa.
  El campo queda vacío con la barra habitual y el último peso es solo una referencia. Un ejercicio propio sin equipo, barra ni regla por defecto se lee así
* Una línea con peso prescrito sigue partiendo de lo prescrito. El último peso aparece sobre el campo de peso como referencia, con su día
* El último es el del día de entrenamiento más nuevo hasta el día del registro abierto, y dentro de un día la serie guardada más recientemente, también en el entrenamiento abierto. Las series sin carga, y las series sin regla de carga guardada, no cuentan
* El número es un total. En la misma unidad se muestra como se escribió, si no, se convierte y se redondea a pasos de discos, y nunca queda por debajo de su barra
* Una línea que parte de él empieza también con la barra de esa serie. Una barra que ya no está o que cambió da la barra habitual de la línea si cabe en el total, si no, ninguna
* Mientras la persona no toque el peso, la barra, el modo o la unidad, el campo y la barra siguen al último peso tras cada serie guardada o quitada, también hasta quedar vacíos
* El texto que dice que el formulario empieza con ese peso solo aparece durante ese tiempo. Un formulario tocado nunca se mueve al refrescar
* En el modo solo discos el campo resta la barra, mientras la persona no haya escrito en él
* Un cambio de la unidad del formulario cambia ese peso inicial, mientras la persona no haya escrito en el campo. El último peso se lee de la carga guardada en cada unidad, así que 45 lb vuelve como 45 lb. Un peso prescrito se convierte. Un número escrito nunca se cambia (ADR 0026)
* El formulario sin tocar sigue la unidad del perfil. Un formulario tocado conserva su unidad y su peso inicial cuando la unidad del perfil cambia en otra pestaña
* Sin historial no hay mensaje y el campo queda vacío. Una lectura que falla se dice en el formulario, y la serie se puede añadir igualmente
* La consulta filtra por el id propio (`workout_logs.user_id`), porque row level security también deja a un entrenador con consentimiento leer a su cliente
* Nada se guarda hasta que la persona envía la serie. Lo prescrito no cambia. No hay migración
* El formulario de una serie libre no tiene sugerencia
* Una serie libre se guarda con ambos lados, así que nunca alimenta el último peso de una línea por lado
* Código: `apps/web/src/lib/last-weight.ts` y `packages/shared/src/last-weight.ts`

## Comparar con la prescripción

* En un entrenamiento abierto, cada línea muestra las series hechas de las series prescritas, y para cada serie si la cantidad y la carga están por debajo, cumplidas o por encima del
  objetivo (`compareLine`). Las palabras llevan el significado, no solo un color
* Las repeticiones cumplen dentro del rango de la línea. No se comparan cuando la serie y la línea cuentan medidas distintas
* Una carga cumple dentro del menor entre medio paso de disco (1.25 kg, o 2.5 lb) y el 2.5 por ciento de la carga prescrita, con un mínimo de 50 g (`loadToleranceKg`)
* Las series sin línea, o un ejercicio agregado a mano, se listan debajo de las líneas como en un entrenamiento libre
* Si el programa se eliminó, o la sesión no es visible, el entrenamiento se muestra como libre y sus series conservan sus datos. Un plan que no tiene la forma esperada detiene la página con un error
* Los grupos de líneas se registran por rondas, ver la sección de grupos de ejercicios de [programs.es.md](programs.es.md)

## Terminar un entrenamiento

### Controles y confirmación

* Un entrenamiento se puede terminar desde arriba y desde abajo del entrenamiento abierto, y desde Hoy cuando es la sesión de la tarjeta. Otro entrenamiento abierto no se termina desde Hoy
* La parte de arriba del entrenamiento abierto dice además "En curso" con el número de series registradas. Hoy lo dice en la tarjeta
* Los tres controles son un solo componente, `FinishWorkout`. Su botón es de contorno y solo abre una confirmación, un `dialog` modal nativo
* La confirmación cuenta las series y los ejercicios distintos de este entrenamiento. En una sesión planificada dice además cuántas líneas de ejercicio no tienen una serie vinculada. Las notas
  de texto libre no cuentan
* Un Sí en el primer medio segundo tras abrir se ignora, para que un doble toque no termine un entrenamiento
* Un entrenamiento sin series se puede terminar. La confirmación dice que quedará como hecho, sin pesos, y que no se podrán añadir después
* "Sí, terminar" envía el formulario una vez. "Seguir registrando", Escape y un toque en el fondo la cierran y no cambian nada. El foco empieza en "Seguir registrando" y vuelve al botón que la
  abrió
* El formulario existe solo dentro del diálogo abierto, y el botón está desactivado hasta que la página se hidrata. Sin JavaScript no se puede terminar un entrenamiento
* Los conteos llegan con la página. Una serie agregada en otra pestaña después de cargarla no aparece en la confirmación, y se conserva
* Una lectura fallida de las series muestra el estado de error de la página o de la tarjeta, sin control para terminar
* Si no se puede terminar, se abre el entrenamiento con su mensaje de error, también cuando se pidió desde Hoy

### En la base de datos

* `finishWorkoutAction` llama a `public.finish_workout(p_log)`. El único argumento es el id. La base de datos lee las líneas, los porcentajes y el 1RM
* En una transacción, la función comprueba que el entrenamiento es de quien llama y está abierto, reemplaza cualquier fila de copia, inserta una fila por línea de la sesión y pone `ended_at`
  con la hora de la base de datos
* Un segundo terminar se rechaza con el código 55000 y se conservan el primer fin y la copia. La acción lo trata como hecho. El código 55006 significa "no se pudo terminar" y es un error. El
  entrenamiento de otra persona responde P0002, sin sesión responde 42501, y los visitantes anónimos no tienen permiso de ejecución
* La copia guarda series, cantidad, medida, lado, regla de carga, tipo de carga, porcentaje o kg fijos, esfuerzo, `rest_seconds`, los campos de texto de la línea, los campos de grupo, el 1RM
  del día y la carga prescrita en kg
* El disparador `app.fill_log_prescription` llena todas las columnas menos el id de la línea. El navegador no puede escribirlas
* La carga prescrita sale de `app.percent_load_kg`, redondeada a los discos de la unidad de la persona al momento de terminar (2.5 kg, o 5 lb). El 1RM es el más reciente en o antes de
  `performed_on`. Sin 1RM, un porcentaje fuera de 0 a 120, o un resultado mayor que 2000 kg dejan la carga en nulo, y terminar sigue funcionando
* `workout_exercise_id` y `exercise_id` de la copia no tienen llave foránea, así que la copia sobrevive a una edición o borrado del programa
* Cada serie guarda `load_rule` y `per_side` de su línea al registrarse (disparador `set_logs_snapshot`). Una serie libre recibe `total` y ambos lados. Solo las series de antes de que
  existiera la copia pueden tenerlos en nulo
* `set_logs.planned_line_id` es una copia del id de la línea sin llave foránea, así que un entrenamiento terminado sigue emparejando sus series con la copia después de borrar la línea
* Un entrenamiento terminado no se puede reabrir: el disparador `workout_logs_no_reopen` rechaza que `ended_at` vuelva a nulo (55000)
* El disparador `workout_logs_times_fixed` (migración 0046) rechaza cambiar `started_at` o `ended_at` de un entrenamiento terminado (55000, prefijo `times_of_finished_workout`). Notas y esfuerzo siguen editables
* El disparador `workout_logs_id_fixed` (migración 0047) rechaza cambiar el `id` de un entrenamiento terminado (55000, prefijo `id_of_finished_workout`)
* `ended_at` todavía se puede fijar con una actualización directa, que se salta la copia. Ese entrenamiento se lee como uno antiguo (comparación en vivo con una nota)

### Qué comparación muestra un entrenamiento terminado

* La elección la hace `comparisonSource` en `packages/shared/src/snapshot.ts`
* Terminado con copia: solo se lee la copia. Un programa eliminado sigue mostrando lo que se prescribió
* Hay una excepción de una palabra: que una línea `bodyweight` de la copia se lea "peso corporal" depende del ejercicio según la biblioteca de hoy
* Terminado con una copia que ya no coincide con la sesión (se quitó una línea, o una serie responde a una línea que la copia no tiene): se muestra la copia con una nota parcial visible
* Terminado sin copia: el programa actual con una nota de que puede no coincidir con lo prescrito ese día
* Un entrenamiento libre, o una sesión sin líneas: sin comparación y sin nota
* La vista terminada muestra `Rest 90 s` solo desde la copia, nunca desde la rutina de hoy

## Los entrenamientos terminados son de solo lectura

* El disparador `set_logs_no_delete_finished` rechaza borrar una serie de un entrenamiento terminado (55000, prefijo de mensaje `set_of_finished_workout`)
* El disparador `set_logs_no_move_finished` rechaza mover una serie hacia o desde un entrenamiento terminado, con el mismo prefijo
* El disparador `set_logs_no_insert_finished` rechaza agregar una serie a un entrenamiento terminado, con el mismo prefijo. `addSetAction` lo traduce al mensaje `workout_finished`
* La política `workout_logs_delete` deja a la persona dueña borrar solo un entrenamiento abierto (`ended_at IS NULL`). Uno terminado cambia 0 filas
* `deleteSetAction` traduce el prefijo a `?error=set_finished`. Nada del mensaje de la base de datos llega a la página
* La interfaz no tiene botón de borrar en un entrenamiento terminado
* Borrar la cuenta y descartar un entrenamiento abierto siguen quitando sus series en cascada
* Editar la cantidad o la carga de una serie de un entrenamiento terminado es posible por la API y no está bloqueado
* Registro de la decisión: [ADR 0024](adr/0024-finished-workouts-read-only-in-the-database.md)

## Descartar un entrenamiento abierto

* `discardWorkoutAction` borra un entrenamiento abierto de la persona con la sesión iniciada. Sus series se van por `ON DELETE CASCADE`
* Un entrenamiento con series se borra solo cuando el formulario trae exactamente un `confirm=yes`
* Un entrenamiento terminado, inexistente o ajeno no se toca, y la persona va a Hoy sin pista de cuál fue el caso
* Las series se cuentan y luego el entrenamiento se borra en dos solicitudes. Una serie agregada entre las dos es una pequeña ventana conocida

## Acciones del servidor

* `apps/web/src/app/actions/workouts.ts`: `startWorkoutAction`, `startPlannedWorkoutAction`, `addSetAction`, `deleteSetAction`, `finishWorkoutAction`, `discardWorkoutAction`
* Todo el acceso usa supabase-js con la sesión de la persona ([ADR 0007](adr/0007-data-access-through-supabase-js.md)). No hay clave secreta en la app web
* Las escrituras confirman a la persona con `getUser()`. Las filas que vuelven se validan con zod
* Los errores distinguen datos incorrectos, una escritura rechazada y un servicio no disponible

## Objetos de la base de datos

* Tablas: `workout_logs`, `set_logs`, `workout_log_prescriptions`, `bars`
* Funciones: `public.finish_workout`, `app.fill_log_prescription`, `app.percent_load_kg`, `app.set_log_snapshot`, `app.line_fits_log`, `app.log_links_ok`, `app.refuse_finished_set_delete`,
  `app.refuse_finished_set_insert`, `app.check_workout_log_day`, `app.check_finished_workout_times`
* Una serie vinculada a una línea debe pertenecer a un registro de la misma sesión, repetir el ejercicio de la línea y usar su medida (políticas restrictivas en `set_logs`). Una línea de
  otra sesión o de otra persona se rechaza
* Un entrenador con consentimiento puede leer el programa de un cliente, pero no puede iniciar un registro sobre él ni registrar por el cliente
* Un entrenador con el alcance de entrenamiento puede leer un registro terminado, pero no su copia. Todavía no hay pantalla de entrenador

## Pruebas

* `packages/shared/src/workout.test.ts`, `planned.test.ts`, `snapshot.test.ts`, `bar-load.test.ts`: validación, comparación, forma de la copia, cuentas de la barra
* `packages/shared/src/log-day.test.ts`, `packages/db/src/workout-log-day.test.ts`: el día de un registro, en la app y en la base de datos
* `packages/db/src/workout-contract.test.ts`, `planned-log.test.ts`, `stable-comparison.test.ts`, `finished-sets-and-rest.test.ts`: políticas, disparadores y funciones en PostgreSQL
* `apps/web/src/app/actions/workouts.test.ts`: las acciones
* `apps/web/src/app/[locale]/app/log/log-pages.test.ts`, `finished-page.test.ts`, `log-groups.test.ts`: las pantallas
* `apps/web/src/components/set-form.test.ts` (jsdom): el formulario de una línea planificada y su desplegable
* `apps/web/src/components/bar-selector.test.ts` (jsdom): dibuja el formulario de serie y los formularios de máximo
* `apps/web/src/components/workout/discard-workout.test.ts`, `apps/web/src/lib/prescription.test.ts`, `finished-rest.test.ts`
* `apps/web/src/components/workout/finish-workout.test.ts` (jsdom) y `apps/web/src/lib/finish-summary.test.ts`: la confirmación para terminar y sus conteos
* `packages/shared/src/last-weight.test.ts`, `apps/web/src/lib/last-weight.test.ts`, `packages/db/src/last-weight.test.ts`: el último peso registrado
* De extremo a extremo: `apps/web/e2e/20-routine-and-workout.spec.ts` y `30-history-progress-library.spec.ts`, ver [e2e.md](e2e.md)

## Pendiente

* Un entrenamiento terminado no se puede reabrir, y una serie no se puede editar, solo quitar y volver a agregar en un entrenamiento abierto
* Un entrenamiento terminado suelto no se puede borrar desde la app. Borrar la cuenta los elimina
* Mientras un entrenamiento está abierto, la prescripción mostrada es la que está ahora en el programa. Si el programa cambia mientras tanto, la comparación se mueve
* Terminar un entrenamiento con una actualización directa de `ended_at` todavía es posible y se salta la copia
* La comparación es serie por serie en orden. Todavía no hay vista semanal ni tendencia
* Una línea sin series que nunca se guardó en la copia parece una línea agregada después
* El selector de ejercicio del formulario de serie no tiene búsqueda
* El formulario no señala el campo que falla
* Un entrenador no puede ver la copia del entrenamiento de un cliente
