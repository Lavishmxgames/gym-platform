# Import examples

## Resumen

* Los archivos de esta carpeta son inventados, no son datos de una persona
* Un ejercicio de tiempo o distancia debe escribir `measure` (`seconds` o `meters`) en el archivo. Si falta, el ejercicio de la biblioteca pone su medida por defecto (ADR 0028) y la vista previa lo avisa en la linea
* Un plank con `reps: 300` y sin `measure` se rechaza por el tope de 200 repeticiones: escribe `measure: seconds`
* `loadRule` funciona igual: si falta, manda el valor del ejercicio y luego total

* `nutrition-import.example.json` y `.md` son un objetivo y un menu inventados, con alimentos y numeros ficticios, ver ADR 0030

## Summary

* The files in this folder are made up, they are not data of a person
* A timed or distance exercise should state `measure` (`seconds` or `meters`) in the file. If it is missing, the library exercise supplies its default measure (ADR 0028) and the preview says so on the line
* A plank with `reps: 300` and no `measure` is refused by the ceiling of 200 reps: write `measure: seconds`
* `loadRule` works the same way: if it is missing, the exercise value is used, then total
* `nutrition-import.example.json` and `.md` are an invented target and menu with fictitious foods and numbers, see ADR 0030. They are not a recommendation and not the plan of a person

## Cuentas del ejemplo de nutricion

* Los kcal salen de valores inventados por 100 g: avena 380, yogur 60, arroz 130, guiso de lentejas 90, platano 90. Una porcion son sus gramos del archivo
* Todos los dias: desayuno avena 1,5 tazas (135 g) 513 y yogur 1 frasco (150 g) 90. Comida arroz 2 tazas (320 g) 416 y guiso 1 plato (300 g) 270. Colacion platano 2 piezas (240 g) 216 y yogur 1 frasco 90. Cena arroz 1 taza (160 g) 208 y guiso 1 plato 270
* Total de todos los dias: 603 + 686 + 306 + 478 = 2073 kcal. Objetivo: 2000 kcal. Proteina 82 g, carbohidratos 378 g, grasa 28 g, aproximados
* Sabado: la cena del sabado REEMPLAZA solo la cena de todos los dias, las otras tomas se quedan. Cena arroz 1 taza 208, yogur 1 frasco 90, platano 120 g 108 (kcal escritos), mas un texto libre sin numeros: 406. Total 513 + 90 + 416 + 270 + 216 + 90 + 406 = 2001 kcal. Objetivo: 2000 kcal. Proteina 72 g, carbohidratos 371 g, grasa 29 g, aproximados
* Cafe o te es una taza de liquido (240 ml) sin alimento, no tiene kcal. Una taza de un alimento es una porcion con gramos: `1.5 x cup` en markdown, `"unit": "portion", "portion": "cup"` en JSON
* La fecha desde la que rigen los objetivos no esta en el archivo. La persona la elige en la vista previa, en un paso aparte y apagado por defecto
* El JSON y el markdown tienen el mismo contenido. Una prueba (`packages/shared/src/nutrition-import.test.ts`) los lee, comprueba que dan el mismo documento y la misma carga para `create_meal_plan`, y una prueba de base de datos (`packages/db/src/nutrition-import-statements.test.ts`) guarda las dos y compara lo guardado

## Nutrition example arithmetic

* The kcal come from the invented per 100 g values: oatmeal 380, yogurt 60, rice 130, lentil stew 90, banana 90. A portion is its grams from the file
* Every day: breakfast oatmeal 1.5 cup (135 g) 513 and yogurt 1 jar (150 g) 90. Lunch rice 2 cups (320 g) 416 and lentil stew 1 bowl (300 g) 270. Snack banana 2 pieces (240 g) 216 and yogurt 1 jar 90. Dinner rice 1 cup (160 g) 208 and lentil stew 1 bowl 270
* Total every day: 603 + 686 + 306 + 478 = 2073 kcal. Target: 2000 kcal. Protein 82 g, carbs 378 g, fat 28 g, approximate
* Saturday: the Saturday dinner REPLACES the every-day dinner only, the other meals stay. Dinner rice 1 cup 208, yogurt 1 jar 90, banana 120 g 108 (typed kcal), plus a free text item with no numbers: 406. Total 513 + 90 + 416 + 270 + 216 + 90 + 406 = 2001 kcal. Target: 2000 kcal. Protein 72 g, carbs 371 g, fat 29 g, approximate
* Coffee or tea is a cup of liquid (240 ml) with no food, so it has no kcal. A cup of a food is a portion with grams: `1.5 x cup` in markdown, `"unit": "portion", "portion": "cup"` in JSON
* The date the targets apply from is not in the file. The person chooses it in the preview, in a separate step that is off by default
* The JSON and the markdown hold the same content. A test (`packages/shared/src/nutrition-import.test.ts`) reads both, checks that they give the same document and the same payload for `create_meal_plan`, and a database test (`packages/db/src/nutrition-import-statements.test.ts`) saves both and compares what was stored
