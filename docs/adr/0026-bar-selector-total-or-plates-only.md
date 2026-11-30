# ADR 0026: Bar selector, total on the bar or plates only

Español: [0026-bar-selector-total-or-plates-only.es.md](0026-bar-selector-total-or-plates-only.es.md)

* Status: accepted, merged on 2026-11-14 (PR #198)
* Amended by: the addendum below on the unit and a suggested weight (issue 338)
* Date: 2026-11-14
* Issue: 195 (split from 133 and 134, part of 84)

## Context

* Today the bar is a dropdown and the weight is always the total on the bar. A max with 20 kg of error changes every load by percent, so the total must always be clear
* In pounds the Olympic bar is 45 lb, not the 44.09 lb of converting 20 kg. The owner approved showing nominal values

## Decision

* One shared rule, `resolveBarLoad({ typed, unit, mode, barKg })`, used by `buildSetRecord`, `buildOneRepMaxRecord` and the summary
* `total`: kilograms = `toKg(typed)`, must cover the bar. `plates`: kilograms = `toKg(typed + bar in the unit)`, bar in the unit is the nominal value for the two standard bars and the exact conversion for any other
* The unit is the one of the form, not the one of the profile
* Fails closed: not a number, zero or less, above 2000 in the unit, a total above 2000 kg, a total lighter than the bar. Zero plates is refused, an empty bar is logged as a total equal to the bar
* The number is not changed when the mode changes (same idea as the unit field): the summary shows the new total at once
* Live summary: "Total 100 kg = 80 kg of plates + 20 kg of bar". The same helper that the server uses computes it (`resolveBarLoad`, `packages/shared/src/bar-load.ts`), so what is seen is what is saved
* The form already needed JavaScript (the send is protected until hydration). The radios are native and post the right `weightMode` and `barId`, only the summary is client side
* The menu of bars for sets and maxes becomes two groups of native radio buttons: "Total on the bar" or "Plates only", and the bar (No bar and the bars of the person)
* Approved pound rule: the 20 kg bar is shown as 45 lb and the 15 kg bar as 35 lb (nominal value). It is stored in kg by converting the nominal value once and rounding to 3 decimals (45 lb = 20.412 kg). Any other bar keeps its kg and is rounded only when it is shown. Nothing stored is rewritten, the history does not change
* Plates only: the number is the sum of all the plates (both sides), and the bar is added in the typed unit before converting once. The written value that is stored is the total (90 lb of plates with the 45 lb bar stores 135 lb)
* No migration and no RLS change. The server still reads the bar weight from the database, the consent is checked first, and any mode other than `total` or `plates` is rejected

## Consequences

* A set or max in pounds on a standard bar now stores the bar as 20.412 or 15.876 kg (the nominal value converted once and rounded to 3 decimals) instead of 20 or 15, the load is compared with that value. Older rows are untouched
* Bars of the database are named in English; the five system names are translated in the selector, a bar made by a person keeps its name
* The correction form of a max keeps its dropdown and the total mode, only its labels use the nominal weights
* The nominal match is by weight (20 or 15 kg), not by owner: a bar a person made with exactly 20 kg also shows as 45 lb and stores 20.412 kg when they use pounds. `BarOption` does not carry the owner, so it cannot tell them apart. This is accepted for the pilot
* Plates only with zero plates and a bar is refused with a clear message (`plates_required`): for the bare bar choose Total on the bar. A plates value so small that the total equals the bar is refused too
* The prefilled suggested weight of a prescribed line is a total. If the person switches the mode without editing the field, the number is converted (plates: suggested minus bar, total: plus bar, never below zero). A number the person typed is kept as it is
* Prescribed bar weights on program screens still use the old rounding, outside this change

## Addendum: the unit and a suggested weight (issue 338)

* Status: accepted on 2026-11-30 (PR #343), approved by the owner
* Before: a change of unit kept every number, so an untouched suggestion of 100 kg became 100 lb
* Change: while the person has not typed in the field, a change of unit converts the suggested total, to one decimal, and takes the bar out in plates only. Back in the first unit it is the same number again
* A suggestion that covered the bar is never converted to less than the bar in the new unit
* A number the person typed is never changed, by the mode, the bar or the unit
* Nothing stored changes. What is saved is still the number in view, in the unit in view
