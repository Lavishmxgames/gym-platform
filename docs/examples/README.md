# Import examples

## Resumen

* Los archivos de esta carpeta son inventados, no son datos de una persona
* Un ejercicio de tiempo o distancia debe escribir `measure` (`seconds` o `meters`) en el archivo. Si falta, el ejercicio de la biblioteca pone su medida por defecto (ADR 0028) y la vista previa lo avisa en la linea
* Un plank con `reps: 300` y sin `measure` se rechaza por el tope de 200 repeticiones: escribe `measure: seconds`
* `loadRule` funciona igual: si falta, manda el valor del ejercicio y luego total

## Summary

* The files in this folder are made up, they are not data of a person
* A timed or distance exercise should state `measure` (`seconds` or `meters`) in the file. If it is missing, the library exercise supplies its default measure (ADR 0028) and the preview says so on the line
* A plank with `reps: 300` and no `measure` is refused by the ceiling of 200 reps: write `measure: seconds`
* `loadRule` works the same way: if it is missing, the exercise value is used, then total
