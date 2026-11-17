# ADR 0026: Bar selector, total on the bar or plates only

Español: [0026-bar-selector-total-or-plates-only.es.md](0026-bar-selector-total-or-plates-only.es.md)

* Status: accepted, merged on 2026-11-14 (PR #198)
* Date: 2026-11-14
* Issue: 195 (split from 133 and 134, part of 84)

## Resumen

* El menu de barras de series y maximos pasa a dos grupos de botones (radios nativos): "Total en la barra" o "Solo discos", y la barra (Sin barra y las barras de la persona)
* Resumen en vivo: "Total 100 kg = 80 kg de discos + 20 kg de barra". Lo calcula el mismo ayudante que usa el servidor (`resolveBarLoad`, `packages/shared/src/bar-load.ts`), asi lo que se ve es lo que se guarda
* Regla de libras aprobada: la barra de 20 kg se muestra como 45 lb y la de 15 kg como 35 lb (valor nominal). Se guarda en kg convirtiendo una vez el valor nominal y redondeando a 3 decimales (45 lb = 20.412 kg). Cualquier otra barra conserva sus kg y solo se redondea al mostrar. Nada guardado se reescribe, el historial no cambia
* Solo discos: el numero es la suma de todos los discos (los dos lados) y se le suma la barra en la unidad escrita antes de convertir una sola vez. El valor escrito que se guarda es el total (90 lb de discos con la barra de 45 lb guarda 135 lb)
* Sin migracion, sin cambio de RLS. El servidor sigue leyendo el peso de la barra de la base, el consentimiento se revisa primero y cualquier modo distinto de `total` o `plates` se rechaza
* El formulario ya necesitaba JavaScript (envio protegido hasta hidratar). Los radios son nativos y publican `weightMode` y `barId` correctos; solo el resumen es de cliente

## Context

* Today the bar is a dropdown and the weight is always the total on the bar. A max with 20 kg of error changes every load by percent, so the total must always be clear
* In pounds the Olympic bar is 45 lb, not the 44.09 lb of converting 20 kg. The owner approved showing nominal values

## Decision

* One shared rule, `resolveBarLoad({ typed, unit, mode, barKg })`, used by `buildSetRecord`, `buildOneRepMaxRecord` and the summary
* `total`: kilograms = `toKg(typed)`, must cover the bar. `plates`: kilograms = `toKg(typed + bar in the unit)`, bar in the unit is the nominal value for the two standard bars and the exact conversion for any other
* The unit is the one of the form, not the one of the profile
* Fails closed: not a number, zero or less, above 2000 in the unit, a total above 2000 kg, a total lighter than the bar. Zero plates is refused, an empty bar is logged as a total equal to the bar
* The number is not changed when the mode changes (same idea as the unit field): the summary shows the new total at once

## Consequences

* A set or max in pounds on a standard bar now stores the bar as 20.412 or 15.876 kg (the nominal value converted once and rounded to 3 decimals) instead of 20 or 15, the load is compared with that value. Older rows are untouched
* Bars of the database are named in English; the five system names are translated in the selector, a bar made by a person keeps its name
* The correction form of a max keeps its dropdown and the total mode, only its labels use the nominal weights
* The nominal match is by weight (20 or 15 kg), not by owner: a bar a person made with exactly 20 kg also shows as 45 lb and stores 20.412 kg when they use pounds. `BarOption` does not carry the owner, so it cannot tell them apart. This is accepted for the pilot
* Plates only with zero plates and a bar is refused with a clear message (`plates_required`): for the bare bar choose Total on the bar. A plates value so small that the total equals the bar is refused too
* The prefilled suggested weight of a prescribed line is a total. If the person switches the mode without editing the field, the number is converted (plates: suggested minus bar, total: plus bar, never below zero). A number the person typed is kept as it is
* Prescribed bar weights on program screens still use the old rounding, outside this change
