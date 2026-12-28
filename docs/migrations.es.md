English: [migrations.md](migrations.md)

# Migraciones

* Un solo procedimiento para toda migración. Entornos: [environments.es.md](environments.es.md)
* Comandos del paquete de base de datos: [packages/db/README.md](../packages/db/README.md)
* La raíz no tiene scripts `db:`. Corre todos los comandos de esta página dentro de `packages/db`

## Reglas

* Una migración que ya se aplicó nunca se edita. Se corrige hacia adelante con una nueva
* Reversible significa que el encabezado de la migración tiene una nota de rollback en SQL. Ninguna herramienta la corre por ti. Ver los encabezados de 0040 y 0041
* Drizzle corre todas las migraciones pendientes en una sola transacción, también en una base nueva y en las pruebas con PGlite
* Por eso nunca agregues un valor de enum con `ALTER TYPE ... ADD VALUE` para usarlo en un archivo posterior. Crea lo que necesitas y úsalo en el mismo archivo. Ver el encabezado de 0038
* Un agente nunca aplica un archivo de migración. Los encabezados de 0038 a 0041 lo indican
* Toda tabla con datos personales lleva seguridad por fila y pruebas en el mismo PR

## Procedimiento

1. Genera la migración
   * Cambia `src/schema.ts` y corre `pnpm db:generate`
   * Para políticas y funciones corre `pnpm exec drizzle-kit generate --custom --name=my_change`
   * Después de generar, comprueba que su `when` en `drizzle/meta/_journal.json` sea el más reciente. Una fecha anterior se salta sin error, ver `migration-journal.test.ts`
2. Escribe el encabezado al inicio del archivo SQL. Usa los encabezados de 0040 y 0041 como modelo:
   * Por qué y qué hace la migración
   * Una auditoría para correr antes de aplicar, solo con conteos y banderas y sin datos personales
   * Una auditoría para correr después de aplicar
   * Los pasos del ensayo
   * Una nota de rollback. Si la aplicación llama a los objetos nuevos, primero se revierte la aplicación y luego se corre el SQL en una transacción
   * El orden entre el despliegue de la aplicación y la migración, cuando importa
3. Corre las pruebas: `pnpm test` dentro de `packages/db`. Aplican todas las migraciones en una transacción sobre un PostgreSQL en memoria nuevo
4. Ensaya en gym-QAE
   * gym-QAE usa el plan Free, y Supabase pausa un proyecto Free después de un tiempo sin actividad. Antes de empezar, restáuralo desde el panel de Supabase y espera a que responda
   * Mientras está en pausa la conexión puede fallar con `tenant/user ... not found`
   * Corre `pnpm db:migrate:qae`, y luego la auditoría de antes y la de después en gym-QAE
   * Usa cuentas sintéticas desechables, nunca personas reales
   * Cuando importa un candado, prueba con dos conexiones reales. PGlite tiene una sola. El encabezado de 0041 muestra dos sesiones y `packages/db/README.md` describe los scripts locales
5. Corre la auditoría de antes en gym-dev y guarda los números
6. Haz un respaldo cifrado de gym-dev antes de aplicar
   * `pnpm db:backup:dev`, y luego `pnpm db:backup:verify -- <archivo>`
   * Detalles y reglas de la frase de paso: [backups.md](backups.md)
7. Aplica a gym-dev desde una copia limpia de la rama, antes de unir el PR
   * Revisa que `git status` no muestre cambios
   * Corre `pnpm db:migrate:dev` y luego `pnpm db:audit:dev`. La comprobación `m_migrations_applied` debe pasar antes de fusionar, ver [catalog-audit.es.md](catalog-audit.es.md)
   * Hazlo antes de unir el PR cuyo código de la aplicación depende de la migración. Vercel Production despliega en cada unión a `main`, así que la migración debe existir primero
8. Verifica
   * Corre la auditoría de después en gym-dev y compárala con los números del paso 5
   * Revisa la seguridad por fila contra el proyecto real
   * Revisa que la aplicación siga funcionando con el esquema nuevo
9. Regístralo en el registro del proyecto en Notion: el número de la migración, la fecha, los números de la auditoría y la fecha del respaldo con su sha256
