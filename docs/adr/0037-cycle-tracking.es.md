# ADR 0037: Seguimiento opcional del ciclo menstrual con datos solo del dueño y permisos al entrenador por campo

English: [0037-cycle-tracking.md](0037-cycle-tracking.md)

* Estado: aceptado el 2026-12-09 por la persona dueña. La decisión está aceptada, la función no está abierta: sigue apagada con `CYCLE_ENABLED` hasta que una persona revise el aviso de privacidad (issue 384), un profesional de la salud revise los textos y umbrales, y se cumplan las condiciones de abajo. El 2026-12-09 hubo una primera pasada de los agentes de revisión legal y de salud y sus hallazgos están en este texto. No sustituye a una persona abogada ni a un profesional de la salud

## Resumen

* Función opcional para quien tiene ciclo menstrual, sin apps ni APIs de terceros. Es dato de salud de categoría especial (RGPD art. 9)
* El ámbito `coach_scope` es todo o nada y no sirve aquí, así que el entrenador solo lee por una función de la base que devuelve únicamente los campos que la persona concedió

## Decisión

* Apagado por defecto, se activa con un consentimiento propio y nunca se deduce del sexo ni del género. Tablas solo del dueño con RLS, sin texto libre, sin IA, sin analítica y sin avisos por correo o push
* Permisos por entrenador: campos (energía, dolor y ánimo, este último con una casilla extra apagada por defecto), con vencimiento y revocables. Nunca fechas crudas ni la fase en la v1
* La estimación es una ventana aproximada calculada en una sola función SQL y nunca se guarda. No se calculan fases lútea ni folicular, porque contar días no las ubica. Si pasan 90 días o más sin periodo, la pantalla muestra una línea para hablar con un profesional de la salud. Un interruptor neutro oculta la estimación, por ejemplo con anticonceptivos hormonales, sin guardar el motivo. Las sugerencias de rutina se calculan al abrir la sesión, solo las ve la persona y no tocan lo prescrito ni lo realizado

## Condiciones antes de abrir al piloto

* Versión nueva del aviso con una sección propia y un consentimiento aparte. Retirarlo no cierra la cuenta
* El aviso nombra la región real, los proveedores, las copias locales cifradas del ADR 0031 y que un borrado no alcanza copias antiguas
* Evaluación de impacto corta y procedimiento de brecha. Declaración de ser mayor de 18 años, y en España un menor de 14 no puede consentir solo
* Datos de ciclo y de nutrición nunca se cruzan. Función apagada con `CYCLE_ENABLED` hasta que revisen personas, no solo agentes

## Segunda revisión

* Se agregó `cycle_consent_log`: prueba mínima del consentimiento sin datos de salud, que sobrevive a la retirada
* Retirar el consentimiento borra los datos por defecto. Conservarlos sin base legal validada no se permite. Ocultar la estimación es la forma de conservar los registros
* La exportación incluye al entrenador de cada permiso y el historial del consentimiento. Una restauración nunca devuelve datos borrados o retirados
* La línea de profesional por falta de periodo sale solo a los 90 días, aunque la persona oculte la estimación. Entre 61 y 89 días solo se pide revisar las fechas
* Orden de los estados: `long_gap`, `hidden`, `late`, `wide_range`, `estimated`, `not_enough_data`
* El dolor tiene su propia constante, separada de la escala de molestia del ejercicio. La razón de salud (baja energía o trastorno alimentario) nunca se escribe en la pantalla
* Se agregaron los textos propuestos y la lista de umbrales sin fuente, que debe validar un profesional de la salud
* El registro de lecturas del entrenador es una pregunta abierta que las revisiones recomiendan fuertemente
