English: [one-rep-max.md](one-rep-max.md)

# Máximo de una repetición y cargas por porcentaje

El plan prescribe muchas cargas como porcentaje del máximo de una repetición (1RM). La app necesita primero el máximo para convertir un porcentaje en un peso.

## Qué puede hacer una persona

* Registrar un máximo de un ejercicio, probado o escrito a mano, con una barra, una unidad y una fecha
* Estimar un máximo a partir de una serie y guardarlo como estimación
* Corregir un máximo equivocado con una fila nueva que lo reemplaza
* Quitar un máximo
* Ver el máximo actual de cada ejercicio con una tabla de porcentajes, en la unidad del perfil
* Ver el historial de máximos, cada uno en la unidad en que se escribió

## Qué se guarda

* Tabla `one_rep_maxes`, una fila por medición. La app no sobrescribe una fila, así que el historial se conserva
* `value_kg`: el total en la barra, con la barra incluida, siempre en kilogramos. Mayor que 0 y hasta 2000
* `entered_value` y `entered_unit`: lo que la persona escribió, así 315 lb se ve como 315 lb y no como 142.9 kg. Los dos están presentes o los dos vacíos. Los dos están vacíos en una estimación
* `source`: `test`, `manual` o `estimated`. Una estimación nunca se muestra como una prueba
* `measured_on`: un día de calendario. La app rechaza una fecha posterior a hoy en la zona horaria del perfil (`future_date`). La base de datos no tiene una restricción para esto
* `created_at`: desempata los máximos del mismo día
* `corrects_id`: vacío, o el id de la fila que esta reemplaza
* Tablas: ver [Prescribed](data-model.md#prescribed) en el modelo de datos

## Cuál es el máximo actual

Una sola regla, usada por las pantallas (`compareMaxesNewestFirst` en `packages/shared/src/strength.ts`) y por la base de datos (`app.fill_log_prescription`, para el 1RM del día de un entrenamiento):

* 1. El `measured_on` más reciente
* 2. El mismo día, el `created_at` más reciente, leído hasta el microsegundo
* 3. Si ambos coinciden, el `id` mayor, para que cada lectura dé el mismo orden
* Las filas que una corrección reemplaza se omiten al elegir el máximo actual, y se quedan en el historial
* Las páginas piden a la base de datos el mismo orden y vuelven a ordenar con la función compartida

## Correcciones

* Un máximo guardado no se edita. Uno equivocado se corrige con una fila nueva donde `corrects_id` apunta a la fila equivocada
* La fila equivocada queda en el historial, marcada como reemplazada. El máximo actual es la fila más nueva que nadie corrige
* Una corrección con fecha anterior a otras filas del mismo ejercicio no se vuelve el máximo actual, porque el día va primero. El formulario de corrección lo dice
* La corrección conserva el ejercicio de la fila que reemplaza. El formulario pide el peso, la unidad, la barra, la fecha y el tipo
* Una llave foránea compuesta sobre (`corrects_id`, `user_id`, `exercise_id`) hace que una corrección sea de la misma persona y el mismo ejercicio. El id de otra persona falla igual que un
  id que no existe
* Una restricción única sobre las mismas columnas hace que una fila se corrija una sola vez. Para corregir de nuevo, se corrige la fila más nueva de la cadena
* `corrects_id <> id`, y el disparador `one_rep_maxes_corrects_frozen` impide cambiar `corrects_id` a otro valor, así no se puede armar un ciclo
* Quitar una corrección vuelve a hacer actual la fila reemplazada. Quitar la fila reemplazada conserva la corrección
* Una persona dueña puede vaciar `corrects_id` con una actualización por la API. Las dos filas vuelven a ser candidatas y la regla de desempate elige la más nueva. Solo afecta sus propios datos
* Borrar la cuenta elimina toda la cadena

## Pantalla

* Ruta: `/app/maxes`
* Máximo actual por ejercicio con su tabla de porcentajes, en la unidad de la persona. Los porcentajes son 50, 60, 65, 70, 72.5, 75, 77.5, 80, 82.5, 85, 87.5, 90, 95 (`DEFAULT_PERCENTS`)
* Un formulario para registrar un máximo probado o escrito, con la barra y una fecha
* Un estimador a partir de una serie, guardado como estimación
* El historial con quitar y corregir. Cada fila muestra el valor en la unidad en que se escribió, con el equivalente en la unidad del perfil entre paréntesis cuando difieren. Las filas
  actuales, de corrección y reemplazadas llevan etiqueta
* El botón de guardar estimación está desactivado hasta que el peso y las repeticiones sean válidos. Una pista visible dice qué falta y se enlaza con `aria-describedby`
* Después de una corrección el formulario de la fila desaparece, y el resultado se anuncia en una región en vivo que recibe el foco
* Los formularios se envían desde un manejador (`method="post"`, desactivados hasta la hidratación), no por la propiedad de acción. React reinicia un formulario después de una acción, y eso
  devolvería los selectores a la primera opción
* El selector de barra pregunta si el número es el total en la barra o solo los discos, ver [workout-log.es.md](workout-log.es.md)
* El peso de la barra se lee de la base de datos en el servidor

### Ventana de lectura

* Las páginas leen las últimas 500 filas (`MAX_WINDOW`) y, en una segunda consulta, todas las correcciones de la persona. Una fila reemplazada nunca es actual por culpa de la ventana
* Si se leen las 500 filas, un aviso dice que pueden faltar las más antiguas
* Un ejercicio cuyas filas en la ventana están todas reemplazadas no muestra la etiqueta Actual ni el botón Corregir, porque su máximo actual real podría ser más antiguo y quedar fuera

## Cálculos

Todos están en `packages/shared/src/strength.ts`.

* Estimación: Epley, `weight * (1 + reps / 30)`, para 1 a 12 repeticiones. Una repetición es el peso mismo. Más de 12 repeticiones no se estima (`MAX_ESTIMATE_REPS`)
* Una estimación se guarda con fecha de hoy, como `estimated`, y nunca escribe un valor escrito a mano
* Carga a un porcentaje: el porcentaje del máximo, redondeado a los discos (`loadAtPercent`). El paso es 2.5 kg o 5 lb, y un empate sube. El porcentaje debe ser mayor que 0 y hasta 120
* Al registrar una sesión planificada, el formulario de serie parte de la carga por porcentaje de la línea, tomada del máximo actual en la unidad de la persona. Es solo un valor inicial, y
  la serie guarda lo que la persona envió
* Al terminar un entrenamiento, la base de datos calcula la carga prescrita de cada línea por porcentaje con el máximo del día realizado, y la guarda. Un máximo registrado después no cambia
  un entrenamiento terminado, ver [workout-log.es.md](workout-log.es.md)

## Conversión de unidad en los formularios

* Cambiar la unidad no cambia el número escrito. Cuando la unidad difiere de aquella en que se escribió el número, aparece un botón Convertir junto a la unidad
* Si la persona no lo pulsa, el número se queda y se guarda en la unidad mostrada
* `convertTypedWeight` pasa por kilogramos y conserva un decimal. No se redondea a discos, porque un máximo escrito no es una carga en la barra. 80 lb pasa a 36.3 kg, 80 kg pasa a 176.4 lb
* Después de pulsar Convertir el foco va al número. El resultado se anuncia en una región en vivo, y un valor que no se puede convertir lo dice
* El mismo campo `WeightField` lo usan el formulario de máximo, el estimador, el formulario de corrección y el formulario del peso semanal

## Acciones del servidor

* `apps/web/src/app/actions/maxes.ts`: `addMaxAction`, `saveEstimateAction`, `correctMaxAction`, `deleteMaxAction`
* La persona dueña es quien tiene la sesión iniciada. La seguridad por fila lo revisa de nuevo
* Seguridad por fila: una persona escribe y quita solo sus propias filas. Un entrenador con el alcance de entrenamiento puede leer las filas de un cliente, por eso cada consulta de la app
  filtra por el `user_id` propio
* Los límites CHECK siguen el [ADR 0009](adr/0009-training-scope-and-database-limits.md)

## Pruebas

* `packages/shared/src/strength.test.ts`
* `packages/db/src/one-rep-max-corrections.test.ts`
* `apps/web/src/app/[locale]/app/maxes/maxes-page.test.ts`
* `apps/web/src/app/actions/maxes.test.ts`
* `apps/web/src/components/max-forms.test.ts`, `max-announcer.test.ts`, `bar-selector.test.ts` (jsdom)

## Pendiente

* Para mover un máximo a otro ejercicio, se quita y se vuelve a registrar
* Una fila se corrige una sola vez en la base de datos. Después solo se puede corregir de nuevo la fila más nueva de la cadena
* La estimación siempre se guarda como estimación. Corregir una estimación da un máximo escrito, no una estimación
* Dos guardados en el mismo instante se ordenan por id, que es estable pero arbitrario
* Una ventana de 500 filas puede ocultar máximos antiguos de personas muy activas, y un aviso lo dice
