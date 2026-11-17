# ADR 0008: Content Security Policy con un nonce por petición

English: [0008-content-security-policy-with-nonces.md](0008-content-security-policy-with-nonces.md)

* Estado: aceptado, fusionado el 2026-11-04 (PR #63). Enmendado por ADR 0020

## Resumen

* Un script inyectado podría actuar como la persona dentro de la página

## Decisión

* El proxy crea un nonce nuevo por petición y todas las páginas se renderizan por petición. La política arranca en modo solo reporte y se activa con `CSP_ENFORCE=true`
