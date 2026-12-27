English: [exercise-catalog-gaps.md](exercise-catalog-gaps.md)

# Huecos del catálogo de ejercicios

Comparación de los 195 ejercicios públicos de [exercise-catalog.es.md](exercise-catalog.es.md) con conjuntos abiertos, para el issue 192. Consultado el 2026-12-26.

Ningún dato, texto ni imagen de estas fuentes está en el repositorio. Nada de esto se importa hasta que se acepte el ADR de fuentes (issue 188).

## Fuentes

| Fuente | Tamaño | Licencia | Uso propuesto |
| --- | --- | --- | --- |
| [free-exercise-db](https://github.com/yuhonas/free-exercise-db), commit `a304abf` | 897 ejercicios | Unlicense (dominio público) en los datos. Los derechos de las imágenes no están claros | Campos sí, imágenes no |
| [wger](https://wger.de/api/v2/exerciseinfo/) | 989 registros | Por registro: CC BY SA 4 (831), CC BY SA 3 (132), CC0 (26) | Solo referencia, los registros CC0 se podrían copiar |
| [Compendium of Physical Activities 2024](https://pacompendium.com/) | Valores MET | Artículo con CC BY NC ND | Solo consulta |

## Cómo se comparó

* Solo nombres en inglés, sin distinguir mayúsculas, guiones ni plurales
* Las mismas palabras cuentan como coincidencia. Parecido significa al menos 60 por ciento de palabras en común
* Es aproximado: otra forma de escribirlo cuenta como ausente, y un nombre parecido puede ser otro movimiento

| Conjunto | Mismo nombre | Nombre parecido | No encontrado |
| --- | --- | --- | --- |
| free-exercise-db | 52 | 38 | 105 |
| wger | 72 | 44 | 79 |

## Trabajo aeróbico

| Actividad | En nuestro catálogo | Hueco |
| --- | --- | --- |
| Caminata | `walk` | Caminata inclinada en caminadora, senderismo, marcha con carga |
| Carrera | `easy-run-zone-2`, `long-run`, `recovery-run`, `tempo-run`, `fartlek`, `hill-repeats`, `interval-run-400m` | Ninguno |
| Bicicleta | `stationary-bike`, `assault-bike` | Ciclismo al aire libre |
| Natación | `swim-easy` | Ninguno por ahora, estilos y ejercicios técnicos solo si el coach los prescribe |
| Remo | `rowing-machine` | Ninguno |
| Elíptica | Nada | Elíptica |
| Otras máquinas | Nada | Escaladora, máquina de esquí |

## Por categoría

| Categoría | Nuestros | Lo que muestra la comparación |
| --- | --- | --- |
| strength | 82 | No hay ningún curl de muñeca |
| plyometric | 18 | No se propone nada |
| sprint | 22 | Casi todo son ejercicios técnicos y distancias propias, los conjuntos aportan poco |
| core | 21 | No se propone nada |
| mobility | 28 | No se propone nada |
| neck | 7 | El nuestro cubre más que los conjuntos, según los nombres |
| conditioning | 17 | Los huecos aeróbicos de arriba |

## Ejercicios propuestos

Escribimos nuestros propios nombres y descripciones en los dos idiomas. Las fuentes solo confirman que el movimiento es común.

| Slug | Categoría | Visto en | Licencia del registro visto |
| --- | --- | --- | --- |
| `elliptical` | conditioning | ambas | Unlicense, CC BY SA 4 |
| `outdoor-cycling` | conditioning | ambas | Unlicense, CC0 |
| `stair-climber` | conditioning | ambas | Unlicense, CC BY SA 4 |
| `ski-machine` | conditioning | wger | CC BY SA 4 |
| `incline-treadmill-walk` | conditioning | free-exercise-db, como caminata en caminadora | Unlicense |
| `hike` | conditioning | free-exercise-db | Unlicense |
| `loaded-march` | conditioning | free-exercise-db, como rucking | Unlicense |
| `wrist-curl` | strength | free-exercise-db | Unlicense |
| `reverse-wrist-curl` | strength | free-exercise-db | Unlicense |

## Campos propuestos

| Campo | Fuente | Nota |
| --- | --- | --- |
| Músculos secundarios | Revisión propia, con free-exercise-db como pista (625 registros los tienen) | Sus nombres de músculos hay que traducirlos a nuestros identificadores |
| Nivel | Revisión propia, con free-exercise-db como pista | Es una opinión, la app no debe presentarlo como consejo |
| Patrón de movimiento | Propio | Ninguna fuente lo tiene como tal. free-exercise-db solo tiene fuerza y mecánica |

* Cada valor importado guarda fuente, versión, licencia y fecha de consulta
* Los valores MET esperan al ADR. Además necesitarían el peso corporal, que es un dato de salud

## Siguientes pasos

* Aceptar el ADR de fuentes (issue 188)
* Abrir un issue para la migración con los ejercicios aprobados
* Decidir los campos en otro issue, porque cambian el esquema
* Las sesiones aeróbicas largas son el issue 193: cuando se escribió este informe una serie llegaba como máximo a 2000 m y 3600 segundos
