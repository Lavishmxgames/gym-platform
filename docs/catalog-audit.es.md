English: [catalog-audit.md](catalog-audit.md)

# Auditoría del catálogo en las bases reales

* Un archivo SQL de solo lectura que la persona dueña ejecuta en gym-QAE y después en gym-dev. Issue 151, parte del issue 63
* Archivo: [packages/db/scripts/audit-catalog.sql](../packages/db/scripts/audit-catalog.sql). Prueba: `packages/db/src/catalog-audit.test.ts`
* Revisa controles: permisos, seguridad por filas, vistas, funciones definer, propietarios y roles
* Relacionado: [security.es.md](security.es.md), [migrations.es.md](migrations.es.md), [environments.es.md](environments.es.md), [adr/0045-do-not-force-row-level-security.es.md](adr/0045-do-not-force-row-level-security.es.md)

## 1. Por qué el shim no basta

* Las pruebas unitarias corren en PGlite con un sustituto pequeño de Supabase (`packages/db/src/testing/pglite.ts`)
* El sustituto no tiene los permisos por defecto de los roles de administración de Supabase, ni `service_role`, y tiene una versión mínima de `public.rls_auto_enable`
* Por eso una prueba en verde demuestra nuestras migraciones, no el estado del proyecto real
* El catálogo real puede ser distinto por algo que añadió el panel, una extensión o un cambio manual antiguo
* Este archivo hace al catálogo real las mismas preguntas que las pruebas hacen al shim

## 2. Qué hace y qué no hace

* Una transacción abierta con `BEGIN READ ONLY` y terminada siempre con `ROLLBACK`. Esa es la protección. Un `SET LOCAL default_transaction_read_only` la repite y no añade nada
* Un solo `SELECT` sobre `pg_catalog`. Nunca lee una tabla de la aplicación
* La prueba revisa el texto. Quita comentarios y cadenas, permite solo funciones de lectura del catálogo y solo fuentes de `pg_catalog`, y fija la lista exacta de sentencias
* Una fila por comprobación: `check_id`, `status` y `detail`. El estado es `pass`, `fail` o `info`
* El detalle es siempre una línea. Lleva cuentas y nombres de objetos, como máximo 10 nombres, nunca datos de filas. Una barra vertical o un carácter de control en un nombre se muestra como `?`
* Los esquemas que Supabase crea y administra (`auth`, `storage`, `realtime`, `extensions` y parecidos) solo se informan. Nuestros esquemas y cualquier otro sí se juzgan

## 3. Las comprobaciones

* Lee primero `a0_scope_floor`. En una base equivocada, vacía o sin migrar, todas las demás pasan porque no hay nada que juzgar. Si `a0_scope_floor` falla, detente y revisa la cadena de conexión

| check_id | Qué comprueba |
| --- | --- |
| `a0_scope_floor` | La base tiene más de 30 tablas nuestras y más de 20 funciones definer nuestras, los mínimos de cordura de `rls-audit.test.ts` |
| `a_default_privileges` | Los permisos por defecto, en cualquier esquema que Supabase no administre o globales, no dan nada a `anon`, `authenticated` ni PUBLIC. Mira los roles que hoy son dueños de nuestros objetos |
| `b_anon_relations` | `anon` no tiene ninguno de los siete permisos (SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER) en una tabla, vista, vista materializada, tabla foránea o partición. Cuenta lo que llega por PUBLIC, por roles y por herencia |
| `b2_anon_sequences` | `anon` no tiene permisos sobre una secuencia |
| `b3_anon_schema_rights` | `anon` no tiene `CREATE` en ningún esquema ni `USAGE` en `app` |
| `c_anon_columns` | `anon` no tiene permisos de columna, ni por un permiso de columna ni por uno de tabla |
| `d_rls_enabled` | La seguridad por filas está activa en cada tabla de `public` y `app` |
| `e_rls_not_forced` | `FORCE ROW LEVEL SECURITY` está apagado en cada tabla. Sigue el ADR 0045. Si esa decisión cambia, esta comprobación y el ADR cambian juntos |
| `f_policy_present` | Cada tabla tiene una política, salvo `auth_attempts`, `auth_throttle`, `write_throttle`, `known_devices` y `device_secrets`, la lista de `rls-audit.test.ts` |
| `g_no_open_policy` | Ninguna política permisiva con `true` o `1 = 1` para `authenticated`, `anon` o PUBLIC. Ver los límites en la sección 7 |
| `h_views_invoker` | Una vista es `security_invoker`, o `anon` y `authenticated` no tienen permisos sobre ella, ni en la vista ni en una columna. Una vista materializada no tiene esa opción, así que no debe tener permisos |
| `i1_definer_search_path` | Toda función `SECURITY DEFINER` tiene `search_path` vacío. El ayudante de Supabase `public.rls_auto_enable` se lee en `i_info_rls_auto_enable` |
| `i2_definer_anon_execute` | `anon` no ejecuta ninguna función definer, salvo `check_auth_throttle` y `record_auth_failure`, que corren antes de iniciar sesión (ADR 0044) |
| `i3_definer_public_execute` | PUBLIC no ejecuta ninguna función definer. Una lista de acceso vacía significa que PUBLIC puede ejecutarla |
| `j1_owner_not_api_role` | Ninguna tabla ni función definer nuestra pertenece a `anon`, `authenticated` o `service_role` |
| `j2_single_owner` | Todas tienen un solo propietario |
| `k_api_roles_no_bypass` | `anon` y `authenticated` existen, y ellos y `authenticator`, cuando existe, no tienen `SUPERUSER` ni `BYPASSRLS` |

* Filas informativas, para que las leas y para el registro, no se juzgan:
  * `a_info_other_role_defaults`: permisos por defecto de otros roles, como el rol de administración de Supabase. No tocan nuestros objetos
  * `b_info_managed_schemas`: cuántas relaciones de cada esquema de Supabase puede usar `anon`. Esos esquemas no deben estar expuestos, ver la sección 6
  * `i_info_definer_inventory`: funciones definer por esquema con sus propietarios
  * `i_info_rls_auto_enable`: propietario, tipo de seguridad, `search_path`, lenguaje, tipo devuelto, disparadores de evento, si el cuerpo tiene la forma del ayudante de disparador de evento, largo y hash del cuerpo y los primeros 80 caracteres del código. El código no es dato. Si la función ya no existe, la fila dice `NOT FOUND`
  * `k_info_privileged_roles`: `SUPERUSER` y `BYPASSRLS` de `postgres` y `service_role`. `BYPASSRLS` en ellos es normal en Supabase
  * `l_info_exposed_schemas_dashboard`: recordatorio de la revisión manual de la sección 6
  * `l_info_exposed_schemas_setting`: el ajuste `pgrst.db_schemas` de un rol, cuando el catálogo lo tiene
  * `z_info_scope`: cuánto vio la ejecución, para confirmar que leyó la base que querías

## 4. Paso a paso para la persona dueña

* Hazlo primero en gym-QAE y después en gym-dev. Usa tu propia terminal y nunca pegues la cadena de conexión en ningún sitio
* Necesitas `psql` instalado. El archivo `packages/db/.env.qae.local` (o `.env.dev.local`) debe tener `DATABASE_URL`, la cadena del Session pooler, puerto 5432. Ver [environments.es.md](environments.es.md)
* La cadena se pasa a `psql` como argumento, así que otras personas usuarias del mismo computador podrían verla en la lista de procesos mientras corre. Ejecútalo en tu propio equipo
* Antes de ejecutar `psql`, desde la raíz del repositorio, verifica el servidor: `export PGSSLMODE=verify-full PGSSLROOTCERT="$PWD/packages/db/certs/supabase-prod-ca-2021.crt"`
* Nunca envíes la salida a un archivo dentro del repositorio

1. Abre una terminal en la carpeta del repositorio
   * Camino corto: `pnpm --filter @gym/db db:audit:qae` (luego `db:audit:dev`). Ejecuta el mismo SELECT dentro de una transacción de solo lectura que se revierte, y añade dos comprobaciones: `m_migrations_applied`, que falla si una migración del repositorio no está aplicada, y `n_storage_buckets_private`, que falla si un bucket de Supabase Storage es público o si `storage.objects` tiene una política (ADR 0039). Imprime `check_id|status` y sale con 1 si algo falla. Añade `-- --detail` para ver la columna de detalle solo en tu pantalla. No necesita `psql`. Los pasos siguientes ejecutan a mano solo el archivo SQL: las comprobaciones `m_` y `n_` corren solo con `db:audit`
2. Ejecútalo en gym-QAE. Node lee el archivo como ajustes simples y no lo ejecuta como código de la terminal, así que prefiere este:
   * `node --env-file=packages/db/.env.qae.local -e "process.exit(require('node:child_process').spawnSync('psql',[process.env.DATABASE_URL,'-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-f','packages/db/scripts/audit-catalog.sql'],{env:{...process.env,PGSSLMODE:'verify-full',PGSSLROOTCERT:'packages/db/certs/supabase-prod-ca-2021.crt'},stdio:'inherit'}).status ?? 1)" | cut -d'|' -f1,2`
3. O con la terminal. Los paréntesis evitan que `DATABASE_URL` quede en tu sesión al terminar. Esto ejecuta el archivo como código de la terminal, así que úsalo solo con un archivo que escribiste tú:
   * `( set -a; . packages/db/.env.qae.local; export PGSSLMODE=verify-full PGSSLROOTCERT="$PWD/packages/db/certs/supabase-prod-ca-2021.crt"; psql "$DATABASE_URL" -X -q -A -t -v ON_ERROR_STOP=1 -f packages/db/scripts/audit-catalog.sql | cut -d'|' -f1,2 )`
4. Verás una línea por comprobación con la forma `check_id|status` (25 hoy). El `cut` oculta la columna de detalle. No se escribe nada en la base
5. Para contar solo los fallos, cambia `| cut -d'|' -f1,2` por `| grep -c '|fail|'` al final del mismo comando. Imprime un número y ningún detalle. Debe ser 0
6. Lee la primera línea, `a0_scope_floor`, antes que nada
7. Repite con `packages/db/.env.dev.local` para gym-dev
8. Haz la revisión manual de la sección 6

* Usa la cadena del Session pooler. El Transaction pooler (puerto 6543) puede rechazar los ajustes de sesión
* Protección extra opcional: pon `PGOPTIONS='-c default_transaction_read_only=on'` antes del comando. El pooler puede rechazarlo. Si lo rechaza, ejecútalo sin eso, la transacción es de solo lectura igualmente
* No lo ejecutes con una conexión que no sea gym-QAE o gym-dev
* Si `psql` se detiene con un error de permisos, di solo eso en el issue. Leer el catálogo no necesita un rol especial
* Para leer tú las filas `info`, ejecútalo sin `cut` y mira solo la pantalla. No las copies a ningún sitio público

## 5. Cómo informar

* En el issue #151 escribe solo `pass` o `fail` por `check_id` y la fecha. Los totales de aciertos y fallos están bien
* Nunca pegues la columna `detail`, una cadena de conexión, un nombre de una fila que falla ni una captura de la salida
* Las filas `info` no se informan en el issue. Léelas tú. Su resumen va al boletín de Notion, que sigue en manos de la persona dueña
* Si todas pasan, dilo y el issue se puede cerrar cuando estén hechas la revisión del panel y la nota del boletín

### Si una comprobación falla

* No la describas en el issue, en un pull request ni en un comentario
* Usa el canal privado de [SECURITY.es.md](../SECURITY.es.md) y adjunta ahí las líneas de las comprobaciones que fallan
* En el issue di solo que existe un hallazgo privado
* Después se corrige con una migración por el flujo de [migrations.es.md](migrations.es.md): ensayo en gym-QAE y luego gym-dev

## 6. Revisión manual: esquemas expuestos

* Los esquemas que expone la API de datos de Supabase son un ajuste del panel. SQL no lo puede demostrar
* En el panel de Supabase de cada proyecto abre los ajustes de la API y lee "Exposed schemas"
* Esperado: solo `public`. `app` no está expuesto
* El valor por defecto de Supabase también puede listar `graphql_public`. La persona dueña decide si lo acepta o lo quita, y anota la decisión con la fecha
* La fila `l_info_exposed_schemas_setting` puede mostrar un valor de `pgrst.db_schemas`. Si lo muestra, debe coincidir con el panel
* El registro de esta revisión (proyecto, fecha, esquemas leídos, decisión) va en el issue #151 y en el boletín de Notion, no en este archivo

## 7. Límites

* Lee el catálogo tal como está en ese momento. Vuelve a ejecutarlo tras una migración que cambie permisos, políticas, vistas o funciones
* Lo que puede hacer `authenticated` no se juzga. Tiene permisos de tabla, columna y función por diseño, y la seguridad por filas es lo que los limita. El issue #151 lista esos permisos, y este archivo aún no los cubre. Las pruebas de políticas (`rls-matrix.test.ts`) cubren lo que cada rol puede leer y escribir en las tablas de datos de salud
* La comprobación `a_default_privileges` cubre los roles que hoy son dueños de nuestros objetos. Si un rol nuevo empieza a crear objetos, hay que revisarla
* La comprobación `g_no_open_policy` solo ve `true` y `1 = 1` literales. No ve `2 > 1`, `auth.uid() IS NOT NULL`, `true OR x` ni una función que devuelva true, que es la forma abierta más probable. La prueba fija estas cuatro como límites conocidos, y `rls-matrix.test.ts` lee lo que cada política deja leer a cada actor en las tablas de datos de salud
* La comprobación `h_views_invoker` lee el texto guardado de la opción `security_invoker`. Cuenta `true`, `yes`, `on` y `1`. PostgreSQL también acepta formas cortas como `t`. Una vista guardada con una de ellas falla por el lado seguro
* La comprobación `e_rls_not_forced` sigue el ADR 0045
* Un esquema de Supabase solo se informa. La lista por defecto de esos esquemas está en el archivo SQL
* La migración 0001 revoca permisos de ejecución por defecto sobre funciones en `public`, y eso no tiene efecto sobre PUBLIC: un permiso por defecto limitado a un esquema no puede quitar el valor por defecto de PostgreSQL que da el derecho de ejecutar a PUBLIC. Una función nueva conserva ese derecho hasta que una migración lo revoque. Las comprobaciones `i2_definer_anon_execute` e `i3_definer_public_execute`, y las pruebas por función de `function-grants.test.ts`, lo cubren
* Las listas de excepciones permitidas repiten las de `rls-audit.test.ts`, y `definer-scope.test.ts` para las dos funciones que corren antes de iniciar sesión. La prueba falla cuando difieren
* El shim difiere de Supabase en `public.rls_auto_enable`: una versión mínima en SQL en el shim, una función de disparador de evento en Supabase. La fila `i_info_rls_auto_enable` muestra la real
