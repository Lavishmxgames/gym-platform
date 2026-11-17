# ADR 0011: Exportar y borrar la cuenta sin llave de servicio

English: [0011-account-export-and-erasure-without-a-service-key.md](0011-account-export-and-erasure-without-a-service-key.md)

* Estado: aceptado, fusionado el 2026-11-07 (PR #103). Las preguntas abiertas para una persona, que piden un proyecto real, siguen sin confirmar, ver la sección Open questions for a human

## Resumen

* Exportar y borrar son operaciones sensibles y la llave de servicio no puede atender a una persona (ADR 0007)

## Decisión

* Funciones de base de datos que actúan solo para `auth.uid()`. `export_my_data()` permite 3 por hora y pide contraseña actual y un inicio de sesión reciente. `erase_my_account()` nunca deja cero admins. `role_audit` solo se agrega
