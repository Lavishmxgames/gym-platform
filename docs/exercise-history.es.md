English: [exercise-history.md](exercise-history.md)

# Historial de ejercicios y gráficos de progreso

El historial muestra lo que una persona realizó, ejercicio por ejercicio. Lee solo datos realizados. La prescripción de un programa nunca se lee aquí.

## Qué puede hacer una persona

* Ver, por cada ejercicio: fecha, carga, cantidad, 1RM estimado, volumen, mejores series y gráficos de progreso
* Ver los ejercicios que entrenó hace poco, con el número de series y el último día
* Leer todo en la unidad del perfil (kg o lb), respetando la medida (repeticiones, segundos, metros), el lado y la regla de carga
* Abrir el historial desde el detalle de la biblioteca o desde la pantalla de progreso

## Pantallas y rutas

* `/app/progress`: el resumen de progreso. Tiene tarjetas de resumen, el peso con una elección de período, entrenamientos por semana, los últimos máximos, la carga de los ejercicios
  entrenados hace poco, y sueño y esfuerzo del check-in
* La sección de cargas de `/app/progress` muestra gráficos pequeños de los 6 ejercicios entrenados más recientemente, y una lista plegada de todos los ejercicios entrenados, del más nuevo al
  más antiguo, con las series y el último día. Cada uno enlaza a su historial
* `/app/progress/[exerciseId]`: el historial de un ejercicio. La dirección es solo una llave de búsqueda. Las series se piden con el `user_id` propio. Un id que no es UUID, o un ejercicio
  que no es visible, responde 404
* Una persona que oculta su peso no ve peso en el resumen, ver [check-in.es.md](check-in.es.md)
* Un perfil que no se puede leer detiene la página del historial con un error. No hay respaldo en kilogramos
* Cada bloque del resumen falla por separado con un estado de error y un enlace para reintentar

## Qué muestra la página de un ejercicio

* Una sección por variante: una forma de leer las series, definida por la medida (repeticiones, tiempo, distancia), por lado y regla de carga. Las variantes nunca se mezclan, porque 20 kg
  por mancuerna y 40 kg con las dos mancuernas sumadas no son el mismo número. La variante con más series va primero
* Récords: serie más pesada (la más larga en tiempo y distancia), mejor 1RM estimado, mayor volumen en un día. En un empate conserva el récord el día más antiguo
* Gráficos, del más antiguo al más nuevo: 1RM estimado, serie más pesada por día y volumen por día. Tiempo, distancia y repeticiones sin carga grafican el mejor valor por día
* Una tabla por día, del más nuevo al más antiguo: fecha, series, mejor serie, 1RM estimado, volumen. Es la alternativa en texto de los gráficos
* Un `details` cerrado con todas las series, de la más nueva a la más antigua, hasta 200 filas (`MAX_SET_ROWS`): fecha, número de serie, lo realizado, RPE y la estimación de la serie
* Los pesos están en la unidad del perfil. Una serie escrita en esa unidad muestra el valor escrito (135 lb se queda en 135 lb). En la otra unidad se convierte. Los valores derivados
  (estimación, volumen) se redondean a un decimal
* Una serie con repeticiones y sin carga se lee `bodyweight × 12`, o `12 reps` en un ejercicio con carga externa, una bicicleta o una cuerda, también cuando la serie no tiene regla de carga guardada, ver [programs.es.md](programs.es.md#líneas-sin-peso-indicado)
* Las distancias están en metros tal como se guardan. No se aplica `distance_unit` del perfil
* Una distancia que guardó su tiempo se lee `5000 m · 29:05 · 5:49 /km`: distancia, tiempo y ritmo por kilómetro. El ritmo se calcula al mostrarlo y no se guarda. Del tiempo y del
  ritmo no sale ningún récord, gráfico ni comparación ([ADR 0050](adr/0050-long-aerobic-sets.es.md))

## Reglas de los números

Todas están en `packages/shared/src/history.ts`.

* 1RM estimado: Epley con `estimateOneRepMaxKg`, solo para repeticiones, de 1 a 12, y solo cuando la regla de carga es total, por mancuerna o combinada (las dos mancuernas sumadas). No se
  calcula para tiempo, distancia, añadido al peso corporal ni trineo. Con carga por mancuerna la estimación es por mancuerna
* Volumen: carga por repeticiones, solo para repeticiones con carga. 45 segundos con 20 kg no es 900. Una serie de peso corporal no tiene volumen. Una serie con regla de carga desconocida no
  tiene volumen
* Mejor serie: la más pesada, luego la de más repeticiones. En tiempo y distancia, la más larga, luego la más pesada
* Por lado: las repeticiones se cuentan por cada lado. El volumen también es por lado, y el encabezado lo dice
* `set_logs.load_rule` y `set_logs.per_side` se guardan en la serie al registrarla. Un disparador las copia de la línea a la que responde la serie, y una serie libre recibe total y ambos
  lados. El historial nunca lee el programa, y una línea editada o quitada no puede cambiar cómo se lee una serie antigua
* Las series sin valor ni carga se dejan fuera
* Solo las series antiguas, registradas antes de que existieran esas columnas y sin línea de la cual llenarlas, tienen la regla en nulo. Son una variante aparte, rotulada regla de carga
  desconocida, con una nota visible. Reciben la serie más pesada, los gráficos de la serie más pesada por día y las tablas, pero no 1RM estimado ni volumen

## Gráficos

* La geometría es una función pura en `packages/shared/src/chart.ts`. La posición horizontal sigue el calendario, así que un hueco de un mes se ve como un hueco. Un solo punto se dibuja sin línea
* Las líneas guía están en valores redondos. El eje vertical no empieza en cero, se ajusta a los datos, así que un cambio pequeño puede verse grande. El resumen siempre da los números
* Cada gráfico es una imagen SVG (`role="img"`) con un título, descrita por un resumen visible con inicio, final, mínimo, máximo y cambio. Los números están escritos en los ejes y en el
  último punto, y cada valor también está en la tabla. El significado no depende del color
* El SVG se ajusta al ancho con un `viewBox`. Las tablas se desplazan de lado dentro de una región alcanzable con el teclado
* No hay animación, ni zoom, ni tooltip. El gráfico se dibuja en el servidor sin JavaScript en el cliente
* Los colores viven solo en `apps/web/src/lib/chart-theme.ts`. Una prueba comprueba que el componente no escribe ningún color propio

## Acceso a los datos

* Selecciones simples con supabase-js y la sesión de la persona ([ADR 0007](adr/0007-data-access-through-supabase-js.md)). No hay vista ni función
* La consulta es `set_logs` con un join interno a `workout_logs`, filtrada por ejercicio, por `workout_logs.user_id` igual al id propio, y por `completed`. Solo cuentan las series con
  `completed` verdadero
* La seguridad por fila también deja a un entrenador con el alcance `training` leer a un cliente. El filtro por el id propio mantiene esta página personal
* Las series se ordenan por el día de su entrenamiento (`performed_on`) y luego por el momento en que se guardaron, así una sesión pasada cuenta en su día. El id desempata
* La API corta cada respuesta en su `max_rows`, 1000 por defecto, sin error. El historial se lee por páginas (`readPages` en `lib/paged-read.ts`), así un tope menor solo implica más peticiones
* La primera página pide el conteo exacto. Si una página falla, falla toda la lectura
* Se leen hasta las últimas 5000 series en ese orden (`HISTORY_LIMIT`). Si faltan series, la página dice cuántas se muestran y que las más antiguas no están incluidas
* Los índices `set_logs_exercise_id_idx`, `set_logs_workout_log_id_idx` y `workout_logs_user_date` sirven la consulta. Una prueba comprueba que existen
* Una consulta fallida, o una fila que no tiene la forma esperada, muestra la página de error. Nunca muestra un historial vacío ni un gráfico con datos parciales
* Tablas: ver [Performed](data-model.md#performed) en el modelo de datos

## Pruebas

* `packages/shared/src/history.test.ts` y `chart.test.ts`
* `packages/db/src/exercise-history.test.ts`: los joins como la persona dueña, otra persona, un entrenador con y sin el alcance, visitantes anónimos, y los índices
* `apps/web/src/app/[locale]/app/progress/progress-pages.test.ts`
* `apps/web/src/components/history-variant.test.ts` y `progress-chart.test.ts`
* `apps/web/src/lib/history-data.test.ts` y `paged-read.test.ts`
* De extremo a extremo: `apps/web/e2e/30-history-progress-library.spec.ts`, ver [e2e.md](e2e.md)

## Pendiente

* La estimación y el volumen tratan cada variante por separado. No hay una vista combinada de, por ejemplo, press con barra y con mancuernas
* No hay filtro por rango de fechas, ni comparación con el 1RM registrado en `/app/maxes`
* La estimación no se muestra por encima de 12 repeticiones. Una serie de 15 repeticiones aparece en las mejores series y en el volumen, pero no en la línea del 1RM
* Los gráficos no tienen zoom ni tooltip. La tabla tiene los valores
* Las distancias no se convierten con la unidad de distancia del perfil
* No existe una pantalla de entrenador para el historial de un cliente
