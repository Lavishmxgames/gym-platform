# ADR 0033: Política de dependencias

English: [0033-dependency-policy.md](0033-dependency-policy.md)

* Estado: aceptado, registra la política vigente el 2026-11-17. Modificado el 2026-11-19 con la espera de 7 días para los clientes de autenticación y datos, el 2026-11-25 con la revisión manual de las subidas menores y mayores de PGlite, el 2026-11-27 con el rechazo de las subidas mayores de `@types/node`, y el 2026-12-07 al subir `next-intl` a 4.16.3 como excepción de seguridad a la regla de dos semanas por GHSA-xg96-vg5r-gpm6, con los paquetes transitivos recientes revisados a mano (issue 375), y el 2026-12-24 al subir `next-intl` a 4.17.4 como excepción de seguridad por GHSA-xccw-x2vr-f6qm (rutas no normalizadas servidas por el middleware), con 7 días de publicada, con los paquetes nuevos `@eloqnt/*` (publicados por primera vez el 2026-12-08, el mismo mantenedor, sin scripts de instalación) revisados a mano, y el 2026-12-24 al subir Next.js a ^16.5.2 (el lockfile resuelve 16.5.3) por la versión de seguridad de diciembre, bajo la misma excepción, porque 16.5.2 tenía 9 días y el rango 16.0.0 a 16.5.1 tenía cinco avisos altos y dos medios, con el paquete nuevo `@next/safe-image-optimization` (publicado por Vercel, sin scripts de instalación, binarios precompilados en paquetes opcionales) revisado a mano (issue 2), y el 2026-12-24 al subir el piso de Node.js a 24.24.0 por la versión de seguridad de diciembre (issue 24), y el 2026-12-24 al subir `next-intl` a 4.17.5 como excepción de seguridad por GHSA-j99w-3q5v-q2cw, GHSA-j58q-rphr-6j2w y GHSA-c642-j4jg-pf7h (rutas localizadas, un ajuste que no usamos), con 1 día de publicada, con las mismas dependencias que 4.17.4 y sin scripts de instalación (issue 77)

## Resumen

* Las reglas de la cadena de suministro estaban repartidas en varios archivos y el ADR 0003 quedó atrás

## Decisión

* Scripts de instalación denegados, versiones nuevas con 24 horas de espera, algunas versiones exactas, piso de Node.js 24.24.0 verificado en CI, auditoría semanal y acciones de GitHub fijadas por SHA. Los clientes de autenticación y datos (`@supabase/*`, `postgres` y `drizzle-orm`) esperan 7 días. Las subidas menores y mayores de PGlite se revisan a mano. Las subidas mayores de `@types/node` se rechazan, porque los tipos deben coincidir con Node.js 24. Reemplaza al ADR 0003
