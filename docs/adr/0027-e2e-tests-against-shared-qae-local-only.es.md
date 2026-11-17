# ADR 0027: Pruebas de extremo a extremo contra el proyecto compartido QAE, solo en local

English: [0027-e2e-tests-against-shared-qae-local-only.md](0027-e2e-tests-against-shared-qae-local-only.md)

* Estado: aceptado, fusionado el 2026-11-14 (PR #204)

## Resumen

* La app necesita la API de Supabase, y la cadena de conexión de la base es una credencial de administrador

## Decisión

* Las pruebas corren solo contra gym-QAE y solo en la máquina de quien las lanza, sin credencial de CI. Las cuentas sintéticas llevan la marca `e2e_synthetic`
