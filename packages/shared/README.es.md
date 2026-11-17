English: [README.md](README.md)

# @gym/shared

* Esquemas zod y lógica pura que comparten la app web y las pruebas de la base de datos
* La app web lo importa como `@gym/shared`. `@gym/db` lo usa solo en las pruebas
* Visión de la arquitectura: [docs/architecture.es.md](../../docs/architecture.es.md)

## Scripts

* Se corren dentro de `packages/shared`, o desde la raíz con `pnpm --filter @gym/shared <script>`
* `pnpm test`: corre las pruebas con Vitest
* `pnpm typecheck`: corre `tsc --noEmit`
* `pnpm lint`: corre ESLint
* `pnpm build`: compila con `tsconfig.build.json` hacia `dist/`

## Cómo se usa

* `main` y `types` apuntan a `./src/index.ts`, así que el paquete publica fuentes TypeScript
* `apps/web/next.config.mjs` lo lista en `transpilePackages`
* Todo se exporta desde `src/index.ts`. Importa desde `@gym/shared`, no desde un archivo interno
* La única dependencia es `zod`

## Qué exporta, por área

* Cuentas y acceso: `auth`, `account`, `captcha`, `roles`, `profile`, `privacy`
* Unidades y cargas: `weight`, `bar-load`, `strength`
* Programas: `program`, `program-groups`, `program-group-rounds`, `program-activation`
* Importación de rutinas: `program-import`, `program-import-parse`, `program-import-markdown`, `program-import-match`, `program-import-preview`, `program-import-example`, `program-import-prepare`
* Prescrito frente a realizado: `planned`, `snapshot`, `workout`, `workout-history`, `history`
* Check-in y cuerpo: `check-in`, `body-weight`
* Gráficas: `chart`
* Biblioteca de ejercicios: `exercise-library`, `exercise-defaults`
* Nutrición: `nutrition`, `nutrition-log`, `nutrition-menu`, `nutrition-import`, `nutrition-import-parse`, `nutrition-import-markdown`, `nutrition-import-plan`

## Reglas

* Las funciones son puras. Una búsqueda en `src` no encuentra acceso a archivos, red ni entorno
* La única lectura del reloj es el valor por defecto de `now` en `dayInTimeZone`, en `workout.ts`. Quien llama puede pasar la fecha
* Aquí no hay código de base de datos. Las reglas que aplica la base de datos se prueban en `packages/db`
* Zod se usa en los bordes, para datos que vienen de una persona, un archivo o una petición. Los demás módulos tienen funciones y tipos simples
* Los tipos salen de los esquemas con `z.infer`
* Los datos prescritos y los realizados son tipos separados, ver [docs/data-model.es.md](../../docs/data-model.es.md)
* Los límites que coinciden con una restricción de la base de datos son constantes con nombre, por ejemplo `PROGRAM_NAME_MAX`

## Pruebas

* Los archivos de prueba están junto al código, como `src/*.test.ts`
* Vitest corre `src/**/*.test.ts`, ver `vitest.config.ts`
* Las pruebas no necesitan base de datos ni red
* Una prueba de `src/privacy.test.ts` lee la variable opcional `PRIVACY_NOTICE_FINAL`, ver [docs/environments.es.md](../../docs/environments.es.md)
