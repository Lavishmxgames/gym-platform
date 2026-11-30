English: [nutrition-reviewer-brief.md](nutrition-reviewer-brief.md)

# Guía breve para la persona revisora de salud

* Esta página es la entrada corta para la persona que revisa el texto de nutrición antes del piloto
* La regla era que nada de nutrición llega a las cinco personas del piloto hasta que esta revisión esté firmada, ver [release-switch.es.md](release-switch.es.md) y la issue 221
* La persona dueña aprobó el diseño el 2026-11-27. Esa aprobación no reemplaza esta revisión
* La persona dueña informó el 2026-11-27 que la persona revisora aprobó la primera opción de cada fila de la tabla de abajo. Esas son las decisiones ahora, ver [nutrition-design-note.es.md](nutrition-design-note.es.md)
* El 2026-11-30 la persona dueña informó que la persona revisora aprobó todos los textos, y la nutrición se encendió en Production. La persona dueña informó que tiene la aprobación por escrito, guardada en privado y no en el repositorio, y falta anotar su fecha. La revisión manual de accesibilidad no se ha hecho, issue 221

## Quién y cuánto tiempo

* Una persona con conocimiento de salud, por ejemplo una nutricionista o dietista registrada, o un profesional de la psicología que conozca los trastornos de la conducta alimentaria
* La primera lectura es el aviso y las preguntas abiertas de abajo, una sola sesión corta
* La lista completa de textos tiene unas 480 filas y lleva más tiempo. Se puede hacer por partes

## Qué es la app

* Un espacio privado para anotar lo que una persona come, con objetivos manuales opcionales como referencia
* No da consejos, no juzga, no tiene barras de progreso ni colores de elogio o de alerta
* Las calorías y los macros se pueden ocultar. La persona activa la nutrición por decisión propia y puede apagarla cuando quiera
* La persona revisora no necesita acceso a la app y no ve datos de salud reales. Todo está en los documentos de abajo

## Qué leer, en este orden

* 1. `Nutrition.professionalNotice`, el aviso de ayuda profesional. Está en [nutrition-copy-review.es.md](nutrition-copy-review.es.md), busca la clave
* 2. La sección de preguntas abiertas para la persona revisora, en el mismo archivo
* 3. Las reglas de lenguaje del [ADR 0029](adr/0029-nutrition-safety-and-language-rules.md), la sección Decision y la adenda del 2026-11-15. El texto largo del ADR está solo en inglés
* 4. La tabla de textos de [nutrition-copy-review.es.md](nutrition-copy-review.es.md), en español e inglés. El español es el idioma principal del piloto
* 5. El diseño tal como está construido: [nutrition-design-note.es.md](nutrition-design-note.es.md)

## Qué responde la persona revisora

* Para cada texto: aprobar, cambiar el texto o quitarlo
* Para cada pregunta abierta: una de las opciones de la tabla. Donde una opción es más segura, va primero. Si no, va primero lo que hace hoy la app. El orden es solo una propuesta

| Pregunta | Opciones, la más segura primero donde hay diferencia |
| --- | --- |
| Nota de kcal muy bajas, y de la vista previa de la importación | Dejarla apagada y mostrar solo el aviso de ayuda profesional. O fijar un umbral y un texto neutro, sin bloquear ni ajustar nada |
| Ocultar el agua con su propia opción | Agregar la opción, visible por defecto. O dejar el agua siempre visible |
| Macros ocultos por defecto | Calorías y macros ocultos hasta que la persona elija ver cada uno. O mantener la regla de hoy |
| Filas de la importación con todos los números ocultos | Exigir que la fila se muestre antes de poder usarla. O permitirla con un aviso. O permitirla |
| Menú con fecha futura | Agregar una frase que diga que el menú anterior termina de inmediato. O dejarlo así |
| Menú del día con calorías y macros ocultos | Ocultarlo por completo. O mostrar nombres y cantidades como hoy |
| Nota de que apagar la nutrición conserva lo guardado | Aprobar el texto. O cambiarlo |
| Página de datos guardados con la nutrición apagada | Mantener la lista de nombres y fechas. O mostrarla de otra forma |

## Cómo se registra la respuesta

* La persona revisora envía las respuestas a la persona dueña en cualquier forma: una copia marcada del documento, un mensaje o una llamada corta
* La persona dueña anota la revisión en la bitácora del proyecto en Notion y en el pull request que aplica los cambios
* Los agentes aplican los cambios de texto y las decisiones en un pull request, con pruebas
* Solo después la persona dueña decide sobre el interruptor de lanzamiento, ver [release-switch.es.md](release-switch.es.md) y la issue 221

## Límites

* Las pruebas buscan palabras prohibidas y exigen que cada texto esté listado aquí. Ayudan y no reemplazan esta revisión
* La accesibilidad con lector de pantalla, teclado y contraste aún no se revisó a mano. Es una tarea aparte de la persona dueña
