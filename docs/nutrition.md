# Nutrition

* Status: tables and menu function exist (migrations 0038 and 0039). Issue 209 built the opt in, the hide preferences and the manual targets. The log, foods, import and menu screens are still to come. Decisions: ADR 0029 (safety and language, with the addendum of the screens of issue 209) and ADR 0030 (data shape). Umbrella issue 61, children 207 to 212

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
* Migration 0038 (issue 207) reshapes them, adds portions, water and the preferences, and closes the access of coaches. Migration 0039 (issue 208) adds the menu (`meal_plans`, `meal_plan_items`) and `public.create_meal_plan(jsonb)`, which creates only a draft menu, never targets. The details are in ADR 0030 and the changes are listed in `docs/data-model.md`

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
* Daily log with quick entries, own foods and portions, water: issue 210
* Import targets and a menu with a preview: issue 211
* Menu of the day beside the log, and an optional block in Today: issue 212
* The menu shows what is prescribed and the log shows what was eaten, in separate regions. Copying a menu meal into the log creates a new log entry that the person can edit. The prescription is never changed by logging

## Import file

* Format and limits: ADR 0030, section "Import format". The file is data: nothing in it is evaluated, fetched or rendered as HTML
* Fictitious examples with invented foods and numbers, equal in both formats: `docs/examples/nutrition-import.example.json` and `docs/examples/nutrition-import.example.md`. They are not a recommendation and not the plan of a person
* Never put a real plan, a photo of a plan or any personal health data in the repository. The reference plan of the owner is imported into their own account

## Copy review before the pilot

* Every string of the `Nutrition` namespace in es and en is reviewed by a person with health knowledge. The list of keys is in ADR 0029, section "Copy review before the pilot"
* The release of nutrition to the pilot people waits for that review
* Tests scan the copy for forbidden words and the components for colours that mean good or bad. They do not replace the review

## Open questions

* Pilot gates for the health reviewer: a neutral note for a very low typed or imported kcal target, and whether water needs a hide flag (ADR 0029)
* To confirm with the owner: past targets cannot be edited, only replaced from today on (ADR 0030)
* The later coach phase needs its own ADR with narrower scopes and a column limited read (ADR 0029)
