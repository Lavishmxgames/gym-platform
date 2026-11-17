English: [check-in.md](check-in.md)

# Check-in diario

El check-in diario es lo que la persona cuenta de su día. Es un dato subjetivo, de la persona. No es dato prescrito ni un registro de entrenamiento.

## Qué puede hacer una persona

* Anotar, para un día: horas y calidad de sueño, cuánto costó la sesión, cómo se sintió el estómago, molestias por zona con una intensidad, y una nota corta
* Completar hoy, o un día que olvidó, hasta 14 días atrás. Nunca un día futuro
* Editar un día que ya tiene registro. Guardar dos veces un día actualiza la misma fila
* Quitar un día. Sus molestias se van con él
* Anotar un peso semanal en la misma pantalla, ver [Peso semanal](#peso-semanal)
* Ocultar el peso en los ajustes

## Reglas

* Todos los campos son opcionales, pero un check-in vacío no se guarda. La tolerancia digestiva cuenta como una respuesta
* Horas de sueño: de 0 a 24 en pasos de 0.1. Calidad de sueño: de 1 a 5. Esfuerzo de la sesión: de 1 a 10. Tolerancia digestiva: de 1 a 5. Intensidad de la molestia: de 1 a 10. Notas: hasta
  500 caracteres, sin caracteres de control
* Zonas: cuello, hombro, codo, muñeca, espalda alta, espalda baja, cadera, rodilla, tobillo, pie, otra. Una zona aparece una vez por día
* Palabras de la tolerancia digestiva: muy incómodo, incómodo, regular, cómodo, muy cómodo. Dice cómo se sintió el estómago y nada más
* `session_effort` es cuánto costó la sesión del día. Es independiente del esfuerzo de cada serie en el registro de entrenamientos
* Acceso: solo la persona dueña lee y escribe, y lo exige la seguridad por fila
  * Un entrenador con cualquier alcance no lee nada, y un administrador tampoco
  * Ver [ADR 0010](adr/0010-daily-check-in-access.md)
* Borrar la cuenta elimina todos los check-ins

### Días y zonas horarias

* Hoy es la fecha en `profiles.timezone`. El formulario dice qué zona usa, y lo avisa cuando el perfil no tiene una que sirva y se usa UTC
* La ventana es hoy y los 14 días anteriores (`CHECK_IN_MAX_DAYS_BACK`). La base de datos la exige
* El día elegido viene de `?day=YYYY-MM-DD` en un formulario GET simple que no lleva datos de salud. Un día fuera de la ventana, un día futuro o un valor que no es una fecha vuelve a hoy y lo avisa
* El formulario envía el día en un campo oculto `checkedOn`. La acción no confía en él. Calcula hoy en la zona del perfil y rechaza un día posterior (`day_future`) o más antiguo (`day_too_old`)
* La política de inserción de `daily_check_ins` es `user_id = auth.uid() AND app.in_check_in_window(user_id, checked_on)`
* `save_check_in` revisa la misma ventana y responde 23514 con un mensaje que empieza con `day_out_of_window`
* Los días más antiguos que la ventana que ya existen siguen siendo legibles y se pueden quitar, pero no se pueden editar
* `profiles.timezone` debe ser un nombre de la base de datos IANA. El disparador `profiles_normalize_time_zone` lo guarda con la mayúscula canónica y rechaza todo lo demás (desfases,
  abreviaturas que no están en la lista, copias `posix/`, espacios, vacío) con el prefijo `invalid_time_zone`
* Registros de decisión: [ADR 0013](adr/0013-checkin-digestive-tolerance-weight-and-day-window.md) y [ADR 0025](adr/0025-profile-time-zones-and-check-in-window-in-the-database.md)

### Aviso de seguridad

* La pantalla siempre muestra un aviso fijo: si te sientes mal, para y busca ayuda médica o los servicios de emergencia locales. No tiene lista de síntomas ni triaje
* Desde la intensidad 7 en una zona (`STRONG_DISCOMFORT_INTENSITY`) un aviso extra sugiere parar y hablar con un profesional de la salud. Aparece dentro de esa zona, en una región `role="status"`
* Ese umbral es el único lugar donde se interpretan los números. No hay puntaje, tendencia ni consejo

## Pantalla

* Ruta: `/app/check-in`
* El encabezado muestra el estado del día elegido: hecho, pendiente o sin registro
* Un selector de día (un `details` compacto, GET simple) y una tira de los últimos 7 días. Cada día de la tira enlaza a `?day=` y se nombra con el día y su estado
* El formulario del check-in: sueño, cómo te sientes, molestias, notas y una barra de guardado
* Las escalas (calidad de sueño, esfuerzo, estómago, intensidad de la molestia) son grupos de opciones construidos con `ScaleField` en `apps/web/src/components/ui/scale-field.tsx`. Cada una
  tiene una opción explícita de "sin respuesta" que envía un valor vacío. La opción elegida se marca con borde, relleno, texto en negrita y una marca, no solo con color
* El aspecto de la opción elegida usa `:has()`. Donde falta, las opciones siguen funcionando como radios
* La barra de guardado se pega sobre la navegación inferior en pantallas pequeñas y es estática en escritorio y en pantallas bajas. Contiene la región de estado
* Un campo enfocado con el teclado se desplaza para quedar libre de la barra pegajosa (`keepClearOfBar`)
* La lista reciente muestra hasta 15 registros (hoy y los 14 días anteriores), cada uno con un botón Quitar. Quitar pide un segundo toque
* Cada problema se muestra junto a su campo y se enlaza con `aria-describedby`. Tras un guardado fallido el foco va al primer campo con problema. Los campos conservan lo escrito, porque el
  formulario se envía desde un manejador
* El formulario del check-in y el del peso se envían desde un manejador, y su botón está desactivado hasta que React se hidrata. Así un envío nativo no se vuelve un GET con respuestas de
  salud en la dirección. Sin JavaScript la persona puede leer la página y elegir un día, pero no puede guardar
* Nada de las respuestas va a los registros, y los mensajes de error nunca contienen las respuestas
* Los valores de sueño y esfuerzo también aparecen en la pantalla de progreso en `/app/progress`

## Peso semanal

* Un formulario pequeño aparte debajo del check-in. La unidad del perfil viene preseleccionada, kg o lb, y se puede cambiar por registro
* `saveWeeklyWeightAction` valida con `weeklyWeightInputSchema`, convierte a kg y guarda una fila en `body_metrics` con `source = manual` y hoy en la zona horaria del perfil
* Un segundo peso el mismo día reemplaza al primero. Es una revisión y luego una escritura, así que dos toques en el mismo instante podrían dejar dos filas
* El rango es de 20 a 500 kg, revisado por la acción y por la base de datos
* La pantalla muestra el último peso en la unidad del perfil
* El recordatorio semanal aparece solo cuando no hay peso o el último tiene 7 días o más (`WEIGHT_REMINDER_DAYS`, días contados en la zona horaria del perfil). No tiene contador y no bloquea nada
* `profiles.hide_weight` ([ADR 0017](adr/0017-hide-weight-preference-and-finished-workout-text.md)): el formulario del peso queda plegado detrás de un enlace opcional, sin recordatorio ni
  último peso, y la página no lee los pesos. El panel de inicio y el progreso tampoco muestran peso. Los pesos guardados se conservan, se exportan y se borran como siempre
* Una lectura fallida del peso es un error de su propio bloque. El resto de la página funciona. Una lectura fallida del check-in o del perfil detiene la página con la página de error
* Los entrenadores leen `body_metrics` solo con el alcance `body_metrics`

## Acciones del servidor

* `apps/web/src/app/actions/check-in.ts`: `saveCheckInAction`, `saveWeeklyWeightAction`, `deleteCheckInAction`
* `saveCheckInAction` lee el perfil para la zona, revisa el día, valida con `checkInInputSchema` y hace una sola llamada a `public.save_check_in`. No hay otra escritura
* `buildCheckInRecord` construye las columnas sin persona dueña y sin día
* Los errores distinguen datos incorrectos (con el campo, incluido el día), una escritura rechazada y un servicio no disponible

## Objetos de la base de datos

* Tablas: `daily_check_ins`, `check_in_discomforts`, `body_metrics`. Ver [Performed](data-model.md#performed) en el modelo de datos
* `daily_check_ins` tiene una llave única sobre `user_id` y `checked_on`, y un CHECK de `checked_on` desde 2020-01-01
* Seguridad por fila en las dos tablas del check-in solo para `authenticated`. Seleccionar, insertar, actualizar y borrar son una política cada una, para `user_id = auth.uid()`. Las
  molestias revisan a la persona dueña a través de su check-in. `anon` no tiene privilegios
* Solo se pueden actualizar `sleep_hours`, `sleep_quality`, `session_effort`, `digestive_tolerance` y `notes`, y solo `intensity` en una molestia. La persona dueña, el día y la zona nunca cambian
* `public.save_check_in(p_day, p_sleep_hours, p_sleep_quality, p_session_effort, p_notes, p_discomforts, p_digestive_tolerance)`: una transacción. Hace upsert del día sobre (`user_id`,
  `checked_on`), hace upsert de las zonas y borra las zonas que ya no están en la lista
* Es `SECURITY INVOKER` con ruta de búsqueda vacía, ejecutable solo por `authenticated`, sin argumento de persona dueña. Rechaza a quien llama sin sesión (42501), un día fuera de la ventana,
  más de 11 zonas, una zona repetida y una entrada que no es un objeto con zona e intensidad (23514)
* `app.canonical_time_zone(text)`, `app.profile_today(uuid)` y `app.in_check_in_window(uuid, date)` son `STABLE`, `SECURITY INVOKER`, con ruta de búsqueda vacía, ejecutables solo por `authenticated`
* Se espera que dos guardados al mismo tiempo terminen con el último ganando. Esto se deduce de los bloqueos de fila de `INSERT ... ON CONFLICT DO UPDATE` y no lo prueba un test de concurrencia

## Pruebas

* `packages/db/src/check-in.test.ts`, `check-in-save.test.ts`, `check-in-window.test.ts`, `check-in-contract.test.ts`, `checkin-cleanup.test.ts`, `checkin-time-zones.test.ts`, `body-weight.test.ts`
* `packages/db/src/account-export.test.ts` y `account-erasure.test.ts`: la tolerancia digestiva y el peso están en la exportación y desaparecen tras el borrado
* `packages/shared/src/check-in.test.ts` y `body-weight.test.ts`
* `apps/web/src/app/actions/check-in.test.ts`
* `apps/web/src/app/[locale]/app/check-in/check-in-page.test.ts`
* Componentes: `check-in-form.test.ts`, `weekly-weight-form.test.ts`, `check-in-layout.test.ts`, `check-in-focus.test.ts` (jsdom), `ui/scale-field.test.ts`
* De extremo a extremo: `apps/web/e2e/10-today-check-in.spec.ts`, ver [e2e.md](e2e.md)

## Pendiente

* No existe un alcance de entrenador para los check-ins. Los check-ins son solo de la persona dueña
* No hay una vista de tendencia de los datos del check-in
* Un nombre de zona que el navegador conoce y el PostgreSQL del servidor no, lo rechaza la base de datos al guardar, con el error genérico de guardado
* Guardar sin JavaScript no está soportado
* Un solo peso manual por día no está exigido por un índice único, ver el ADR 0025
