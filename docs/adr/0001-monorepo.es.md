# ADR 0001: Monorepo en lugar de dos repositorios

English: [0001-monorepo.md](0001-monorepo.md)

* Estado: aceptado, fusionado el 2026-11-03 (PR #12)

## Resumen

* Web, móvil y paquetes compartidos usan los mismos tipos, esquemas y modelo de datos, y el piloto necesita iterar rápido

## Decisión

* Un monorepo con `apps/web`, `apps/mobile` (más adelante), `packages/db` y `packages/shared`, con pnpm workspaces y Turborepo
