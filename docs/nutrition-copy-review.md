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
| `Nutrition.account.hideCaloriesHelp` | Quita todo número en kcal de las pantallas de nutrición. Puedes volver a mostrarlas cuando quieras. | Removes every number in kcal from the nutrition screens. You can show them again whenever you like. | Must read as a normal choice, not as a treatment |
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
