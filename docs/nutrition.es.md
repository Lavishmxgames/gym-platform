English: [nutrition.md](nutrition.md)

# Nutrición

* La nutrición es un diario de comida con objetivos y menús. Es opcional y está apagada por defecto
* Toda la función está detrás del interruptor de lanzamiento `NUTRITION_ENABLED`, ver [release-switch.es.md](release-switch.es.md)
* El interruptor está encendido en Production desde el 2026-11-30 y apagado en Preview, ver [release-switch.es.md](release-switch.es.md)
* La persona revisora de salud aprobó las opciones propuestas de las 8 preguntas abiertas, según informó la persona dueña del proyecto el 2026-11-27. Están DECIDIDAS, ver [nutrition-design-note.es.md](nutrition-design-note.es.md)
* Ese aviso no es una firma en papel. El 2026-11-30 la persona dueña informó que la persona revisora aprobó todos los textos, y la nutrición se encendió en Production. La persona dueña informó que tiene la aprobación por escrito, guardada en privado y no en el repositorio, y falta anotar su fecha. La revisión manual de accesibilidad no se ha hecho, issue 221
* Decisiones: ADR 0029 (seguridad y lenguaje) y ADR 0030 (forma de los datos). Migraciones 0038 a 0042. Issue general 61
* Los textos para la persona revisora están en [nutrition-copy-review.es.md](nutrition-copy-review.es.md)

## Propósito y reglas de seguridad

* Una persona puede anotar lo que come con solo un nombre, por ejemplo "arroz con frijoles". Los números son opcionales
* La nutrición está apagada hasta que la persona la enciende a propósito. Apagarla conserva todos los datos guardados
* Las calorías, los macronutrientes y el agua se pueden ocultar, cada uno por separado. Un valor oculto no se consulta, no se envía y no se dibuja
* La bandera del agua es `hide_water`. El agua se ve por defecto
* No hay calculadora ni sugerencias automáticas. No hay base de datos externa de alimentos
* Las pantallas no usan rachas, puntos, "meta cumplida", colores de bueno o malo, "lo que falta", porcentajes ni recordatorios
* Un total y un objetivo, cuando los dos se ven, son dos datos separados. Nunca se comparan
* Un aviso neutral remite a ayuda profesional. La persona dueña informó el 2026-11-30 que la persona revisora aprobó el texto
* Solo la persona ve sus datos de nutrición. Un entrenador o un admin no tiene acceso
* Los datos prescritos (objetivos y menús) y los realizados (registro y agua) viven en tablas separadas
* Las preferencias viven en una tabla que solo lee su dueño, no en la fila del perfil que puede leer un entrenador

## Reglas en un solo lugar

| Tema | Regla | Dónde |
| --- | --- | --- |
| Por defecto | Apagada. Sin fila en `nutrition_preferences` significa apagada | ADR 0029, 0030 |
| Ocultar | `hide_calories`, `hide_macros` y `hide_water`, por separado. Los macronutrientes empiezan ocultos al activar | ADR 0029 |
| Lenguaje | Sin rachas, puntos, meta cumplida, colores de bueno o malo, lo que falta, porcentajes ni recordatorios | ADR 0029 |
| Quién ve | Solo la persona. Ni entrenador ni admin | ADR 0029 |
| Unidades | g, ml, kcal. Se guardan el valor escrito, la unidad y el valor canónico | ADR 0030 |
| Tazas | Una taza sin alimento son 240 ml. Una taza de un alimento es una porción con sus gramos | ADR 0030 |
| Objetivos | Independientes de cualquier menú. Historial por `valid_from` | ADR 0030 |
| Historial | Los valores se copian al registrar. `plan_item_id` es un uuid simple sin llave foránea | ADR 0030 |
| Ventana | Hoy y 14 días atrás, `app.in_check_in_window` | ADR 0029, 0025 |
| Límites | CHECK de tamaño y rango y topes en la base de datos | ADR 0030, 0009 |

## Forma de los datos

* Todo es solo del dueño con seguridad a nivel de fila. No hay política de entrenador, ni de admin, ni nada para anon
* La migración 0038 quita el alcance `nutrition` de cada vínculo de entrenador y agrega un CHECK que lo prohíbe
* Tablas de la migración 0038
  * `nutrition_preferences`: las cuatro banderas `nutrition_enabled`, `hide_calories`, `hide_macros` y `hide_water`
  * `nutrition_targets`: valores prescritos por `valid_from`, con un `weekday` opcional de 1 a 7. El origen es `manual` o `import`. Hasta 500 filas por persona
  * `foods`: solo alimentos propios, valores por 100 g, todos opcionales. Hasta 500 por persona. El nombre es único por persona sin distinguir mayúsculas
  * `food_portions`: las porciones de un alimento, una etiqueta y gramos. Hasta 20 por alimento
  * `food_logs`: el diario. Hasta 100 anotaciones por persona y día. Guarda el valor y la unidad escritos, los gramos o ml canónicos y los valores copiados
  * `water_logs`: una fila por cada adición. Hasta 50 por persona y día
* Tablas de la migración 0039
  * `meal_plans`: un menú con estado borrador, activo o terminado. La base de datos permite un menú activo por persona. Hasta 20 menús por persona
  * `meal_plan_items`: las líneas de un menú, por día de la semana y toma. Hasta 600 líneas por menú
* Funciones
  * `public.create_meal_plan(jsonb)`, migración 0039: crea un menú borrador, con los alimentos que la persona decidió crear. Nunca escribe objetivos
  * `public.activate_meal_plan`, `public.finish_meal_plan` y `public.remove_meal_plan`, migración 0040. Llevan las reglas del ADR 0015
  * `public.update_food_with_portions(jsonb)`, migración 0041: guarda un alimento y todas sus porciones en una sola transacción
* La persona ya no puede cambiar `status`, `starts_on` ni `ends_on` de un menú con un UPDATE directo
* Los rangos de la base de datos son rangos de cordura contra errores de escritura. No son límites de salud
* Las auditorías, el ensayo y la reversión de cada migración están en su encabezado. Las tablas también se describen en [data-model.es.md](data-model.es.md)

## Pantallas y rutas

* Todas las rutas están en `apps/web/src/app/[locale]/app/nutrition/`
* Con el interruptor apagado, toda ruta responde 404 para una persona con sesión y consentimiento
  * Una persona sin sesión va primero al inicio de sesión
  * Una persona sin consentimiento va primero a la página de consentimiento
* Con la nutrición apagada, las demás rutas llevan a la persona a la pantalla de bienvenida

| Ruta | Qué muestra |
| --- | --- |
| `/app/nutrition` | Pantalla de bienvenida mientras la nutrición está apagada. Con la nutrición encendida lleva al registro. Con una preferencia ilegible muestra un estado seguro |
| `/app/nutrition/log` | El registro de un día, con el menú del día y el agua |
| `/app/nutrition/menus` | Borradores, el menú activo y los menús terminados |
| `/app/nutrition/menus/[id]` | Un menú, con activar, terminar y quitar |
| `/app/nutrition/foods` | Mis alimentos, una lista con un filtro por nombre |
| `/app/nutrition/foods/new` | Un alimento propio nuevo |
| `/app/nutrition/foods/[id]` | Editar un alimento propio con sus porciones |
| `/app/nutrition/targets` | Objetivos manuales |
| `/app/nutrition/import` | Importar objetivos y un menú desde un archivo |
| `/app/nutrition/saved-data` | Revisar y borrar lo guardado, para una persona con la nutrición apagada |

* Mi cuenta tiene un bloque de nutrición. Es la única puerta a la nutrición mientras está apagada. No se dibuja cuando el interruptor está apagado
* La navegación tiene una quinta entrada solo cuando el interruptor está encendido y la nutrición también
* Al activar o apagar la nutrición se actualiza el marco de la app, así la entrada cambia sin recargar
* El control de secciones de la nutrición tiene cuatro secciones: registro, menús, alimentos y objetivos
* La página de inicio (Hoy) tiene un bloque opcional con el menú de hoy, ver "Menús"
* Una preferencia ilegible se trata como apagada, con calorías, macronutrientes y agua ocultos. En una bandera para ocultar, no saber debe ocultar

## Acciones del servidor y orden de las revisiones

* Las acciones están en `apps/web/src/app/actions/`: `nutrition.ts`, `nutrition-targets.ts`, `nutrition-foods.ts`, `nutrition-log.ts`, `nutrition-menus.ts` y `nutrition-import.ts`
* Cada acción revisa primero el consentimiento, luego el interruptor de lanzamiento y luego la sesión
  * Consentimiento: una persona sin consentimiento es rechazada
  * Interruptor de lanzamiento: con el interruptor apagado la acción se niega y no toca nada
  * Sesión: el dueño siempre es la sesión, nunca un campo del formulario
* Después, el orden de los pasos siguientes varía un poco según la acción
  * Crear y editar piden la nutrición encendida. Una preferencia ilegible rechaza
  * `updateTargetAction` lee el id del objetivo antes de la sesión (`nutrition-targets.ts` línea 175)
  * `saveImportedTargetsAction` revisa la casilla "usar estos objetivos" entre el interruptor y la sesión (`nutrition-import.ts` línea 171)
* Encender la nutrición es una sola acción, `activateNutritionAction`. No lee antes la preferencia
* `saveNutritionPreferencesAction` nunca enciende la nutrición. Lee la preferencia antes que la sesión
  * Cuando la nutrición se apagó en otro lugar no escribe nada, responde `nutrition_off` y actualiza el diseño común, así el menú y el bloque de Mi cuenta la muestran apagada
* Las acciones de borrar (menú, alimento, anotación, agua, objetivo) siguen el mismo orden y después aceptan la nutrición encendida o apagada. Una preferencia ilegible no borra nada
* Con el interruptor apagado, una acción de borrar no borra nada
  * Las acciones de borrar alimentos, anotaciones, agua y objetivos redirigen a `/app`
  * `removeMenuAction` responde `feature_off`
* Los fallos son códigos fijos. La pantalla los convierte en frases traducidas. El texto de la base de datos nunca se muestra

## Calorías, macronutrientes y agua ocultos

* Las preferencias se leen primero y fallan cerrado
* Un valor oculto no tiene campo en el formulario, no se nombra en la consulta y no se dibuja
* Un formulario nunca lee un campo oculto, aunque alguien lo envíe
* Cuando la persona enciende la nutrición, la pregunta "¿quieres ver calorías?" tiene No como valor por defecto
  * Las calorías siguen la respuesta. Los macronutrientes siempre quedan ocultos al activar, también tras un Sí, hasta que la persona los enciende en Mi cuenta
  * El agua no se escribe al activar. Se ve salvo que la persona la oculte
  * Cada uno de los tres se puede cambiar por separado en Mi cuenta
* Al editar un alimento no se envía un valor oculto, y la función lo deja como estaba
* En una anotación que viene de un alimento, un cambio de la cantidad recalcula todos los valores copiados desde el alimento, también los ocultos
* La importación guarda los números ocultos tal como están en el archivo y no los muestra
* Agua: con `hide_water` encendida, el registro no consulta `water_logs`, no lo envía y no dibuja el bloque de agua ni su formulario. El formulario y la lista de objetivos no tienen campo de agua
* El menú del día se oculta por completo cuando las calorías y los macronutrientes están ocultos. No se consulta, no se dibuja en el registro ni en Hoy, y "Copiar al registro" se rechaza

## Objetivos

* Los objetivos son números de referencia que escribe la persona: kcal, proteína, carbohidratos, grasa y agua en ml
* Un grupo de objetivos empieza un día. Tiene una fila de todos los días y hasta una fila por día de la semana, 8 filas como máximo
* El día de inicio va desde hoy hasta hoy más 366 días, en la zona horaria del perfil
* Para un día rige el grupo más nuevo que ya empezó. Dentro de él, la fila del día de la semana gana a la fila de todos los días. Los grupos nunca se mezclan
* Una fila que empieza hoy o después se puede editar. Una fila pasada no. Un grupo nuevo la reemplaza desde un día nuevo
* Una fila se puede quitar en cualquier momento
* Máximos: kcal 10000, proteína 500, carbohidratos 1500, grasa 500, agua 10000 ml
* No hay nota para un objetivo de kcal muy bajo. La persona revisora decidió dejarla apagada: el aviso de ayuda profesional es el único mensaje. La vista previa de la importación sigue la misma decisión
  * El lugar reservado queda en el código, apagado (`LOW_TARGET_NOTE_ENABLED` es false y `LOW_TARGET_KCAL_THRESHOLD` es null en `packages/shared/src/nutrition.ts`)

## Alimentos y porciones

* Mis alimentos lista los alimentos propios en orden alfabético. El filtro corre en el navegador, así que lo escrito no sale del dispositivo
* Un alimento tiene un nombre y valores opcionales por 100 g: kcal hasta 1000, proteína, carbohidratos y grasa hasta 100 cada uno, y una suma de macronutrientes hasta 105
* Un alimento tiene hasta 20 porciones. Una porción es una etiqueta y unos gramos. Los gramos van de más de 0 hasta 5000
* Editar un alimento con sus porciones es una sola llamada a `public.update_food_with_portions`. Se guarda todo o no se guarda nada. Las porciones conservan su id
* La función responde `food_not_found` para el alimento de otra persona, igual que para un id que no existe
* El historial guarda una copia de la etiqueta y los gramos, así que editar o borrar un alimento no lo cambia
* Crear un alimento con porciones todavía envía dos sentencias. Es un pendiente conocido

## Registro y agua

* El registro de un día es `/app/nutrition/log?day=AAAA-MM-DD`. La dirección lleva una fecha y nunca un valor de nutrición
* Las anotaciones se agrupan por toma: desayuno, comida, cena y colación
* A hoy y a los 14 días anteriores se les puede agregar y editar. Un día más viejo es de solo lectura, y las anotaciones se pueden quitar
* Una anotación necesita solo un nombre. La cantidad, las kcal y los macronutrientes son opcionales
* Las unidades son g, ml, oz, fl oz y taza. La anotación muestra la unidad con la que se escribió
* Con un alimento propio, el nombre, los gramos de la porción y los valores por 100 g se copian al hacer la anotación. Llegan rellenados y se pueden editar
* Los totales de kcal y macronutrientes aparecen solo cuando se ven. Cada uno suma solo las anotaciones que tienen ese número
* No hay total de gramos ni de mililitros de comida. Es una decisión de seguridad del ADR 0030
* En el registro no hay objetivo, restante, porcentaje ni barra
* El agua es un total aparte. La cantidad es libre, en ml, fl oz o tazas de líquido, sin botones de cantidades rápidas
* Con `hide_water` encendida, todo el bloque de agua desaparece del registro y el servidor rechaza agregar agua

## Menús

* Un menú empieza como borrador. Las reglas son las del ADR 0015
  * Un menú está activo a la vez. Activar un menú termina el anterior en la misma transacción
  * La fecha de inicio va desde 14 días atrás hasta 90 días adelante, en la zona horaria del perfil. Los programas tienen otra ventana ([ADR 0034](adr/0034-program-start-window-follows-weeks.md))
  * Un menú terminado nunca se vuelve a activar
  * Con una fecha de inicio posterior a hoy, el menú anterior igual termina de inmediato. El formulario de activación lo dice en una frase
  * Un borrador sin líneas no se puede activar (`plan_empty`). Un borrador no se puede terminar (`plan_not_active`)
* Abrir un menú muestra sus líneas por día de la semana y toma, con la cantidad tal como se escribió. Ninguna pantalla edita las líneas de un menú
* El menú del día está junto al registro, como una región de solo lectura aparte de las anotaciones
  * Una línea de un día de la semana reemplaza solo las líneas de todos los días de la misma toma
  * "Copiar al registro" agrega una anotación nueva con `plan_item_id` y deja el menú como estaba
  * No se ofrece en un día fuera de la ventana del registro, antes de la fecha de inicio ni después de la fecha de fin
* El bloque en Hoy muestra el menú de hoy como líneas simples con un enlace al registro. No muestra conteos ni valores y nunca lee el registro
* Con las calorías y los macronutrientes ocultos a la vez, ni el registro ni Hoy muestran el menú del día, ni siquiera nombres y cantidades

## Importación desde un archivo

* La pantalla es `/app/nutrition/import`, con un enlace en la página de objetivos
* La persona elige un archivo o pega el texto, lee una vista previa y solo entonces guarda
* El archivo es JSON o markdown con el mismo contenido. Se lee en el navegador como texto y se revisa de nuevo en el servidor. No se guarda en ningún lado
* No hay indicación para un asistente. La pantalla pide no pegar datos de salud en una herramienta de terceros
* El menú siempre se guarda como borrador con `public.create_meal_plan`, en una sola llamada
* Los objetivos son un paso aparte. La casilla "Usar estos objetivos desde el [fecha]" está apagada. La fecha se elige en la vista previa, desde hoy hasta hoy más 366 días
* La vista previa muestra lo que dice el archivo. No tiene totales, ni comparación con los objetivos, ni porcentajes
* Si las calorías, los macronutrientes o el agua están ocultos, esos números no se muestran en la vista previa. Un aviso dice que algunos números no se muestran
* Una fila de objetivos cuyos números están todos ocultos no se puede usar. La casilla "Usar estos objetivos" queda desactivada con una frase neutral, y el servidor rechaza el paso con `targets_hidden`. La fila vuelve a verse al apagar las banderas correspondientes en Mi cuenta
* Un error nombra la línea del archivo y una frase fija. Nunca repite el texto del archivo
* El texto de un archivo es dato y nunca se ejecuta ni se envía a un asistente. El texto de ataque está probado, ver [prompt-injection.es.md](prompt-injection.es.md)

### Cómo escribir el archivo

1. Empieza con el título: `# Nombre del menú` en markdown, o `"version": 1` y `"name"` en JSON
2. Objetivos, opcional: una fila por cada día distinto, `todos los días` o un día de la semana, con los números. El archivo no lleva fecha
3. Alimentos, opcional: una fila por alimento con valores por 100 g y porciones, por ejemplo `taza=90;frasco=150`
4. Menú: una sección `## Todos los días` y una por cada día que cambie, con las tomas `### Desayuno`, `### Comida`, `### Cena` y `### Colación`
5. Cada línea es `* Alimento | cantidad`. Cantidades: `60 g`, `2 oz`, `250 ml`, `8 fl oz`, `1 taza`, `1.5 x taza`
   * `1 taza` es una taza de líquido y solo va en una línea sin alimento
   * `1.5 x taza` es 1,5 de la porción llamada taza y solo va con un alimento
   * Una línea sin alimento empieza con `texto: ...`
   * Claves opcionales después de la cantidad: `kcal`, `proteína`, `carbohidratos`, `grasa` y `notas`
6. Un número lleva coma o punto como marca decimal. `1,500` se rechaza por ambiguo
7. Una clave que el formato no conoce es un error

* Los ejemplos son inventados: `docs/examples/nutrition-import.example.json` y `docs/examples/nutrition-import.example.md`
* Un plan real o cualquier dato de salud personal nunca entra al repositorio

### Límites

* Archivo: 100 KB, 10000 líneas, 8 niveles de anidación, 4000 caracteres por línea de markdown, 60 filas de tabla
* Contenido: 14 filas de objetivos, 200 alimentos, 10 porciones por alimento, 8 días, 8 tomas por día, 30 líneas por toma, 600 líneas en total
* Texto: de 1 a 120 caracteres. Notas de línea hasta 200, nota del menú hasta 500, etiqueta de porción hasta 60
* Sin caracteres de control, sin separadores de línea o de párrafo, sin controles bidi, sin nombres hechos de espacios invisibles
* Por 100 g: kcal de 0 a 1000, proteína, carbohidratos y grasa de 0 a 100, suma hasta 105
* Por línea: hasta 5000 g o 5000 ml, kcal de 0 a 8000, macronutrientes de 0 a 1000

### Dónde está el código

* `packages/shared/src/nutrition-import.ts`, `nutrition-import-markdown.ts`, `nutrition-import-parse.ts` y `nutrition-import-plan.ts`
* `apps/web/src/app/actions/nutrition-import.ts`: la vista previa, el guardado del menú y el uso de los objetivos

## Datos guardados con la nutrición apagada

* Una persona que apagó la nutrición puede borrar lo que guardó
* En Mi cuenta, mientras la nutrición está apagada, el enlace "Revisar y borrar lo guardado" abre `/app/nutrition/saved-data`
  * Excepción a "el agua oculta no se consulta": esta página lista las fechas de las entradas de agua guardadas, sin cantidades, porque es la vía para borrarlas. La decisión 8 de la persona revisora mantiene esa lista
* La página lista menús, alimentos propios, anotaciones, agua y objetivos por nombre y fecha. Cada uno tiene "Quitar" con una pregunta en la misma línea
* La persona revisora decidió dejar la lista de nombres y fechas como está. La nota de que apagar la nutrición conserva lo guardado (`Nutrition.account.savedHelp`) se aprobó tal como está escrita
* No muestra valores ni totales. No permite crear ni editar. No está en la navegación
* Lee `id`, nombres y fechas, con las columnas nombradas una por una
* Crear y editar siguen pidiendo la nutrición encendida

## Exportar y borrar

* La exportación de la cuenta incluye los datos de nutrición: `food_logs`, `nutrition_targets`, `food_portions`, `water_logs`, `nutrition_preferences`, `custom_foods` y `meal_plans` con sus líneas
* `packages/db/src/account-export.test.ts` comprueba que cada una de estas tablas está en la exportación
* Cada tabla de nutrición tiene una llave foránea con `ON DELETE CASCADE`, así que borrar la cuenta quita las filas sin cambiar `erase_my_account`
* Hay más detalle en [account-export-erasure.es.md](account-export-erasure.es.md)

## Lo que falta

* La fecha de la aprobación por escrito de la persona revisora de salud, y la revisión manual de accesibilidad (issue 221)
* Acceso del entrenador. Necesita su propio ADR con alcances más estrechos y una lectura limitada por columnas
* Editar objetivos pasados. Solo se puede reemplazar desde un día nuevo
* Editar las líneas de un menú en la app. Un menú entra por la importación
* Una creación atómica de un alimento con sus porciones. Editar es atómico, crear no

## Pruebas

* El escaneo de textos: `apps/web/src/i18n/nutrition-copy.test.ts`. Busca palabras prohibidas y exige cada clave en la lista de revisión. No reemplaza la revisión
* Sentencias con roles y políticas reales, en `packages/db/src/`
  * `nutrition-log-statements.test.ts`, `nutrition-menu-statements.test.ts` y `nutrition-import-statements.test.ts`
  * `update-food-with-portions.test.ts`
* Funciones de menús: `packages/db/src/meal-plan-status.test.ts` y `meal-plans.test.ts`
