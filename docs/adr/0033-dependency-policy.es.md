# ADR 0033: Política de dependencias

English: [0033-dependency-policy.md](0033-dependency-policy.md)

* Estado: aceptado, registra la política vigente el 2026-11-17. Modificado el 2026-11-19 con la espera de 7 días para los clientes de autenticación y datos, el 2026-11-25 con la revisión manual de las subidas menores y mayores de PGlite, el 2026-11-27 con el rechazo de las subidas mayores de `@types/node`, y el 2026-12-07 al subir `next-intl` a 4.16.3 como excepción de seguridad a la regla de dos semanas por GHSA-xg96-vg5r-gpm6, con los paquetes transitivos recientes revisados a mano (issue 375), y el 2026-12-24 al subir `next-intl` a 4.17.4 como excepción de seguridad por GHSA-xccw-x2vr-f6qm (rutas no normalizadas servidas por el middleware), con 7 días de publicada, con los paquetes nuevos `@eloqnt/*` (publicados por primera vez el 2026-12-08, el mismo mantenedor, sin scripts de instalación) revisados a mano

## Resumen

* Las reglas de la cadena de suministro estaban repartidas en varios archivos y el ADR 0003 quedó atrás

## Decisión

* Scripts de instalación denegados, versiones nuevas con 24 horas de espera, algunas versiones exactas, piso de Node.js 24.22.3 verificado en CI, auditoría semanal y acciones de GitHub fijadas por SHA. Los clientes de autenticación y datos (`@supabase/*`, `postgres` y `drizzle-orm`) esperan 7 días. Las subidas menores y mayores de PGlite se revisan a mano. Las subidas mayores de `@types/node` se rechazan, porque los tipos deben coincidir con Node.js 24. Reemplaza al ADR 0003
