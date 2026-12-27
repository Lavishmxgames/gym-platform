English: [README.md](README.md)

# Gym Platform

Plataforma web de entrenamiento y nutrición con rutinas adaptativas.

## Qué es

* Rutinas y registro de entrenamientos, con los datos prescritos separados de los realizados
* Biblioteca de ejercicios, historial y gráficos de progreso
* Registro diario de sueño, esfuerzo y molestias
* Diario de comida, opcional y apagado por defecto, ver [docs/nutrition.md](docs/nutrition.md)
* Roles desde el primer día: usuario, entrenador y administrador
* Interfaz en español e inglés
* App móvil con Apple Health y Health Connect en una fase posterior, sin empezar

## Estado

Los hitos de GitHub son la fuente de verdad. Muestran los issues abiertos y cerrados de cada fase.

* [Todos los hitos](https://github.com/Lavishmxgames/gym-platform/milestones)
* Fase 0, Definición
* Fase 1, Núcleo de entrenamiento
* Fase 2, Nutrición
* Fase 3, IA adaptativa
* Fase 4, Rol de entrenador
* Fase 5, Móvil
* Fase 6, Producto
* Fase 7, Ciberseguridad
* Fase 8, Equipo y agentes
* Fase 9, Seguimiento del ciclo menstrual
* Fase 10, Evidencia y datos de referencia

## Estructura del monorepo

* `apps/web`: la aplicación Next.js
* `packages/db`: esquema, migraciones y políticas de acceso, ver su README
* `packages/shared`: esquemas zod y lógica pura compartida entre paquetes
* `docs`: notas de funciones, notas de seguridad y decisiones en `docs/adr`, ver [docs/README.es.md](docs/README.es.md)
* Pruebas de extremo a extremo: ver [docs/e2e.md](docs/e2e.md)
* Respaldos locales cifrados: ver [docs/backups.md](docs/backups.md)

## Stack

* Next.js, React y TypeScript
* Tailwind CSS
* PostgreSQL en Supabase, con Drizzle ORM
* next-intl para español e inglés
* zod para validar
* pnpm workspaces y Turborepo
* Vitest para las pruebas

## Cómo empezar

* Requiere Node 24.x y pnpm 11.29.0
* Node 24 es la línea soportada. La versión mínima del parche es `MIN_NODE` en [scripts/check-node-version.mjs](scripts/check-node-version.mjs), y el CI ejecuta ese script
* La guía completa está en [docs/setup.md](docs/setup.md)
* Versión corta:

```
git config core.hooksPath .githooks
pnpm install
```

## Seguridad

* La seguridad por fila en la base de datos es el control de acceso real, nunca solo el middleware o un proxy
* Los datos de salud son sensibles, no se sube ningún dato personal real al repositorio
* El piloto tiene cinco personas cercanas
* Detalles en [docs/security.md](docs/security.md)

## Contribuir y documentación

* Flujo de trabajo y reglas de escritura: [CONTRIBUTING.es.md](CONTRIBUTING.es.md)
* Índice de la documentación: [docs/README.es.md](docs/README.es.md)
* Decisiones: [docs/adr](docs/adr)
* Cada documento se escribe en inglés, con su versión en español al lado como `NAME.es.md`
