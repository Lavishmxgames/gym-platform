# ADR 0017: Preference to hide the weight, and free text in the finished workout copy

Español: [0017-hide-weight-preference-and-finished-workout-text.es.md](0017-hide-weight-preference-and-finished-workout-text.es.md)

* Status: accepted, merged on 2026-11-09 (PR #150)
* Date: 2026-11-09

## Resumen

* Cada persona puede elegir no ver su peso. Es una preferencia del perfil (`profiles.hide_weight`, booleana, no nula, falso por defecto) que cambia solo lo que se muestra. Los pesos guardados no se tocan, se exportan y se borran con la cuenta como siempre
* Con la preferencia activa el panel no muestra el valor del peso, ni la grafica de 90 dias, ni la tarjeta del aviso semanal, y ni siquiera lee los pesos. El check-in no recuerda el peso y el formulario del peso queda opcional y plegado
* La regla del peso no cambia: solo valor y fecha, sin flechas, sin comparaciones y sin colores de juicio (ADR 0014, "Dashboard key data")
* La copia de la prescripcion que se guarda al terminar un entrenamiento (`workout_log_prescriptions`) conserva tambien `prescription_text`, `unit_text`, `equipment` y `bar_kg` de la migracion 0027. Asi una linea de texto libre ("10 min de bici suave") sigue mostrando su prescripcion en un entrenamiento terminado
* Dos migraciones aditivas: 0028 (preferencia) y 0029 (copia). La app anterior sigue funcionando con el esquema nuevo. Orden: migracion primero, app despues

## Context

* Issues 132 and 136. ADR 0014 left "let each person hide the weight, and its chart, from the dashboard" as a pending decision, because it needs a stored setting
* Weight is sensitive health data and for some people seeing it daily does harm. The owner decided it is a personal choice, off by default so nothing changes for the five pilot users until they choose
* Issue 142. Migration 0027 added four columns to `workout_exercises`. The copy saved at finish was written before them, so a line that only has free text showed "no prescription" once the workout was finished

## Options

* A. A boolean column on `profiles` with a column level `UPDATE` grant, the same pattern as `weight_unit` or `locale`. The app reads it and does not draw the weight
* B. A separate settings table. More moving parts for one flag, and a new table needs its own policies, export and erasure
* C. Keep it in a cookie or local storage. It would not follow the person to another device and it is not in their export

## Decision

* Option A. Migration 0028 adds `profiles.hide_weight boolean NOT NULL DEFAULT false` and `GRANT UPDATE (hide_weight) ON public.profiles TO authenticated`. The policy `profiles_update` (`id = auth.uid()`) already limits the update to the own row, so the database, and not only the app, decides who can change it. A coach with an accepted link cannot change it, an anonymous caller cannot read or write it, and `role`, `id`, `created_at` and the privacy consent keep having no grant
* It is a display preference only. It does not delete, hide at the database or stop the storage of weights: `body_metrics` keeps working, the weekly weight can still be saved from the collapsed form, and the export and the erasure of the account are unchanged (`export_my_data` builds the profile with `to_jsonb`, so the column is exported by itself, and the profile row goes by cascade). A coach with an accepted link and scope already reads the profile row, so the flag is readable by them. It holds no measure
* Dashboard: with the flag on, the page does not query `body_metrics` at all, the key data region shows two tiles instead of three, and the check-in card is drawn without the weight card. Nothing else on the dashboard carries the number
* Check-in: with the flag on the page does not read weights, passes no reminder and no last weight, and the form is a `details` closed by default whose summary says it is optional ("Anotar mi peso (opcional)"). It stays a POST form, sent from a handler after hydration
* Settings: a checkbox "No mostrar mi peso" with a help text, inside the existing settings form. It is a plain checkbox in a form that posts, 44 px target, label and help linked with `aria-describedby`, so it works without extra scripts. The redesign of the whole account screen stays in issue 136
* Migration 0029 adds `workout_log_prescriptions.prescription_text` (120), `unit_text` (120), `equipment` (80) and `bar_kg` (numeric 5,2, above 0 up to 100), all optional, with the same limits as the line. The function that copies the line is the trigger function `app.fill_log_prescription()` (the browser names the line and the database fills the rest), not `public.finish_workout(uuid)`, which only inserts the line ids and does not change. The trigger function keeps `SECURITY INVOKER`, an empty `search_path` and the grants of 0016: no `EXECUTE` for `PUBLIC`, `anon` or `authenticated`, as every trigger function (`function-grants.test.ts` requires it)
* No backfill of old copies: they stay `NULL`, which is the truth (the text was not saved then). Filling them from the live line would write today's text as if it were the prescription of that day. The audit in the header of 0029 counts how many finished workouts are in that case
* Prescribed and performed stay apart: the four columns belong to the copy of the prescription, no performed value is added, and the INSERT grant stays `(workout_log_id, workout_exercise_id)` so nobody writes them by hand
* Compatibility: the previous app never names `hide_weight` or the four columns and calls the same function, so it works on the new schema. The new app against the old schema fails to open the dashboard, the settings or a finished workout. Order: apply 0028 and 0029, rehearsed on gym-QAE first, then deploy the app

## Consequences

* Easier: a person who does not want to see their weight never meets it by accident. Finished workouts show every line as it was prescribed
* Harder: finished workouts saved before 0029 keep showing no text for a free text line. The owner can decide later whether a one time backfill is acceptable for them
* Open for the owner: whether the flag should also hide the weight from the coach view when that exists (today it only affects the screens of the person), and whether the settings should offer it with the redesign of issue 136
* Reverse this: roll the app back, then drop the column and its grant (0028) and restore the trigger body of 0017 and drop the four columns (0029). Rollback steps are in the headers of both files

## Rollback

* See the headers of migrations 0028 and 0029. Data lost on rollback: the choice of each person (0028) and the copied text of finished workouts (0029)
