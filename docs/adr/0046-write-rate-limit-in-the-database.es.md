# ADR 0045: Límite de frecuencia de las escrituras, aplicado en la base de datos

English: [0045-write-rate-limit-in-the-database.md](0045-write-rate-limit-in-the-database.md)

* Estado: propuesto

## Resumen

* Quien llama a la API con una sesión podía repetir escrituras sin freno, y los topes de filas no limitan la velocidad

## Decisión

* Un contador por persona y por grupo de acciones (migración 0050) con triggers en las tablas que se escriben, que cuenta una escritura por transacción en ventanas de 10 minutos y rechaza con un código fijo (`GY429`). Cubre todas las tablas que una persona escribe, y la fila del contador es un seudónimo que se borra con la cuenta. Vale para cualquier llamada a la API, falla en cerrado y no guarda correos ni direcciones. `/api/csp-report` tiene un tope de 120 solicitudes por minuto por instancia, en memoria
