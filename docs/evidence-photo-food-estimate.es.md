English: [evidence-photo-food-estimate.md](evidence-photo-food-estimate.md)

# Evidencia: estimar comida a partir de una foto

Paquete de evidencia del issue 212, consultado el 2026-12-26. Sirve para la decisión del issue 213. No recomienda nada a ninguna persona ni cambia ninguna regla.

El ADR 0029 prohíbe las estimaciones automáticas de nutrición. Eso sigue así hasta que un ADR nuevo diga otra cosa.

## Alcance y límites de esta revisión

* Búsquedas en PubMed, leyendo sobre todo resúmenes. Sin revisión de textos completos ni puntuación de calidad, no es una revisión sistemática
* Pocos estudios, muestras pequeñas, comidas y medidas de error distintas. Las cifras no se pueden comparar entre sí
* No se encontró ningún estudio sobre comida mexicana
* No lo ha revisado una persona profesional de la salud (issue 197)

## Respuesta corta

* Una foto puede dar una cifra aproximada. No es una medición
* En una foto, el error de energía va de 10% a 20% en un sistema ajustado a cerca de un tercio o más con modelos generales
* Las porciones grandes tienden a subestimarse
* En días completos en casa, los métodos con foto pueden perder cientos de kcal
* La persona debe confirmar y corregir el alimento y la cantidad

## Modelos de IA leyendo una foto

| Estudio | Qué se probó | Resultado |
| --- | --- | --- |
| [2025](https://doi.org/10.1016/j.cdnut.2025.107556) | 3 modelos generales, 52 fotos estándar, comida pesada | Error medio de energía 35,8% en los dos mejores, de 64% a 110% en todos los nutrientes en el tercero. Porciones grandes subestimadas |
| [2025](https://doi.org/10.3390/nu17040607) | ChatGPT 4, 114 fotos de comidas de encuestas | Identificó bien los alimentos (93%). Peso malo en porciones medianas y grandes. 13 nutrientes con más de 10% de diferencia |
| [2025](https://doi.org/10.1016/j.ajcnut.2025.10.013) | Un GPT 4o personalizado, 714 fotos de 57 adultos jóvenes en Taiwán, registros pesados | Energía dentro de 10% a 20%. Reconoció 74% de los alimentos solo con la imagen. Necesita imágenes claras y revisión experta |
| [2026](https://doi.org/10.1016/j.tjnut.2026.101786) | Modelos abiertos (Gemma 3), 510 comidas peruanas de un recetario | En el mejor caso, error medio de 108 kcal por porción y 45% de acuerdo en calorías. Autoría: no basta para apps de consumo |
| [2026](https://doi.org/10.3390/nu18122017) | 3 modelos, fotos de comida japonesa, estadounidense y envasada | Error medio de 117 kcal en el conjunto estadounidense. La instrucción y el modelo cambian el resultado. La sal sale mal |
| [2026](https://doi.org/10.3390/nu18172892) | 6 modelos, comidas japonesas y estadounidenses | La redacción de la instrucción mueve las porciones en una dirección |

Un [preprint de 2026](https://doi.org/10.64898/2026.10.21.26365949), sin revisión por pares y solo como pista: 8 modelos, error medio de 52% a 90%, las bebidas con azúcar con mucho lo peor.

## Fotos durante días completos

Aquí personas o programas estiman con fotos de la vida diaria. La referencia es el agua doblemente marcada, que mide la energía gastada.

| Estudio | Quiénes | Resultado |
| --- | --- | --- |
| [2012](https://doi.org/10.1038/oby.2011.344) | 50 adultos, analistas entrenados, 6 días | 152 kcal al día de menos, no significativo, pero la dispersión fue de 694 kcal. En un piloto previo con menos avisos, 895 kcal de menos |
| [2017](https://doi.org/10.3390/nu9030312) | 45 adultos, analistas entrenados, 7,5 días | Subregistro de 10% a 12% más allá del rango esperado |
| [2023](https://doi.org/10.3389/fnut.2023.1255499) | 30 mujeres, app con visión por computadora | 330 kcal al día de menos, y sin relación con la referencia |
| [2026](https://doi.org/10.1016/j.ajcnut.2026.101452) | Adolescentes, analistas entrenados | Bien en la cafetería, de 780 a 890 kcal al día de menos en casa. Más subestimación a mayor percentil de IMC |

## Lo que más falla

| Punto | Lo que dice la evidencia |
| --- | --- |
| Tamaño de la porción | La principal fuente de error en varios estudios, peor con porciones grandes |
| Bebidas con azúcar | Error muy alto, solo en el preprint |
| Comida regional | Poca evidencia. Perú es el único estudio latinoamericano encontrado |
| Platos mezclados, salsas, aceites | No se encontró ninguna cifra. Hay que probar con nuestras comidas |
| Comida mexicana | No se encontró ningún estudio |

## Personas en riesgo

| Estudio | Qué encontró |
| --- | --- |
| [2017](https://doi.org/10.1016/j.eatbeh.2017.02.002) | 493 estudiantes: usar contadores de calorías iba con más preocupación y restricción al comer. Es una asociación, no una causa |
| [2021](https://doi.org/10.1016/j.eatbeh.2021.101568) | 1357 adultos: quienes registraban por peso o figura decían más a menudo que la app alimentaba síntomas de trastorno alimentario |
| [2021](https://doi.org/10.1016/j.jand.2021.06.311) | Ensayo, 200 mujeres de bajo riesgo, 1 mes: no subió el riesgo |
| [2018](https://doi.org/10.1002/osp4.168) | Ensayo, 250 adultos con sobrepeso, 12 meses: no subieron los síntomas |

* Los ensayos no incluyen personas de alto riesgo, y ninguno de estos estudios probó estimaciones por foto
* Las reglas del ADR 0029 siguen siendo una base sensata: apagado por defecto, calorías ocultas si la persona quiere, sin metas, sin rachas, una línea fija que apunta a ayuda profesional

## Conjuntos de datos y modelos

| Fuente | Licencia | Uso comercial |
| --- | --- | --- |
| [Nutrition5k](https://github.com/google-research-datasets/Nutrition5k) | CC BY 4.0 | Sí, con atribución |
| [SNAPMe](https://agdatacommons.nal.usda.gov/articles/dataset/24856449) | CC BY SA 4.0 | Sí, con atribución y compartiendo igual |
| [Food-101](https://huggingface.co/datasets/ethz/food101) | Las imágenes son de sus autores, solo uso científico legítimo | No, sin permiso |
| Modelos de IA comerciales | Términos de cada proveedor | No se revisó aquí. Privacidad, conservación y costo son del issue 213 |

Ninguno de estos conjuntos se descargó al repositorio. Ninguno se hizo para comida mexicana.

## Qué significa para el diseño

Son propuestas para el issue 213, no decisiones.

* Sugerir nombres de alimentos y dejar que la persona elija la cantidad, antes de intentar adivinar la porción
* Mostrar una estimación como rango o como "aproximada", nunca como un hecho, y solo si las calorías están visibles
* No guardar nada hasta que la persona confirme
* Tomar la energía de una base de composición de alimentos (issue 191), no del modelo
* Antes de construir, probar con unas 50 comidas propias pesadas, con consentimiento, y fijar antes el error aceptable
* Una persona profesional de la salud revisa los textos y los riesgos antes del piloto
