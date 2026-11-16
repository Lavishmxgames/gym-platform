Espanol | [English](README.md)

# Gym Platform

Plataforma web de entrenamiento y nutricion con rutinas adaptativas.

## Que es

* Rutinas y registro de entrenos, con los datos prescritos separados de los realizados
* Biblioteca de ejercicios, historial y graficos de progreso
* Registro diario de sueno, esfuerzo y molestias
* Diario de comida y contador de calorias, planificado
* Roles desde el primer dia: usuario, entrenador y administrador
* Interfaz en espanol e ingles
* App movil con Apple Health y Health Connect en una fase posterior

## Estado

Foto del 2026-11-05, tomada de los hitos de GitHub. La fuente de verdad son los issues.

* Fase 0, definicion y configuracion: terminada, 24 issues cerrados
* Fase 1, nucleo de entrenamiento: en curso, 41 cerrados y 14 abiertos
  * Hecho: cuentas y roles, modelo de datos con seguridad por fila, biblioteca de ejercicios, programas, registro de entrenos, historial por ejercicio, check-in diario, una repeticion maxima
  * Abierto: exportar y borrar la cuenta, CAPTCHA y piloto solo por invitacion, animaciones de ejercicios, diseno movil y accesibilidad, pruebas de extremo a extremo, identidad y sistema de diseno propios
* Fase 2, nutricion: planificada, 3 abiertos
* Fase 3, IA adaptativa: planificada, 1 abierto
* Fase 4, rol de entrenador: planificada, 1 abierto
* Fase 5, movil: sin empezar
* Fase 6, producto: sin empezar

## Estructura del monorepo

* `apps/web`: la aplicacion Next.js
* `packages/db`: esquema, migraciones y politicas de acceso, ver su README
* `packages/shared`: esquemas zod y logica pura compartida entre paquetes
* `docs`: notas de funciones, de seguridad y decisiones en `docs/adr`
* Pruebas de extremo a extremo: ver [docs/e2e.md](docs/e2e.md)
* Respaldos locales cifrados: ver [docs/backups.md](docs/backups.md)

## Stack

* Next.js, React y TypeScript
* Tailwind CSS
* PostgreSQL en Supabase, con Drizzle ORM
* next-intl para espanol e ingles
* zod para validar
* pnpm workspaces y Turborepo
* Vitest para las pruebas

## Como empezar

* Requiere Node 24.x y pnpm 11.10.0
* La guia completa esta en [docs/setup.md](docs/setup.md), en espanol e ingles
* Version corta:

```
git config core.hooksPath .githooks
pnpm install
```

## Seguridad

* La seguridad por fila en la base de datos es el control de acceso real, nunca solo el middleware o un proxy
* Los datos de salud son sensibles, ningun dato personal real entra al repositorio
* El piloto es de cinco personas cercanas
* Detalles en [docs/security.md](docs/security.md)

## Contribuir y documentacion

* Flujo y reglas de escritura: [CONTRIBUTING.md](CONTRIBUTING.md), bilingue en un solo archivo
* Documentacion: [docs](docs)
* Decisiones: [docs/adr](docs/adr)
