# Nutrition

* Status: tables and menu function exist (migrations 0038 and 0039). Issue 209 built the opt in, the hide preferences and the manual targets. Issue 210 built the daily log, own foods and water. Issue 211 built the import from a file. Issue 212 built the menus, the menu of the day beside the log and the block in Today (migration 0040). Issue 226 lets a person with nutrition off delete their saved data. Issue 223 makes editing a food with its portions atomic (migration 0041). Decisions: ADR 0029 (safety and language, with the addendum of the screens of issue 209) and ADR 0030 (data shape). Umbrella issue 61, children 207 to 212

## Resumen

* La nutricion es opcional y esta apagada por defecto. La persona la activa a proposito y puede apagarla sin perder datos
* Se puede anotar lo que se come con solo un nombre ("arroz con frijoles"), sin numeros. Calorias, macronutrientes y agua son opcionales
* Las calorias se pueden ocultar, y los macronutrientes tambien, por separado. Oculto no se consulta ni se dibuja
* Unidades: g, ml y kcal son la base. Tambien se escriben onzas, onzas liquidas y tazas. Una taza sin alimento son 240 ml. Una taza DE un alimento es una porcion propia con sus gramos. Cada anotacion se ve con su unidad escrita
* Alimentos: texto libre y alimentos propios con valores por 100 g que escribe la persona. No hay base de datos externa
* Los valores del alimento se copian al registro: editar un alimento despues no cambia el historial
* Lo prescrito (objetivos, menu) y lo realizado (registro, agua) viven en tablas separadas
* Sin calculadora ni sugerencias automaticas. Sin rachas, puntos, "meta cumplida", colores de bueno o malo, "lo que falta", porcentajes ni recordatorios. El total y el objetivo, si se ven, son dos datos separados
* Las preferencias (activar, ocultar calorias, ocultar macros) viven en una tabla solo del dueno, no en el perfil que lee un entrenador. Los objetivos son independientes de cualquier menu y tienen historial por fecha
* Solo la persona ve sus datos de nutricion. No hay acceso del entrenador en la fase 2. Mas adelante solo con consentimiento explicito, solo lectura de objetivos y registro, nunca notas ni texto libre. El entrenador nunca escribe objetivos
* El registro usa la ventana del check-in: hoy y hasta 14 dias atras, en la zona horaria del perfil
* Los textos los revisa una persona con conocimiento de salud antes del piloto. La lista esta en el ADR 0029
* Objetivos y menu se pueden importar desde un archivo JSON o markdown hecho por la persona (sin pegar datos de salud en un asistente de terceros), con vista previa y siempre como borrador. Usar los objetivos del archivo es un paso aparte, apagado por defecto. Los ejemplos son ficticios: `docs/examples/nutrition-import.example.json` y `.md`

## Summary

* Nutrition is optional and off by default. A person turns it on on purpose and can turn it off without losing data
* Food can be noted with only a name ("rice with beans"), no numbers. Calories, macros and water are optional
* Calories can be hidden, and macros too, separately. Hidden is neither queried nor drawn
* Units: g, ml and kcal are the base. Ounces, fluid ounces and cups can also be typed. A cup with no food is 240 ml. A cup OF a food is an own portion with its grams. Each entry is shown with the unit it was typed in
* Foods: free text and own foods with values per 100 g typed by the person. There is no external database
* Food values are copied into the log: editing a food later does not change the history
* Prescribed (targets, menu) and performed (log, water) data live in separate tables
* No calculator and no automatic suggestions. No streaks, points, "goal met", good or bad colours, "what is left", percentages or reminders. The total and the target, when visible, are two separate facts
* The preferences (turn on, hide calories, hide macros) live in an owner only table, not in the profile row that a coach reads. Targets are independent of any menu and keep a history by date
* Only the person sees their nutrition data. No coach access in phase 2. Later only with explicit consent, read only for targets and log, never notes or free text. The coach never writes targets
* The log uses the check-in window: today and up to 14 days back, in the time zone of the profile
* A person with health knowledge reviews the copy before the pilot. The list is in ADR 0029
* Targets and a menu can be imported from a JSON or markdown file made by the person (no pasting health data into a third party assistant), with a preview and always as a draft. Using the targets of the file is a separate step, off by default. The examples are fictitious: `docs/examples/nutrition-import.example.json` and `.md`

## What exists today and what changes

* Since migration 0000 the tables `foods`, `food_logs` and `nutrition_targets` exist, with a required `kcal`, required grams and no portions, water or menu. No screen uses them. Migration 0038 (issue 207) reshaped them and added `food_portions`, `water_logs` and `nutrition_preferences`, the menu comes with 0039
* Migration 0038 (issue 207) reshapes them, adds portions, water and the preferences, and closes the access of coaches. Migration 0039 (issue 208) adds the menu (`meal_plans`, `meal_plan_items`) and `public.create_meal_plan(jsonb)`, which creates only a draft menu, never targets. The details are in ADR 0030 and the tables are described in `docs/data-model.md`

## Release switch / Interruptor de lanzamiento

* ES: toda la funcion esta detras de la variable de entorno `NUTRITION_ENABLED`, solo del servidor y apagada salvo que valga exactamente `true`. Apagada no hay bloque en Mi cuenta, ni entrada en la navegacion, las dos paginas dan 404 y las acciones se niegan. Se quita cuando la persona revisora de salud firme (issue de la puerta del piloto). Ver ADR 0029, adenda de la revision del PR 220
* EN: the whole feature sits behind the environment variable `NUTRITION_ENABLED`, server only and off unless it is exactly `true`. Off means no block in My account, no navigation entry, both pages answer 404 and the actions refuse. It is removed when the health reviewer signs off (pilot gate issue). See ADR 0029, addendum of the PR 220 review
* To try it locally: put `NUTRITION_ENABLED=true` in `apps/web/.env.local`. Never set it in Production before the sign off

## Rules in one place

| Topic | Rule | Where |
| --- | --- | --- |
| Default | Off. `nutrition_preferences.nutrition_enabled` is false, no row means off | ADR 0029, 0030 |
| Hide | `hide_calories` and `hide_macros`, separate. Water has no flag | ADR 0029 |
| Language | No streaks, points, goal met, good or bad colours, left to eat, percentages, reminders, shaming, weight based rules | ADR 0029 |
| Help | Neutral notice that points to professional help | ADR 0029 |
| Who sees | Only the person. No coach, no admin | ADR 0029 |
| Units | g, ml, kcal. Typed value, unit and canonical value stored. A cup with no food is 240 ml, a cup of a food is a portion | ADR 0030 |
| Targets | Independent of any menu, history by `valid_from`, one precedence rule | ADR 0030 |
| Foods | Free text or own foods per 100 g. No external database | ADR 0030 |
| History | Values copied at log time. `plan_item_id` is a copy with no foreign key | ADR 0030 |
| Window | Today and 14 days back, `app.in_check_in_window` | ADR 0029, 0025 |
| Limits | Size and range CHECKs and caps in the database | ADR 0030, 0009 |
| Import | JSON first, markdown second, preview, draft, hard limits | ADR 0030 |

## Screens (planned, each needs design approval on the canvas before code)

* Welcome and turn on or off, hide calories and hide macros, manual targets: issue 209, built. The welcome screen is `/app/nutrition`, reached only from My account while nutrition is off. The targets are `/app/nutrition/targets`. The copy for the reviewer is in `docs/nutrition-copy-review.md`
* Daily log with quick entries, own foods and portions, water: issue 210, built (`/app/nutrition/log`, `/app/nutrition/foods`). Details in the section "Daily log, own foods and water" below
* Import targets and a menu with a preview: issue 211, built (`/app/nutrition/import`). Details in the section "Import file" below
* Menus, menu of the day beside the log, and an optional block in Today: issue 212, built (`/app/nutrition/menus`). Details in the section "Menus, menu of the day and Today block" below
* The menu shows what is prescribed and the log shows what was eaten, in separate regions. Copying a menu meal into the log creates a new log entry that the person can edit. The prescription is never changed by logging

## Daily log, own foods and water

* ES: el registro de un dia (`/app/nutrition/log?day=AAAA-MM-DD`) muestra las entradas por toma (Desayuno, Comida, Cena, Colacion), el agua y los totales de kcal y macros del dia (cuando se ven). Solo hay una fecha en la direccion, nunca un valor de nutricion. Hoy y 14 dias atras se puede anadir y editar. Un dia mas viejo es de solo lectura y se puede quitar entradas
* ES: totales de kcal y de macros con la misma letra cada uno, sumando solo las entradas que tienen ese numero. NO hay total de gramos ni de mililitros de comida (decision de seguridad, ADR 0030). Sin objetivo, restante, porcentaje ni barra. El agua es un total aparte, con cantidad libre en ml, fl oz o taza de liquido, sin botones de cantidad y sin bandera para ocultar
* ES: con un alimento propio se copian al registrar el nombre, los gramos de la porcion y los valores por 100 g. Llegan rellenados y editables. Los valores ocultos por preferencia nunca se leen para mostrar ni salen del servidor, y si una edicion cambia la cantidad de una entrada que viene de un alimento, todos los valores copiados se recalculan desde el alimento (tambien los ocultos, ADR 0030)
* ES: Mis alimentos (`/app/nutrition/foods`) lista alfabeticamente con un filtro por nombre que corre en el navegador (lo escrito no sale del dispositivo). Crear y editar un alimento, con valores por 100 g (suma de macros hasta 105) y hasta 20 porciones
* EN: the log of one day (`/app/nutrition/log?day=YYYY-MM-DD`) shows the entries by meal (Breakfast, Lunch, Dinner, Snack), the water and the kcal and macro totals of the day (when visible). The address holds only a date, never a nutrition value. Today and 14 days back can be added to and edited. An older day is read only and entries can be removed
* EN: kcal and macro totals with the same type size each, adding only the entries that have that number. There is NO total of the grams or milliliters of food (safety decision, ADR 0030). No target, remaining, percentage or bar. Water is a separate total, with a free amount in ml, fl oz or a cup of liquid, no quick amounts and no hide flag
* EN: with an own food the name, the grams of the portion and the values per 100 g are copied at log time. They arrive prefilled and editable. Values hidden by preference are never read for display and never leave the server, and when an edit changes the amount of an entry that came from a food, all the copied values are recomputed from the food (hidden ones included, ADR 0030)
* EN: My foods (`/app/nutrition/foods`) lists alphabetically with a filter by name that runs in the browser (what is typed does not leave the device). Create and edit a food, with values per 100 g (macro sum up to 105) and up to 20 portions
* ES: editar un alimento con sus porciones es UNA llamada a la funcion `public.update_food_with_portions(jsonb)` (migracion 0041, issue 223): el alimento y todas sus porciones se guardan en una sola transaccion o no se guarda nada. Un intercambio o una cadena de etiquetas funciona en una llamada y las porciones conservan su id. El historial (`food_logs`, menus) guarda una copia de la etiqueta y los gramos y no se toca. Un valor oculto no se envia y la funcion lo deja como estaba. Crear un alimento con porciones sigue siendo dos sentencias (seguimiento)
* EN: editing a food with its portions is ONE call to the function `public.update_food_with_portions(jsonb)` (migration 0041, issue 223): the food and all its portions are saved in one transaction or nothing is saved. A swap or a chain of labels works in one call and the portions keep their id. The history (`food_logs`, menus) keeps a copy of the label and the grams and is not touched. A hidden value is not sent and the function leaves it as it was. Creating a food with portions is still two statements (follow up)
* The function is SECURITY INVOKER with no owner argument, answers `food_not_found` for the food of another person exactly as for a missing id, and its audits, rehearsal (with two real connections) and rollback are in the header of `packages/db/drizzle/0041_update_food_with_portions.sql`. Tests: `packages/db/src/update-food-with-portions.test.ts` (real roles and policies), `apps/web/src/app/actions/nutrition-foods.test.ts` (the action). Decision in the addendum of 2026-11-17 of ADR 0030
* The statements the actions send are run under the real roles and policies in `packages/db/src/nutrition-log-statements.test.ts`

## Deleting with nutrition off / Borrar con la nutricion apagada

* ES: quien apago la nutricion puede borrar lo que guardo (issue 226). En Mi cuenta, con la nutricion apagada, hay un enlace "Revisar y borrar lo guardado" que lleva a `/app/nutrition/saved-data`. La pagina lista por nombre y fecha los menus, los alimentos propios, las anotaciones, el agua y los objetivos, cada uno con "Quitar" y una pregunta en la misma linea. NO muestra valores ni totales, no deja crear ni editar y no esta en la navegacion
* ES: las acciones de borrar (menu, alimento, anotacion, agua, objetivo) siguen el orden consentimiento, interruptor de lanzamiento, sesion, y luego aceptan la nutricion encendida o apagada. Una preferencia ilegible no borra nada. Crear y editar siguen pidiendo la nutricion encendida. Con `NUTRITION_ENABLED` apagado todo sigue igual: 404 y rechazo
* EN: a person who turned nutrition off can delete what they saved (issue 226). In My account, while nutrition is off, a link "Review and delete saved data" leads to `/app/nutrition/saved-data`. The page lists menus, own foods, entries, water and targets by name and date, each with "Remove" and a question in the same line. It shows NO values or totals, does not allow creating or editing and is not in the navigation
* EN: the delete actions (menu, food, entry, water, target) follow the order consent, release switch, session, and then accept nutrition ON or OFF. An unreadable preference deletes nothing. Creating and editing still need nutrition ON. With `NUTRITION_ENABLED` off everything stays the same: 404 and refusal
* The page reads only `id`, names and dates (columns named one by one). Details in the addendum of ADR 0030 of 2026-11-17. The strings are in `docs/nutrition-copy-review.md` (`Nutrition.savedData.*`, `Nutrition.account.savedLink`, `Nutrition.account.savedHelp`)

## Import file / Archivo de importacion

### Resumen

* Pantalla: `/app/nutrition/import`, con un enlace en la pagina de objetivos. Eliges un archivo o pegas el texto, ves una VISTA PREVIA y solo entonces guardas. Todo esta detras de `NUTRITION_ENABLED`
* El archivo lo haces tu: JSON o markdown, con el mismo contenido. Se lee en tu navegador como texto, el servidor lo vuelve a leer en memoria cuando pides la vista previa y cuando guardas, y NO se guarda en ningun lado. No hay indicacion para un asistente: no pegues datos de salud en una herramienta de terceros
* El menu entra siempre como BORRADOR por `public.create_meal_plan`, en una sola llamada (todo o nada, con los alimentos que decidas crear). Activarlo, terminarlo y quitarlo se hace en Menus (issue 212)
* Los objetivos son un paso APARTE, con la casilla "Usar estos objetivos desde el [fecha]" apagada. La fecha es hoy por defecto, hasta hoy mas 366 dias. Guardar el menu nunca cambia tus objetivos
* La vista previa muestra lo que dice el archivo: nombre, objetivos, alimentos (cuales se crearan, cuales ya tienes, cuales hay que elegir), y el menu por dia y toma con la cantidad tal como se escribio. Avisos neutros (por ejemplo lineas sin cantidad). Sin totales, sin comparar con los objetivos, sin porcentajes
* Si ocultaste calorias o macros, esos numeros NO salen del servidor ni se dibujan en la vista previa. Un aviso en palabras dice que algunos numeros del archivo no se muestran porque elegiste ocultarlos. Se guardan tal como estan escritos y aparecen si dejas de ocultarlos (ADR 0029 y 0030, addendum de la issue 211)
* Los errores dicen la LINEA del archivo y una frase fija. Nunca repiten el texto del archivo ni un mensaje de la base de datos. Nada se registra

### Como pasar un plan al formato

1. Abre el plan que te dio tu profesional y copia a mano lo que quieras importar. No lo pegues en un asistente de terceros ni lo subas a ningun lado
2. Empieza por el titulo: `# Nombre del menu` en markdown, o `"version": 1` y `"name"` en JSON
3. Objetivos (opcional): una fila por cada dia distinto. `todos los dias` o un dia de la semana, y los numeros que el plan trae (kcal, proteina, carbohidratos, grasa, agua en ml). El archivo no lleva fecha: la eliges en la vista previa
4. Alimentos (opcional): una fila por alimento con sus valores por 100 g y sus porciones (`taza=90;frasco=150`). Una porcion es una medida con sus gramos. Los alimentos que ya tienes en Mis alimentos se reconocen por el nombre, sin importar mayusculas ni acentos
5. Menu: una seccion `## Todos los dias` y una por cada dia que cambie (`## Sabado`), con las tomas `### Desayuno`, `### Comida`, `### Cena`, `### Colacion`. Un dia de la semana REEMPLAZA solo la misma toma de todos los dias
6. Cada linea: `* Alimento | cantidad`. Cantidades: `60 g`, `2 oz`, `250 ml`, `8 fl oz`, `1 taza` (una taza de liquido de 240 ml, solo en una linea sin alimento), y `1.5 x taza` (1,5 de la porcion llamada taza, solo con un alimento). Una linea sin alimento empieza con `texto: ...`. Claves opcionales despues de la cantidad: `kcal: 108`, `proteina: 5`, `carbohidratos: 20`, `grasa: 3` (los numeros tal como los trae el plan) y `notas: ...`
7. Un numero lleva coma o punto decimal. `1,500` se rechaza por ambiguo: escribe `1500` o `1,5`
8. Revisa la vista previa. Si algo no cuadra, el error dice la linea

Ejemplos inventados, iguales en los dos formatos: `docs/examples/nutrition-import.example.json` y `docs/examples/nutrition-import.example.md`. Las cuentas estan en `docs/examples/README.md`. Un plan real, una foto de un plan o cualquier dato de salud personal NO entra al repositorio: el plan de referencia del dueno se importa en su propia cuenta

### Limites

* 100 KB, 10000 lineas, 8 niveles de anidacion, lineas de markdown de hasta 4000 caracteres, tablas de hasta 60 filas
* 14 filas de objetivos, 200 alimentos, 10 porciones por alimento, 8 dias, 8 tomas por dia, 30 lineas por toma, 600 lineas en total
* Texto de 1 a 120 caracteres (notas de linea hasta 200, nota del menu hasta 500, porcion hasta 60). Sin caracteres de control, separadores de linea o de parrafo, controles bidi ni nombres hechos de espacios invisibles
* Rangos como la base de datos: por 100 g kcal 0 a 1000 y proteina, carbohidratos y grasa 0 a 100 (suma hasta 105). Por linea hasta 5000 g o 5000 ml, kcal 0 a 8000, macros 0 a 1000. Objetivos: kcal hasta 10000, proteina 500, grasa 500, carbohidratos 1500, agua 10000 ml
* Claves que el formato no conoce son un error. Un archivo valido de una version anterior sigue valiendo

### Summary

* Screen: `/app/nutrition/import`, with a link on the targets page. You pick a file or paste the text, read a PREVIEW and only then save. All of it sits behind `NUTRITION_ENABLED`
* You make the file: JSON or markdown, with the same content. It is read in your browser as text, the server reads it again in memory when you ask for the preview and when you save, and it is NOT stored anywhere. There is no assistant prompt: do not paste health data into a third party tool
* The menu is always saved as a DRAFT through `public.create_meal_plan`, in one call (all or nothing, with the foods you decide to create). Activating, finishing and removing it is done in Menus (issue 212)
* The targets are a SEPARATE step, with the box "Use these targets from [date]" off. The date is today by default, up to today plus 366 days. Saving the menu never changes your targets
* The preview shows what the file says: name, targets, foods (which will be created, which you already have, which need a choice), and the menu by day and meal with the amount as it was written. Neutral notices (for example lines with no amount). No totals, no comparison with the targets, no percentages
* If you hide calories or macros, those numbers do NOT leave the server and are not drawn in the preview. A notice in words says that some numbers in the file are not shown because you chose to hide them. They are saved as written and show up if you stop hiding them (ADR 0029 and 0030, addendum of issue 211)
* Errors name the LINE of the file and a fixed sentence. They never repeat the text of the file or a message of the database. Nothing is logged

### How to turn a plan into the format

1. Open the plan your professional gave you and copy by hand what you want to import. Do not paste it into a third party assistant or upload it anywhere
2. Start with the title: `# Name of the menu` in markdown, or `"version": 1` and `"name"` in JSON
3. Targets (optional): one row for each different day. `every day` or a weekday, and the numbers the plan has (kcal, protein, carbs, fat, water in ml). The file carries no date: you choose it in the preview
4. Foods (optional): one row per food with its values per 100 g and its portions (`cup=90;jar=150`). A portion is a measure with its grams. Foods you already have in My foods are recognized by name, ignoring case and accents
5. Menu: a section `## Every day` and one for each day that changes (`## Saturday`), with the meals `### Breakfast`, `### Lunch`, `### Dinner`, `### Snack`. A weekday REPLACES only the same meal of every day
6. Each line: `* Food | amount`. Amounts: `60 g`, `2 oz`, `250 ml`, `8 fl oz`, `1 cup` (a cup of liquid, 240 ml, only on a line with no food), and `1.5 x cup` (1.5 of the portion called cup, only with a food). A line with no food starts with `text: ...`. Optional keys after the amount: `kcal: 108`, `protein: 5`, `carbs: 20`, `fat: 3` (the numbers as the plan has them) and `notes: ...`
7. A number takes a comma or a dot as the decimal mark. `1,500` is refused as ambiguous: write `1500` or `1.5`
8. Read the preview. If something does not fit, the error names the line

Made up examples, equal in both formats: `docs/examples/nutrition-import.example.json` and `docs/examples/nutrition-import.example.md`. The arithmetic is in `docs/examples/README.md`. A real plan, a photo of a plan or any personal health data does NOT go into the repository: the reference plan of the owner is imported into their own account

### Limits

* 100 KB, 10000 lines, 8 levels of nesting, markdown lines up to 4000 characters, tables up to 60 rows
* 14 target rows, 200 foods, 10 portions per food, 8 days, 8 meals per day, 30 lines per meal, 600 lines in all
* Text from 1 to 120 characters (line notes up to 200, menu note up to 500, portion label up to 60). No control characters, line or paragraph separators, bidi controls or names made of invisible spaces
* Ranges like the database: per 100 g kcal 0 to 1000 and protein, carbs and fat 0 to 100 (sum up to 105). Per line up to 5000 g or 5000 ml, kcal 0 to 8000, macros 0 to 1000. Targets: kcal up to 10000, protein 500, fat 500, carbs 1500, water 10000 ml
* A key the format does not know is an error. A file valid in an earlier version keeps working

### Where the code is

* `packages/shared/src/nutrition-import.ts` (schema and limits), `nutrition-import-markdown.ts` (the line reader), `nutrition-import-parse.ts` (`parseNutritionText`), `nutrition-import-plan.ts` (foods, the payload of `create_meal_plan`, the preview, the rows of the targets step and the mapping of database failures)
* `apps/web/src/app/actions/nutrition-import.ts` (three actions: preview, save the menu, use the targets), `apps/web/src/components/nutrition/import-form.tsx` and `import-preview.tsx`
* `packages/db/src/nutrition-import-statements.test.ts` runs the exact payloads and statements under the real roles and policies, with the example in both formats

## Menus, menu of the day and Today block (issue 212)

### Resumen

* Menus (`/app/nutrition/menus`): borradores, el menu activo y los terminados, cada uno con un icono y una palabra. Abrir un menu (`/app/nutrition/menus/[id]`) muestra sus lineas por dia de la semana y toma, con la cantidad tal como se escribio. Ahi se activa (con fecha de inicio, hoy por defecto), se termina y se quita, con una pregunta corta en la misma linea
* Las reglas son las del ADR 0015: un solo menu activo, activar termina al anterior en la misma transaccion, la fecha va de 14 dias atras a 90 dias adelante de hoy en la zona horaria del perfil, y un menu terminado no se vuelve a activar. Las tres operaciones son funciones de la base de datos (migracion 0040). La persona ya NO puede cambiar `status`, `starts_on` ni `ends_on` con un UPDATE directo
* Decisiones del menu vacio y del borrador: un borrador sin lineas NO se puede activar (`plan_empty`, activarlo terminaria el menu en uso y no dejaria nada que mostrar). Un borrador NO se puede terminar (`plan_not_active`, se quita)
* Menu del dia junto al registro: lo que el menu ACTIVO indica para ese dia de la semana (una linea de un dia reemplaza solo las lineas de todos los dias de la MISMA toma, ADR 0030). Es una region de solo lectura, aparte de las entradas. Cada linea tiene "Copiar al registro", que agrega una entrada NUEVA (con `plan_item_id`) y deja el menu como estaba. No se ofrece en un dia mas viejo que la ventana, ni antes de la fecha de inicio ni despues del fin
* Bloque en Hoy: solo con nutricion encendida y un menu activo. El menu de hoy como lineas simples y un enlace al registro. Sin conteos, sin "lo que falta", sin avance, sin valores de calorias o macros, y nunca lee el registro
* Todo detras de `NUTRITION_ENABLED`: apagado es 404 en las rutas nuevas, sin entradas en la navegacion, sin bloque en Hoy, y cada accion nueva se niega con `feature_off` antes de tocar la base de datos. El consentimiento se revisa primero. Las preferencias fallan cerrado y una caloria o macro oculta no se lee, no se envia, no se dibuja y no se copia al registro

### Summary

* Menus (`/app/nutrition/menus`): drafts, the active menu and the finished ones, each with an icon and a word. Opening a menu (`/app/nutrition/menus/[id]`) shows its lines by weekday and meal with the amount as it was written. There you activate (with a start date, today by default), finish and remove, with a short question in the same line
* The rules are those of ADR 0015: one active menu, activating finishes the previous one in the same transaction, the date runs from 14 days back to 90 days ahead of today in the time zone of the profile, and a finished menu is never activated again. The three operations are database functions (migration 0040). The person can NO LONGER change `status`, `starts_on` or `ends_on` with a direct UPDATE
* Decisions on the empty menu and the draft: a draft with no lines can NOT be activated (`plan_empty`, activating it would finish the menu in use and leave nothing to show). A draft can NOT be finished (`plan_not_active`, it is removed)
* Menu of the day beside the log: what the ACTIVE menu lists for that weekday (a weekday line replaces only the every day lines of the SAME meal, ADR 0030). It is a read only region, apart from the entries. Each line has "Copy to the log", which adds a NEW entry (with `plan_item_id`) and leaves the menu as it was. It is not offered on a day older than the window, before the start date or after the end
* Block on Today: only with nutrition on and an active menu. The menu of today as plain lines and a link to the log. No counts, no "left to eat", no progress, no calorie or macro values, and it never reads the log
* All of it behind `NUTRITION_ENABLED`: off is a 404 on the new routes, no navigation entries, no block on Today, and every new action refuses with `feature_off` before touching the database. The consent check goes first. The preferences fail closed and a hidden calorie or macro is not read, not sent, not drawn and not copied to the log

### Where the code is

* `packages/db/drizzle/0040_meal_plan_status_functions.sql` (the functions, the revoked column grant, audits, rehearsal and rollback in its header)
* `packages/db/drizzle/0041_update_food_with_portions.sql` (the atomic edit of a food with its portions, audits, rehearsal and rollback in its header) and `packages/shared/src/nutrition-log.ts` (`buildFoodUpdatePayload`)
* `packages/shared/src/nutrition-menu.ts` (the weekday rule, the columns to select, the row of "Copy to the log")
* `apps/web/src/app/actions/nutrition-menus.ts` (activate, finish, remove, copy), `apps/web/src/lib/nutrition-menus.ts` (the read of the menu of a day and the error codes), the components `menu-*.tsx`, `copy-to-log.tsx` and `today-menu.tsx`
* `packages/db/src/meal-plan-status.test.ts` and `nutrition-menu-statements.test.ts` run every function path and the exact statements under the real roles and policies

## Copy review before the pilot

* Every string of the `Nutrition` namespace in es and en is reviewed by a person with health knowledge. The list of keys is in ADR 0029, section "Copy review before the pilot"
* The release of nutrition to the pilot people waits for that review
* Tests scan the copy for forbidden words and the components for colours that mean good or bad. They do not replace the review

## Open questions

* Pilot gates for the health reviewer: a neutral note for a very low typed or imported kcal target, and whether water needs a hide flag (ADR 0029)
* To confirm with the owner: past targets cannot be edited, only replaced from today on (ADR 0030)
* The later coach phase needs its own ADR with narrower scopes and a column limited read (ADR 0029)
