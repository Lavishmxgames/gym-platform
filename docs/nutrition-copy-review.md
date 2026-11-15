# Nutrition copy review

* Status: for the health reviewer before the pilot. Issue 209, ADR 0029 section "Copy review before the pilot"
* The release of nutrition to the pilot people waits for this review. Nobody has reviewed these strings yet

## Resumen

* Esta lista tiene TODAS las claves del espacio `Nutrition` en es y en, con el motivo por el que necesitan revision. Los textos de abajo son la propuesta
* La persona revisora (por ejemplo una dietista titulada o un psicologo que conozca los trastornos de la conducta alimentaria) responde por cada fila: aprobar, cambiar el texto o quitarlo
* `Nutrition.professionalNotice` es el texto propuesto del ADR 0029 tal cual, y necesita a la persona revisora
* Decisiones de puerta abiertas y sin texto: la nota para un objetivo de kcal muy bajo (umbral y texto), si el agua necesita su propia bandera para ocultar, y si los macros se ocultan por defecto (hoy un No a calorias tambien los oculta)
* Un test (`apps/web/src/i18n/nutrition-copy.test.ts`) busca palabras prohibidas en cada clave. Ayuda y no reemplaza esta revision. Otro test exige que cada clave nueva aparezca en esta lista

## Summary

* This list holds EVERY key of the `Nutrition` namespace in es and en, with the reason it needs review. The texts below are the proposal
* The reviewer (for example a registered dietitian or a psychologist who knows eating disorders) answers each row: approve, change the text or remove it
* `Nutrition.professionalNotice` is the proposed text of ADR 0029 word for word, and it needs the reviewer
* Gate decisions still open and without text: the note for a very low kcal target (threshold and text), whether water needs its own hide flag, and whether macros are hidden by default (today a No to calories also hides them)
* A test (`apps/web/src/i18n/nutrition-copy.test.ts`) looks for forbidden words in every key. It helps and does not replace this review. Another test requires that every new key appears in this list

## Decision recorded in this PR / Decision registrada en este PR

* ES: el registro NO suma gramos ni mililitros de comida (decision de seguridad del jefe tecnico, aceptada para el dueno). Se quitaron las claves `Nutrition.totals.grams` y `Nutrition.totals.ml`. Solo hay sumas de kcal y macros cuando son visibles, y el agua aparte
* EN: the log does NOT add up grams or milliliters of food (safety decision of the tech lead, accepted for the owner). The keys `Nutrition.totals.grams` and `Nutrition.totals.ml` were removed. There are only kcal and macro sums when visible, and the water on its own

## Open gates

| Gate | State | Where it would show |
| --- | --- | --- |
| Low target note | Slot built and hidden behind `LOW_TARGET_NOTE_ENABLED` and `LOW_TARGET_KCAL_THRESHOLD` in `packages/shared/src/nutrition.ts`. No threshold and no text on purpose | Under the targets form |
| Water hide flag | Not built. Water has no flag, as ADR 0029 says | My account |
| Macros hidden by default | Today a No to calories at activation also hides the macros, each can be changed on its own afterwards. The reviewer decides if that stays | Welcome screen |
| Release switch | The whole feature is behind the server variable `NUTRITION_ENABLED` (off unless it is exactly `true`) until this review is signed off | Everywhere |

## Strings

| Key | es | en | Why it needs review |
| --- | --- | --- | --- |
| `Nutrition.title` | Nutrición | Nutrition | Welcome screen: must not promise results or push use, and must say only what is true today |
| `Nutrition.welcomeIntro` | Un espacio opcional de nutrición. Está apagado hasta que tú lo enciendas. | An optional nutrition space. It is off until you turn it on. | Welcome screen: must not promise results or push use, and must say only what is true today |
| `Nutrition.welcomeSavedTitle` | Qué se guarda | What is saved | Welcome screen: must not promise results or push use, and must say only what is true today |
| `Nutrition.welcomeSaved.notes` | Lo que tú escribes en este espacio, nada más. | What you write in this space, nothing else. | Welcome screen: must not promise results or push use, and must say only what is true today |
| `Nutrition.welcomeSaved.targets` | Objetivos de referencia, solo si tú los escribes. | Reference targets, only if you write them. | Welcome screen: must not promise results or push use, and must say only what is true today |
| `Nutrition.whoSeesTitle` | Quién lo ve | Who sees it | Welcome screen: must not promise results or push use, and must say only what is true today |
| `Nutrition.whoSees` | Solo tú. Tu entrenador no ve nada de esto, ni siquiera si lo usas. No hay recordatorios ni avisos. | Only you. Your coach sees nothing of this, even if you use it. There are no reminders or notices. | Welcome screen: must not promise results or push use, and must say only what is true today |
| `Nutrition.doesNotTitle` | Qué no hace | What it does not do | Welcome screen: must not promise results or push use, and must say only what is true today |
| `Nutrition.doesNot` | No calcula cuánto comer ni sugiere cantidades. Los números que veas son los que tú escribas. | It does not calculate how much to eat or suggest amounts. The numbers you see are the ones you write. | Welcome screen: must not promise results or push use, and must say only what is true today |
| `Nutrition.noteTitle` | Una nota | A note | Welcome screen: must not promise results or push use, and must say only what is true today |
| `Nutrition.professionalNotice` | Este espacio es solo para anotar lo que comes. No da consejos ni evalúa tu alimentación. Si comer o el peso te generan angustia, o si necesitas un plan de alimentación, habla con un profesional de la salud. | This space is only for noting what you eat. It gives no advice and does not judge your eating. If food or weight causes you distress, or if you need an eating plan, talk to a health professional. | PROPOSAL from ADR 0029, copied word for word. The only advice in the feature: tone and referral |
| `Nutrition.decideTitle` | Si decides usarlo | If you decide to use it | Welcome screen: must not promise results or push use, and must say only what is true today |
| `Nutrition.decideBody` | Puedes apagarlo cuando quieras en Mi cuenta. Tus datos se conservan. También podrás ocultar calorías y macros. | You can turn it off whenever you like in My account. Your data is kept. You will also be able to hide calories and macros. | Welcome screen: must not promise results or push use, and must say only what is true today |
| `Nutrition.caloriesQuestion` | ¿Quieres ver calorías? | Do you want to see calories? | The question about calories must read as a normal choice, with No as the default. A No also hides the macros |
| `Nutrition.caloriesNo` | No, sin calorías | No, without calories | The question about calories must read as a normal choice, with No as the default. A No also hides the macros |
| `Nutrition.caloriesYes` | Sí, mostrar calorías | Yes, show calories | The question about calories must read as a normal choice, with No as the default. A No also hides the macros |
| `Nutrition.caloriesQuestionHelp` | Si dices que no, tampoco se muestran los macronutrientes. Puedes cambiar cada uno por separado cuando quieras en Mi cuenta. | If you say no, macronutrients are not shown either. You can change each one on its own whenever you like in My account. | The question about calories must read as a normal choice, with No as the default. A No also hides the macros |
| `Nutrition.turnOn` | Activar nutrición | Turn on nutrition | Turning on and off: must not frame turning off as giving up, must say data is kept |
| `Nutrition.privacyLink` | Leer el aviso de privacidad | Read the privacy notice | Navigation and confirmations: neutral, shown in plain ink with no check mark |
| `Nutrition.activated` | Nutrición activada. Puedes apagarla cuando quieras en Mi cuenta. | Nutrition is on. You can turn it off whenever you like in My account. | Turning on and off: must not frame turning off as giving up, must say data is kept |
| `Nutrition.unreadableTitle` | No pudimos leer tus preferencias | We could not read your preferences | Safe state: must not alarm and must claim nothing that was not checked |
| `Nutrition.unreadableBody` | Mientras tanto no se muestra nada de nutrición, ni calorías ni macros. Intenta de nuevo en un momento. | Meanwhile nothing about nutrition is shown, no calories and no macros. Try again in a moment. | Safe state: must not alarm and must claim nothing that was not checked |
| `Nutrition.retry` | Intentar de nuevo | Try again | Safe state: must not alarm and must claim nothing that was not checked |
| `Nutrition.account.title` | Nutrición | Nutrition | Turning on and off: must not frame turning off as giving up, must say data is kept |
| `Nutrition.account.offBody` | Un espacio opcional de nutrición. Ahora está apagado: no aparece en la navegación y no se lee nada. | An optional nutrition space. It is off now: it does not appear in the navigation and nothing is read. | Turning on and off: must not frame turning off as giving up, must say data is kept |
| `Nutrition.account.seeHow` | Ver cómo funciona | See how it works | Turning on and off: must not frame turning off as giving up, must say data is kept |
| `Nutrition.account.unreadable` | No pudimos leer tus preferencias de nutrición. Mientras tanto no se muestra nada. Intenta de nuevo en un momento. | We could not read your nutrition preferences. Meanwhile nothing is shown. Try again in a moment. | Safe state: must not alarm and must claim nothing that was not checked |
| `Nutrition.account.turnOn` | Usar nutrición | Use nutrition | Turning on and off: must not frame turning off as giving up, must say data is kept |
| `Nutrition.account.turnOnHelp` | Apagada, la pestaña Nutrición desaparece y no se lee nada de nutrición. No se borra nada: lo que hayas guardado se conserva y reaparece si la enciendes de nuevo. | When it is off, the Nutrition tab disappears and nothing about nutrition is read. Nothing is deleted: what you saved is kept and comes back if you turn it on again. | Turning on and off: must not frame turning off as giving up, must say data is kept |
| `Nutrition.account.hideCalories` | No mostrar calorías | Do not show calories | Must read as a normal choice, not as a treatment |
| `Nutrition.account.hideMacros` | No mostrar macronutrientes | Do not show macronutrients | Must read as a normal choice, not as a treatment |
| `Nutrition.account.hideMacrosHelp` | Quita proteína, carbohidratos y grasa de las pantallas. Es independiente de las calorías. | Removes protein, carbohydrate and fat from the screens. It is independent of calories. | Must read as a normal choice, not as a treatment |
| `Nutrition.account.dataHelp` | Para descargar o borrar todo, usa Descargar o borrar mis datos, más abajo en esta página. | To download or delete everything, use Download or delete my data, further down on this page. | Turning on and off: must not frame turning off as giving up, must say data is kept |
| `Nutrition.account.save` | Guardar nutrición | Save nutrition | Turning on and off: must not frame turning off as giving up, must say data is kept |
| `Nutrition.account.saveHelp` | Este bloque se guarda por separado del perfil. | This block is saved separately from the profile. | Turning on and off: must not frame turning off as giving up, must say data is kept |
| `Nutrition.account.savedStatus` | Guardado. | Saved. | Turning on and off: must not frame turning off as giving up, must say data is kept |
| `Nutrition.sectionsLabel` | Secciones de nutrición | Nutrition sections | Navigation and confirmations: neutral, shown in plain ink with no check mark |
| `Nutrition.sections.targets` | Objetivos | Targets | Navigation and confirmations: neutral, shown in plain ink with no check mark |
| `Nutrition.targetsIntro` | Números de referencia, escritos por ti. No se comparan con nada. | Reference numbers, written by you. They are not compared with anything. | Targets screen: wording of reference, never goal, limit or verdict; a new group replaces the previous one |
| `Nutrition.newGroupTitle` | Grupo nuevo de objetivos | New group of targets | Targets screen: wording of reference, never goal, limit or verdict; a new group replaces the previous one |
| `Nutrition.newGroupHelp` | Son números de referencia que escribes tú. Todos son opcionales, pero hace falta al menos uno. | These are reference numbers that you write. All are optional, but at least one is needed. | Targets screen: wording of reference, never goal, limit or verdict; a new group replaces the previous one |
| `Nutrition.validFrom` | Aplica desde | Applies from | Targets screen: wording of reference, never goal, limit or verdict; a new group replaces the previous one |
| `Nutrition.validFromHelp` | Por defecto hoy. Aplica desde ese día en adelante y los objetivos anteriores se conservan para los días pasados. Se puede elegir hasta 366 días adelante. | Today by default. It applies from that day on, and earlier targets are kept for past days. You can pick a day up to 366 days ahead. | Targets screen: wording of reference, never goal, limit or verdict; a new group replaces the previous one |
| `Nutrition.everyDay` | Todos los días | Every day | Targets screen: wording of reference, never goal, limit or verdict; a new group replaces the previous one |
| `Nutrition.fields.kcal` | kcal | kcal | Names and units of the numbers: reference wording, never goal or limit |
| `Nutrition.fields.proteinG` | Proteína (g) | Protein (g) | Names and units of the numbers: reference wording, never goal or limit |
| `Nutrition.fields.carbsG` | Carbohidratos (g) | Carbohydrate (g) | Names and units of the numbers: reference wording, never goal or limit |
| `Nutrition.fields.fatG` | Grasa (g) | Fat (g) | Names and units of the numbers: reference wording, never goal or limit |
| `Nutrition.fields.waterMl` | Agua (ml) | Water (ml) | Names and units of the numbers: reference wording, never goal or limit |
| `Nutrition.weekdayAdjustTitle` | Ajuste para un día de la semana | Adjustment for a day of the week | Targets screen: wording of reference, never goal, limit or verdict; a new group replaces the previous one |
| `Nutrition.weekdayAdjustHelp` | Opcional. Si un día necesita otros números, añádelos aquí: ese día usa esta fila y los demás días usan la de arriba. Por ejemplo, un sábado distinto. | Optional. If a day needs other numbers, add them here: that day uses this row and the other days use the one above. For example, a different Saturday. | Targets screen: wording of reference, never goal, limit or verdict; a new group replaces the previous one |
| `Nutrition.weekdayLabel` | Día de la semana | Day of the week | Targets screen: wording of reference, never goal, limit or verdict; a new group replaces the previous one |
| `Nutrition.weekdayPlaceholder` | Elige un día | Pick a day | Targets screen: wording of reference, never goal, limit or verdict; a new group replaces the previous one |
| `Nutrition.addDay` | Añadir otro día | Add another day | Targets screen: wording of reference, never goal, limit or verdict; a new group replaces the previous one |
| `Nutrition.removeDay` | Quitar este día | Remove this day | Neutral wording for editing and removing |
| `Nutrition.replaceNote` | Un grupo nuevo reemplaza al grupo anterior por completo. Si solo tiene una fila del sábado, de lunes a viernes no hay objetivo desde esa fecha. | A new group replaces the previous group completely. If it has only a Saturday row, Monday to Friday have no target from that date. | Targets screen: wording of reference, never goal, limit or verdict; a new group replaces the previous one |
| `Nutrition.saveTargets` | Guardar objetivos | Save targets | Targets screen: wording of reference, never goal, limit or verdict; a new group replaces the previous one |
| `Nutrition.savedTitle` | Objetivos guardados | Saved targets | Targets screen: wording of reference, never goal, limit or verdict; a new group replaces the previous one |
| `Nutrition.savedHelp` | Los grupos pasados no se editan: para cambiar algo, añade un grupo nuevo. Si quitas un grupo, esos días usan el grupo anterior. | Past groups are not edited: to change something, add a new group. If you remove a group, those days use the group before it. | Targets screen: wording of reference, never goal, limit or verdict; a new group replaces the previous one |
| `Nutrition.targetEmpty` | Aún no hay objetivos guardados. | There are no saved targets yet. | Empty state: must not push to set a target |
| `Nutrition.groupFrom` | Desde el {date} | From {date} | Targets screen: wording of reference, never goal, limit or verdict; a new group replaces the previous one |
| `Nutrition.appliesToday` | Aplica hoy | Applies today | Targets screen: wording of reference, never goal, limit or verdict; a new group replaces the previous one |
| `Nutrition.edit` | Editar | Edit | Neutral wording for editing and removing |
| `Nutrition.saveEdit` | Guardar cambios | Save changes | Neutral wording for editing and removing |
| `Nutrition.cancel` | Cancelar | Cancel | Neutral wording for editing and removing |
| `Nutrition.remove` | Quitar | Remove | Neutral wording for editing and removing |
| `Nutrition.removeQuestion` | ¿Quitar esta fila de objetivos? | Remove this row of targets? | Neutral wording for editing and removing |
| `Nutrition.removeYes` | Sí, quitar | Yes, remove | Neutral wording for editing and removing |
| `Nutrition.values.kcal` | Calorías | Calories | Names and units of the numbers: reference wording, never goal or limit |
| `Nutrition.values.proteinG` | Proteína | Protein | Names and units of the numbers: reference wording, never goal or limit |
| `Nutrition.values.carbsG` | Carbohidratos | Carbohydrate | Names and units of the numbers: reference wording, never goal or limit |
| `Nutrition.values.fatG` | Grasa | Fat | Names and units of the numbers: reference wording, never goal or limit |
| `Nutrition.values.waterMl` | Agua | Water | Names and units of the numbers: reference wording, never goal or limit |
| `Nutrition.valueKcal` | {value} kcal | {value} kcal | Names and units of the numbers: reference wording, never goal or limit |
| `Nutrition.valueGrams` | {value} g | {value} g | Names and units of the numbers: reference wording, never goal or limit |
| `Nutrition.valueMl` | {value} ml | {value} ml | Names and units of the numbers: reference wording, never goal or limit |
| `Nutrition.aboutLink` | Sobre este espacio | About this space | Navigation and confirmations: neutral, shown in plain ink with no check mark |
| `Nutrition.settingsLink` | Ajustes de nutrición en Mi cuenta | Nutrition settings in My account | Navigation and confirmations: neutral, shown in plain ink with no check mark |
| `Nutrition.saved` | Objetivos guardados. | Targets saved. | Navigation and confirmations: neutral, shown in plain ink with no check mark |
| `Nutrition.removed` | Objetivo quitado. | Target removed. | Neutral wording for editing and removing |
| `Nutrition.errors.number` | Escribe un número, por ejemplo 2000. | Type a number, for example 2000. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.range` | Escribe un número mayor que 0 y de hasta {max}. | Type a number above 0 and up to {max}. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.weekday_required` | Elige un día de la semana. | Pick a day of the week. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.duplicate_weekday` | Ese día de la semana ya está en el grupo. | That day of the week is already in the group. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.date` | Elige una fecha válida. | Pick a valid date. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.date_past` | Elige hoy o una fecha posterior. | Pick today or a later date. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.date_far` | Elige una fecha de hasta 366 días desde hoy. | Pick a date up to 366 days from today. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.duplicate_group` | Ya hay un grupo que empieza ese día. Edítalo o quítalo, o elige otra fecha. | A group already starts on that day. Edit it or remove it, or pick another date. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.empty` | Escribe al menos un número. | Type at least one number. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.invalid_input` | Revisa los campos marcados. | Check the marked fields. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.limit_reached` | Llegaste al máximo de objetivos guardados. Quita alguno para añadir otro. | You reached the maximum of saved targets. Remove one to add another. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.not_editable` | Este objetivo no se puede cambiar. Añade un grupo nuevo. | This target cannot be changed. Add a new group. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.save_failed` | No se pudo guardar. Intenta de nuevo. | It could not be saved. Try again. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.unavailable` | El servicio no está disponible ahora. Intenta de nuevo en un momento. | The service is not available right now. Try again in a moment. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.consent_required` | Falta aceptar el aviso de privacidad antes de guardar. | The privacy notice needs to be accepted before saving. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.remove_failed` | No se pudo quitar. Intenta de nuevo. | It could not be removed. Try again. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.nutrition_off` | Nutrición está apagada. Puedes activarla desde Mi cuenta. | Nutrition is off. You can turn it on in My account. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.feature_off` | Esta función no está disponible por ahora. | This feature is not available for now. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.aria.savedTargets` | Objetivos guardados, del grupo más reciente al más antiguo | Saved targets, from the newest group to the oldest | Screen reader labels: the same rules apply |
| `Nutrition.aria.editRow` | Editar {row}, desde el {date} | Edit {row}, from {date} | Screen reader labels: the same rules apply |
| `Nutrition.aria.removeRow` | Quitar {row}, desde el {date} | Remove {row}, from {date} | Screen reader labels: the same rules apply |
| `Nutrition.sections.log` | Registro | Log | Section names: neutral words |
| `Nutrition.sections.foods` | Mis alimentos | My foods | Section names: neutral words |
| `Nutrition.errors.name_required` | Escribe un nombre para guardar. | Write a name to save. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.name_invalid` | Ese nombre no se puede guardar. Usa texto de una línea, de hasta 120 caracteres. | That name cannot be saved. Use one line of text, up to 120 characters. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.amount_number` | Escribe una cantidad, por ejemplo 150 o 1,5. | Write an amount, for example 150 or 1.5. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.amount_range` | Escribe una cantidad mayor que 0. Cada entrada admite hasta 5000 g o 5000 ml. | Write an amount above 0. Each entry takes up to 5000 g or 5000 ml. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.value_number` | Escribe un número, por ejemplo 120 o 4,5. | Write a number, for example 120 or 4.5. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.value_range` | Escribe un número de 0 hasta {max}. | Write a number from 0 up to {max}. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.unit` | Elige una unidad de la lista. | Choose a unit from the list. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.portion_needs_food` | Una porción necesita un alimento propio. Elige uno o usa gramos, onzas o mililitros. | A portion needs an own food. Choose one or use grams, ounces or milliliters. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.food_unit` | Con un alimento se usan gramos, onzas o una porción. Para un líquido, anótalo rápido por su nombre. | With a food you use grams, ounces or a portion. For a liquid, note it quickly by its name. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.food_missing` | Ese alimento ya no está. Elige otro. | That food is no longer there. Choose another. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.portion_missing` | Elige una porción de la lista. | Choose a portion from the list. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.meal` | Elige una toma. | Choose a meal. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.day_window` | Elige hoy o uno de los últimos 14 días. | Choose today or one of the last 14 days. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.duplicate_name` | Ya tienes un alimento con ese nombre. | You already have a food with that name. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.macro_sum` | Proteína, carbohidratos y grasa pueden sumar como máximo 105 g por cada 100 g. | Protein, carbs and fat can add up to 105 g at most per 100 g. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.portion_label` | Escribe un nombre para la porción, de hasta 60 caracteres. | Write a name for the portion, up to 60 characters. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.portion_grams` | Escribe gramos mayores que 0 y de hasta 5000. | Write grams above 0 and up to 5000. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.duplicate_portion` | Ya hay una porción con ese nombre. | There is already a portion with that name. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.portion_unknown` | No se encontró esa porción. Recarga la página. | That portion was not found. Reload the page. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.limit_log` | Llegaste al máximo de 100 entradas para este día. Quita alguna para añadir otra. | You reached the maximum of 100 entries for this day. Remove one to add another. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.limit_water` | Llegaste al máximo de 50 cantidades de agua para este día. Quita alguna para añadir otra. | You reached the maximum of 50 amounts of water for this day. Remove one to add another. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.limit_foods` | Llegaste al máximo de alimentos o de porciones. Quita alguno para añadir otro. | You reached the maximum of foods or portions. Remove one to add another. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.not_editable_entry` | Esta entrada ya no se puede editar. Puedes quitarla. | This entry can no longer be edited. You can remove it. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.not_editable_food` | Este alimento no se pudo cambiar. Recarga la página. | This food could not be changed. Reload the page. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.aria.editEntry` | Editar {name} | Edit {name} | Screen reader labels: the same rules apply |
| `Nutrition.aria.removeEntry` | Quitar {name} | Remove {name} | Screen reader labels: the same rules apply |
| `Nutrition.aria.removeWater` | Quitar {amount} de agua | Remove {amount} of water | Screen reader labels: the same rules apply |
| `Nutrition.aria.editFood` | Editar {name} | Edit {name} | Screen reader labels: the same rules apply |
| `Nutrition.aria.removeFood` | Quitar {name} | Remove {name} | Screen reader labels: the same rules apply |
| `Nutrition.aria.entriesOf` | Entradas de {meal} | Entries of {meal} | Screen reader labels: the same rules apply |
| `Nutrition.aria.foodsList` | Mis alimentos, por orden alfabético | My foods, in alphabetical order | Screen reader labels: the same rules apply |
| `Nutrition.aria.dayStrip` | Elegir un día | Choose a day | Screen reader labels: the same rules apply |
| `Nutrition.aria.dayLink` | {day} | {day} | Screen reader labels: the same rules apply |
| `Nutrition.aria.totalsList` | Totales del día | Day totals | Screen reader labels: the same rules apply |
| `Nutrition.aria.portionRow` | Porción {number} | Portion {number} | Screen reader labels: the same rules apply |
| `Nutrition.logIntro` | Anota lo que comes, cuando quieras. | Note what you eat, whenever you like. | Log screen: a day with no entry is neutral, no push to use it |
| `Nutrition.meals.breakfast` | Desayuno | Breakfast | Meal names (owner decision 9): plain words with no judgment |
| `Nutrition.meals.lunch` | Comida | Lunch | Meal names (owner decision 9): plain words with no judgment |
| `Nutrition.meals.dinner` | Cena | Dinner | Meal names (owner decision 9): plain words with no judgment |
| `Nutrition.meals.snack` | Colación | Snack | Meal names (owner decision 9): plain words with no judgment |
| `Nutrition.units.g` | g | g | Units: plain names, a liquid cup is a fixed 240 ml and a cup of a food is a portion with grams |
| `Nutrition.units.ml` | ml | ml | Units: plain names, a liquid cup is a fixed 240 ml and a cup of a food is a portion with grams |
| `Nutrition.units.oz` | oz | oz | Units: plain names, a liquid cup is a fixed 240 ml and a cup of a food is a portion with grams |
| `Nutrition.units.fl_oz` | fl oz | fl oz | Units: plain names, a liquid cup is a fixed 240 ml and a cup of a food is a portion with grams |
| `Nutrition.units.cup_liquid` | taza (líquido), 240 ml | cup (liquid), 240 ml | Units: plain names, a liquid cup is a fixed 240 ml and a cup of a food is a portion with grams |
| `Nutrition.units.portion` | porción | portion | Units: plain names, a liquid cup is a fixed 240 ml and a cup of a food is a portion with grams |
| `Nutrition.units.cup_liquid_short` | taza (líquido) | cup (liquid) | Units: plain names, a liquid cup is a fixed 240 ml and a cup of a food is a portion with grams |
| `Nutrition.log.addEntry` | Añadir entrada | Add entry | Daily log: a day with no entry is neutral, no reminder and no verdict. Read only wording outside the window of 14 days |
| `Nutrition.log.addToMeal` | Añadir a {meal} | Add to {meal} | Daily log: a day with no entry is neutral, no reminder and no verdict. Read only wording outside the window of 14 days |
| `Nutrition.log.goToToday` | Ir a hoy | Go to today | Daily log: a day with no entry is neutral, no reminder and no verdict. Read only wording outside the window of 14 days |
| `Nutrition.log.previousDay` | Día anterior | Previous day | Daily log: a day with no entry is neutral, no reminder and no verdict. Read only wording outside the window of 14 days |
| `Nutrition.log.nextDay` | Día siguiente | Next day | Daily log: a day with no entry is neutral, no reminder and no verdict. Read only wording outside the window of 14 days |
| `Nutrition.log.daysLabel` | Hoy y los 14 días anteriores | Today and the 14 days before | Daily log: a day with no entry is neutral, no reminder and no verdict. Read only wording outside the window of 14 days |
| `Nutrition.log.pickDate` | Elegir otra fecha | Choose another date | Daily log: a day with no entry is neutral, no reminder and no verdict. Read only wording outside the window of 14 days |
| `Nutrition.log.dateLabel` | Fecha | Date | Daily log: a day with no entry is neutral, no reminder and no verdict. Read only wording outside the window of 14 days |
| `Nutrition.log.dateHelp` | Se puede añadir y editar hoy y hasta 14 días atrás. Los días anteriores se ven y se pueden quitar entradas. No hay días futuros. | You can add and edit today and up to 14 days back. Earlier days can be viewed and entries removed. There are no future days. | Daily log: a day with no entry is neutral, no reminder and no verdict. Read only wording outside the window of 14 days |
| `Nutrition.log.showDay` | Ver este día | Show this day | Daily log: a day with no entry is neutral, no reminder and no verdict. Read only wording outside the window of 14 days |
| `Nutrition.log.dayRefused` | Esa fecha no es válida. Se muestra hoy. | That date is not valid. Today is shown. | Daily log: a day with no entry is neutral, no reminder and no verdict. Read only wording outside the window of 14 days |
| `Nutrition.log.emptyDay` | No hay entradas este día. | There are no entries on this day. | Daily log: a day with no entry is neutral, no reminder and no verdict. Read only wording outside the window of 14 days |
| `Nutrition.log.savedEntry` | Entrada guardada. | Entry saved. | Daily log: a day with no entry is neutral, no reminder and no verdict. Read only wording outside the window of 14 days |
| `Nutrition.log.savedWater` | Agua guardada. | Water saved. | Daily log: a day with no entry is neutral, no reminder and no verdict. Read only wording outside the window of 14 days |
| `Nutrition.log.removedEntry` | Entrada quitada. | Entry removed. | Daily log: a day with no entry is neutral, no reminder and no verdict. Read only wording outside the window of 14 days |
| `Nutrition.log.removedWater` | Agua quitada. | Water removed. | Daily log: a day with no entry is neutral, no reminder and no verdict. Read only wording outside the window of 14 days |
| `Nutrition.log.removeQuestion` | ¿Quitar esta entrada? | Remove this entry? | Daily log: a day with no entry is neutral, no reminder and no verdict. Read only wording outside the window of 14 days |
| `Nutrition.log.removeWaterQuestion` | ¿Quitar esta cantidad de agua? | Remove this amount of water? | Daily log: a day with no entry is neutral, no reminder and no verdict. Read only wording outside the window of 14 days |
| `Nutrition.log.entryWithFood` | De Mis alimentos | From My foods | Daily log: a day with no entry is neutral, no reminder and no verdict. Read only wording outside the window of 14 days |
| `Nutrition.entry.sheetTitle` | Añadir entrada | Add entry | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.editTitle` | Editar entrada | Edit entry | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.close` | Cerrar | Close | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.dayLine` | Día: {day} | Day: {day} | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.how` | Cómo anotar | How to note | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.modeQuick` | Anotar rápido | Quick note | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.modeFood` | Mis alimentos | My foods | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.meal` | Toma | Meal | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.name` | Nombre | Name | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.nameHelp` | Con el nombre basta. Cantidad y números son opcionales. | The name is enough. Amount and numbers are optional. | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.amountGroup` | Cantidad (opcional) | Amount (optional) | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.amount` | Cantidad | Amount | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.unit` | Unidad | Unit | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.unitHelp` | Una taza líquida son 240 ml. Una taza de un alimento es una porción que defines tú en Mis alimentos, con sus gramos. | A liquid cup is 240 ml. A cup of a food is a portion that you define in My foods, with its grams. | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.portionNeedsFood` | porción (necesita un alimento propio) | portion (needs an own food) | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.unavailableWithFood` | {unit} (no disponible con un alimento) | {unit} (not available with a food) | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.food` | Alimento | Food | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.foodChoose` | Elige un alimento | Choose a food | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.noFoods` | No tienes alimentos propios todavía. Créalos en Mis alimentos. | You have no own foods yet. Create them in My foods. | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.goToFoods` | Ir a Mis alimentos | Go to My foods | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.portion` | Porción | Portion | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.portionChoose` | Elige una porción | Choose a portion | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.portionHelp` | Si necesitas otra, créala en Mis alimentos. Con un alimento se usan gramos, onzas o una porción. Para un líquido, anótalo rápido por su nombre. | If you need another one, create it in My foods. With a food you use grams, ounces or a portion. For a liquid, note it quickly by its name. | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.willLog` | Se anotará {amount} = {grams} g. Los valores del alimento se copian ahora: si luego lo editas, esta entrada no cambia. | This will note {amount} = {grams} g. The values of the food are copied now: if you edit it later, this entry does not change. | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.numbers` | Números opcionales | Optional numbers | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.numbersHelp` | Escribe solo lo que quieras. Lo que dejes vacío se guarda vacío, no cuenta como cero. | Write only what you want. What you leave empty is saved empty, it does not count as zero. | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.numbersCopied` | Copiados del alimento. Puedes cambiarlos o vaciarlos; lo que escribas no se sobrescribe. | Copied from the food. You can change or empty them; what you write is not overwritten. | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.save` | Guardar entrada | Save entry | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.portionAmount` | {value} × {label} | {value} × {label} | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.typedUnit` | {value} {unit} | {value} {unit} | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.typedMeasure` | {value} × {unit} | {value} × {unit} | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.protein` | proteína {value} g | protein {value} g | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.carbs` | carbohidratos {value} g | carbs {value} g | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.entry.fat` | grasa {value} g | fat {value} g | Add and edit an entry: the name is enough, numbers are optional, copied values arrive prefilled and editable, no pressure |
| `Nutrition.water.title` | Agua | Water | Water: a plain fact with no bar, no verdict and no quick amounts. The water hide flag is a pilot gate |
| `Nutrition.water.logged` | Agua anotada | Water logged | Water: a plain fact with no bar, no verdict and no quick amounts. The water hide flag is a pilot gate |
| `Nutrition.water.add` | Añadir agua | Add water | Water: a plain fact with no bar, no verdict and no quick amounts. The water hide flag is a pilot gate |
| `Nutrition.water.empty` | No hay agua anotada este día. | There is no water noted on this day. | Water: a plain fact with no bar, no verdict and no quick amounts. The water hide flag is a pilot gate |
| `Nutrition.water.sheetTitle` | Añadir agua | Add water | Water: a plain fact with no bar, no verdict and no quick amounts. The water hide flag is a pilot gate |
| `Nutrition.water.amount` | Cantidad | Amount | Water: a plain fact with no bar, no verdict and no quick amounts. The water hide flag is a pilot gate |
| `Nutrition.water.unit` | Unidad | Unit | Water: a plain fact with no bar, no verdict and no quick amounts. The water hide flag is a pilot gate |
| `Nutrition.water.help` | Cada vez que anotas agua se guarda por separado, así puedes quitar solo esa. | Each time you note water it is saved separately, so you can remove just that one. | Water: a plain fact with no bar, no verdict and no quick amounts. The water hide flag is a pilot gate |
| `Nutrition.water.save` | Guardar agua | Save water | Water: a plain fact with no bar, no verdict and no quick amounts. The water hide flag is a pilot gate |
| `Nutrition.water.list` | Cantidades de agua anotadas | Amounts of water noted | Water: a plain fact with no bar, no verdict and no quick amounts. The water hide flag is a pilot gate |
| `Nutrition.totals.title` | Totales del día | Day totals | Totals: neutral wording, a sum of the entries that have the number, never a count or a target |
| `Nutrition.totals.help` | Solo se suman las entradas que tienen ese número. | Only the entries that have that number are added. | Totals: neutral wording, a sum of the entries that have the number, never a count or a target |
| `Nutrition.totals.kcal` | Suma de las entradas con kcal | Sum of the entries with kcal | Totals: neutral wording, a sum of the entries that have the number, never a count or a target |
| `Nutrition.totals.protein` | Suma de las entradas con proteína | Sum of the entries with protein | Totals: neutral wording, a sum of the entries that have the number, never a count or a target |
| `Nutrition.totals.carbs` | Suma de las entradas con carbohidratos | Sum of the entries with carbs | Totals: neutral wording, a sum of the entries that have the number, never a count or a target |
| `Nutrition.totals.fat` | Suma de las entradas con grasa | Sum of the entries with fat | Totals: neutral wording, a sum of the entries that have the number, never a count or a target |
| `Nutrition.foods.intro` | Tus alimentos, con los valores que tú escribes. Sin base de datos externa. | Your foods, with the values you write. No external database. | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.newFood` | Nuevo alimento | New food | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.listTitle` | Mis alimentos | My foods | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.help` | Al anotar un alimento, sus valores se copian a la entrada. Si lo editas o lo quitas después, lo ya anotado no cambia. | When you note a food, its values are copied into the entry. If you edit or remove it later, what is already noted does not change. | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.filterLabel` | Filtrar por nombre | Filter by name | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.filterHelp` | El filtro se queda en este dispositivo y no se envía a ningún lado. | The filter stays on this device and is not sent anywhere. | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.empty` | Todavía no hay alimentos propios guardados. | There are no own foods saved yet. | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.noMatch` | Ningún alimento coincide con ese nombre. | No food matches that name. | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.per100` | Por 100 g | Per 100 g | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.noValues` | Sin valores | No values | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.portions` | Porciones | Portions | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.portionItem` | {label} ({grams} g) | {label} ({grams} g) | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.removeQuestion` | ¿Quitar este alimento? Lo ya anotado no cambia. | Remove this food? What is already noted does not change. | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.saved` | Alimento guardado. | Food saved. | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.removed` | Alimento quitado. | Food removed. | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.formNew` | Nuevo alimento | New food | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.formEdit` | Editar alimento | Edit food | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.formIntro` | Todo es opcional salvo el nombre. | Everything is optional except the name. | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.name` | Nombre | Name | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.valuesTitle` | Valores por 100 g | Values per 100 g | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.valuesHelp` | Todos opcionales; lo que dejes vacío se guarda vacío. | All optional; what you leave empty is saved empty. | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.macroHelp` | Proteína, carbohidratos y grasa pueden sumar como máximo 105 g por cada 100 g. | Protein, carbs and fat can add up to 105 g at most per 100 g. | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.portionsTitle` | Porciones | Portions | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.portionsHelp` | Una porción es una medida tuya con sus gramos, por ejemplo una taza de este alimento. Hasta 20 por alimento. | A portion is a measure of yours with its grams, for example a cup of this food. Up to 20 per food. | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.portionLabel` | Nombre de la porción | Portion name | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.portionGrams` | Gramos | Grams | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.portionRemove` | Quitar porción | Remove portion | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.portionAdd` | Añadir porción | Add portion | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.save` | Guardar alimento | Save food | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.foods.backToList` | Mis alimentos | My foods | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.account.hideCaloriesHelp` | Quita todo número en kcal de las pantallas de nutrición. No se borra nada: tus valores se conservan y vuelven a verse cuando quieras. | Removes every kcal number from the nutrition screens. Nothing is deleted: your values are kept and show again whenever you like. | My account: must read as a normal choice, not as a treatment, and say that nothing is deleted and the values are kept |
| `Nutrition.log.readOnly` | Este día es de solo lectura: puedes verlo y quitar entradas. Añadir y editar está disponible hoy y en los 14 días anteriores. | This day is read only: you can view it and remove entries. Adding and editing are available today and in the 14 days before. | Daily log: a day with no entry is neutral, no reminder and no verdict. Read only wording outside the window of 14 days |
| `Nutrition.foods.nameHelp` | Hasta 120 caracteres. Solo tú lo ves. | Up to 120 characters. Only you can see it. | Own foods: values typed by the person, portions with grams, no external database, limits said in words and not as a judgment |
| `Nutrition.errors.food_restored` | No se pudo guardar. El alimento quedó como estaba. | It could not be saved. The food was left as it was. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.food_partial` | No se pudo guardar del todo y el alimento puede haber quedado a medias. Revisa su nombre, sus valores y sus porciones, y guarda de nuevo. | It could not be fully saved and the food may be half changed. Check its name, values and portions, and save again. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
| `Nutrition.errors.food_created_without_portions` | El alimento se guardó, pero sus porciones no. Ábrelo en Mis alimentos para añadirlas. | The food was saved, but its portions were not. Open it in My foods to add them. | Errors: no blame, for example a value out of range. nutrition_off and feature_off are separate from an outage |
