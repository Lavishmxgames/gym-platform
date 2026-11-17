# ADR 0031: Respaldos locales cifrados en lugar del plan Pro

English: [0031-local-encrypted-backups-instead-of-pro-plan.md](0031-local-encrypted-backups-instead-of-pro-plan.md)

* Estado: aceptado, fusionado el 2026-11-16 (PR #228)

## Resumen

* El plan Free de Supabase no ofrece respaldos descargables ni recuperación a un punto en el tiempo

## Decisión

* Por ahora no se contrata Pro. Se usa `pg_dump` en formato custom cifrado con `gpg`, sin dejar nada legible en disco y nunca dentro del repositorio. `db:backup:verify` comprueba el archivo
