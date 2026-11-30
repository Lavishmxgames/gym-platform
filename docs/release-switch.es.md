English: [release-switch.md](release-switch.md)

# Interruptor de lanzamiento de la nutrición

* El interruptor de lanzamiento es la variable de entorno `NUTRITION_ENABLED`
* Se creó para mantener apagada toda la función de nutrición hasta que la persona revisora de salud la firme. Está encendido en Production desde el 2026-11-30, ver la puerta más abajo
* Decisión: ADR 0029, adenda de la revisión del PR 220. Referencia de la función: [nutrition.es.md](nutrition.es.md)

## Qué es

* Una variable solo del servidor. Nunca es `NEXT_PUBLIC_`, así que el navegador no puede leerla ni cambiarla
* La nutrición está encendida solo cuando el valor es exactamente `true`
* Una variable que falta, un valor vacío y cualquier otro texto son apagado. El valor no se recorta y no se ignoran las mayúsculas, así que `True` y `true ` son apagado
* El valor es una bandera y no un secreto
* Estado hoy: `true` solo en Production, desde el 2026-11-30. Preview no la define, así que allí la nutrición está apagada

## Qué enciende o apaga

* Toda la función: las pantallas de nutrición, las acciones, la entrada en la navegación, el bloque en Mi cuenta y el bloque de menú en Hoy
* No borra datos. Las filas ya guardadas siguen en la base de datos
* Es independiente de la preferencia de cada persona. Con el interruptor encendido, cada persona sigue con la nutrición apagada hasta que la enciende

## Cómo lo lee el código

* Una sola función, `nutritionFeatureEnabled()` en `apps/web/src/lib/nutrition-switch.ts`. Devuelve `process.env.NUTRITION_ENABLED === "true"`
* Quienes usan la función
  * `apps/web/src/app/[locale]/app/layout.tsx`: la quinta entrada de la navegación
  * `apps/web/src/app/[locale]/app/account/page.tsx`: el bloque de nutrición en Mi cuenta
  * `apps/web/src/app/[locale]/app/page.tsx`: el bloque de menú en Hoy
  * Las páginas bajo `apps/web/src/app/[locale]/app/nutrition/`: bienvenida, objetivos, registro, alimentos (lista, nuevo, editar), menús (lista, detalle), importación y datos guardados
  * Las acciones en `apps/web/src/app/actions/`: `nutrition.ts`, `nutrition-targets.ts`, `nutrition-foods.ts`, `nutrition-log.ts`, `nutrition-menus.ts` y `nutrition-import.ts`
* Orden en cada acción: primero el consentimiento, luego el interruptor. La sesión y la preferencia van después
  * Ver "Acciones del servidor y orden de las revisiones" en [nutrition.es.md](nutrition.es.md)

## Qué ve una persona con el interruptor apagado

* No hay bloque de nutrición en Mi cuenta
* No hay entrada de nutrición en la navegación
* No hay bloque de menú en Hoy
* Toda página de nutrición responde 404 para una persona con sesión y consentimiento, también la de datos guardados
  * Una persona sin sesión va primero al inicio de sesión y una persona sin consentimiento va primero a la página de consentimiento
* Toda acción de crear, editar y activar responde `feature_off` y no toca nada en la base de datos
* Toda acción de borrar no borra nada
* La exportación de la cuenta es una función de la base de datos y no depende del interruptor

## Cómo encenderlo

1. Espera la aprobación por escrito de la persona revisora de salud, ver la puerta más abajo
2. En Vercel, agrega `NUTRITION_ENABLED` para Production con el texto exacto `true`
3. Nunca uses un nombre `NEXT_PUBLIC_`
4. Haz un despliegue nuevo. La guía operativa pide volver a desplegar
5. Inicia sesión y comprueba que Mi cuenta muestra el bloque de nutrición y que `/app/nutrition` abre
6. Para apagarlo, quita la variable y haz un despliegue nuevo

* La guía operativa está en [runbooks.es.md](runbooks.es.md), sección "Encender el interruptor de lanzamiento"
* Cada persona sigue eligiendo si usa la nutrición. La preferencia está apagada por defecto
* En local: define `NUTRITION_ENABLED=true` en `apps/web/.env.local`. La línea está en `.env.example`, comentada
* Nunca subas al repositorio el valor de un archivo `.env`

## La puerta

* La puerta es la firma de la persona revisora de salud sobre los textos, issue 221
* Los textos están en [nutrition-copy-review.es.md](nutrition-copy-review.es.md)
* Las 8 preguntas abiertas están decididas (la persona dueña informó la aprobación de la persona revisora el 2026-11-27): sin nota de kcal bajo, una bandera para ocultar el agua, macronutrientes ocultos por defecto, las filas ocultas de la importación deben verse primero, una frase para la fecha futura de un menú, y el menú del día oculto con calorías y macronutrientes ocultos
* 2026-11-30: la persona dueña informó que la persona revisora aprobó todos los textos, y el interruptor se encendió en Production antes de archivar una aprobación por escrito. Más tarde ese día la persona dueña informó que la tiene por escrito, guardada en privado y no en el repositorio. Faltan por anotar su fecha, la fecha de la revisión y el perfil de la persona revisora. La revisión manual de accesibilidad no se ha hecho, issue 221

## Plan para quitarlo

* El interruptor se quita cuando se cumple toda la lista de la issue 221, no solo la firma de los textos
* Pasos del cambio que lo quita
  1. Borrar `apps/web/src/lib/nutrition-switch.ts` y cada llamada a `nutritionFeatureEnabled()`
  2. Quitar las guardas `notFound()` de las páginas y los imports que ya no se usen
  3. Actualizar las pruebas que definen `NUTRITION_ENABLED`
  4. Quitar la variable de `.env.example`, de [environments.es.md](environments.es.md) y de la guía operativa
  5. Actualizar [nutrition.es.md](nutrition.es.md), [security.es.md](security.es.md), [threat-notes.es.md](threat-notes.es.md) y el ADR 0029
  6. Actualizar las filas de [README.es.md](README.es.md) y la sección del interruptor de [architecture.es.md](architecture.es.md)
* Después de quitarlo, la nutrición sigue apagada para cada persona hasta que la enciende
