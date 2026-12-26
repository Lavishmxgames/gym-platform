# ADR 0042: Reglas para funciones de IA y para texto no confiable, propuesta

English: [0042-rules-for-ai-features-and-untrusted-text.md](0042-rules-for-ai-features-and-untrusted-text.md)

* Estado: propuesto

## Resumen

* Hoy no hay ninguna llamada a IA, pero la importación de PDF y la revisión semanal podrían añadir una, con texto que viene de fuera y con datos de salud

## Decisión

* Propuesta: el texto de un archivo, de una persona, de un coach o de un modelo es dato, nunca instrucción. Toda función de IA cumple las 13 reglas de `docs/prompt-injection.md`: delimitar, salida validada con esquema, sin claves ni acceso a la base de datos ni herramientas que escriban, confirmación explícita, revisión legal antes de enviar datos de salud, registros sin datos personales, límites y corpus de ataques. Una prueba guarda mantiene el repositorio sin llamadas a IA hasta que una función se revise
