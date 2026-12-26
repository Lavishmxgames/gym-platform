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

* Una transacción de solo lectura por partida doble: `BEGIN READ ONLY` y `default_transaction_read_only = on`. Siempre termina con `ROLLBACK`
* Un solo `SELECT` sobre `pg_catalog`. Nunca lee una tabla de la aplicación
* Sin funciones que escriban, sin `INSERT`, `UPDATE`, `DELETE`, `CREATE`, `ALTER`, `DROP`, `GRANT`, `TRUNCATE` ni `COPY`. La prueba revisa el texto de cada una
* Una fila por comprobación: `check_id`, `status` y `detail`. El estado es `pass`, `fail` o `info`
* El detalle lleva cuentas y nombres de objetos, como máximo 10 nombres. Nunca datos de filas
* Los esquemas que Supabase crea y administra (`auth`, `storage`, `realtime`, `extensions` y parecidos) solo se informan. Nuestros esquemas y cualquier otro sí se juzgan

## 3. Las comprobaciones

| check_id | Qué comprueba |
| --- | --- |
| `a_default_privileges` | Los permisos por defecto de los roles que crean nuestros objetos, en `public`, `app` o globales, no dan nada a `anon`, `authenticated` ni PUBLIC |
| `b_anon_relations` | `anon` no tiene ninguno de los siete permisos (SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER) en una tabla, vista, vista materializada, tabla foránea o partición. Cuenta lo que llega por PUBLIC, por roles y por herencia |
| `c_anon_columns` | `anon` no tiene permisos de columna, ni por un permiso de columna ni por uno de tabla |
| `d_rls_enabled` | La seguridad por filas está activa en cada tabla de `public` y `app` |
| `e_rls_not_forced` | `FORCE ROW LEVEL SECURITY` está apagado en cada tabla, a propósito (ADR 0045) |
| `f_policy_present` | Cada tabla tiene una política, salvo `auth_attempts` y `auth_throttle`, la lista de `rls-audit.test.ts` |
| `g_no_open_policy` | Ninguna política permisiva con `true` o `1 = 1` para `authenticated`, `anon` o PUBLIC. Solo ve esas formas literales, `rls-matrix.test.ts` cubre lo que cada política deja leer a cada actor |
| `h_views_invoker` | Una vista es `security_invoker`, o `anon` y `authenticated` no tienen permisos sobre ella. Una vista materializada no tiene esa opción, así que no debe tener permisos |
| `i1_definer_search_path` | Toda función `SECURITY DEFINER` tiene `search_path` vacío. El ayudante de Supabase `public.rls_auto_enable` se lee en `i_info_rls_auto_enable` |
| `i2_definer_anon_execute` | `anon` no ejecuta ninguna función definer, salvo `check_auth_throttle` y `record_auth_failure`, que corren antes de iniciar sesión (ADR 0044) |
| `i3_definer_public_execute` | PUBLIC no ejecuta ninguna función definer. Una lista de acceso vacía significa que PUBLIC puede ejecutarla |
| `j1_owner_not_api_role` | Ninguna tabla ni función definer nuestra pertenece a `anon`, `authenticated` o `service_role` |
| `j2_single_owner` | Todas tienen un solo propietario |
| `k_api_roles_no_bypass` | `anon` y `authenticated` existen y no tienen `SUPERUSER` ni `BYPASSRLS` |

* Filas informativas, para que las leas y para el registro, no se juzgan:
  * `a_info_other_role_defaults`: permisos por defecto de otros roles, como el rol de administración de Supabase. No tocan nuestros objetos
  * `b_info_managed_schemas`: cuántas relaciones de cada esquema de Supabase puede usar `anon`. Esos esquemas no deben estar expuestos, ver la sección 6
  * `i_info_definer_inventory`: funciones definer por esquema con sus propietarios
  * `i_info_rls_auto_enable`: propietario, tipo de seguridad, `search_path`, lenguaje, tipo devuelto, disparadores de evento, si el cuerpo tiene la forma del ayudante de disparador de evento, largo y hash del cuerpo y los primeros 200 caracteres del código. El código no es dato
  * `k_info_privileged_roles`: `SUPERUSER` y `BYPASSRLS` de `postgres` y `service_role`. `BYPASSRLS` en ellos es normal en Supabase
  * `l_info_exposed_schemas_dashboard`: recordatorio de la revisión manual de la sección 6
  * `l_info_exposed_schemas_setting`: el ajuste `pgrst.db_schemas` de un rol, cuando el catálogo lo tiene
  * `z_info_scope`: cuánto vio la ejecución, para confirmar que leyó la base que querías

## 4. Paso a paso para la persona dueña

* Hazlo primero en gym-QAE y después en gym-dev. Usa tu propia terminal y nunca pegues la cadena de conexión en ningún sitio
* Necesitas `psql` instalado. El archivo `packages/db/.env.qae.local` (o `.env.dev.local`) debe tener `DATABASE_URL`, la cadena del Session pooler, puerto 5432. Ver [environments.es.md](environments.es.md)

1. Abre una terminal en la carpeta del repositorio
2. Ejecútalo en gym-QAE:
   * `set -a; . packages/db/.env.qae.local; set +a; psql "$DATABASE_URL" -X -q -A -t -v ON_ERROR_STOP=1 -f packages/db/scripts/audit-catalog.sql`
3. Si la terminal no puede leer el archivo (una contraseña con caracteres especiales), deja que lo lea Node:
   * `node --env-file=packages/db/.env.qae.local -e "process.exit(require('node:child_process').spawnSync('psql',[process.env.DATABASE_URL,'-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-f','packages/db/scripts/audit-catalog.sql'],{stdio:'inherit'}).status ?? 1)"`
4. Verás una línea por comprobación con la forma `check_id|status|detail`, 22 líneas. No se escribe nada en la base
5. Cuenta las líneas con `fail`. Después repite con `packages/db/.env.dev.local` para gym-dev
6. Haz la revisión manual de la sección 6

* Usa la cadena del Session pooler. El Transaction pooler (puerto 6543) puede rechazar los ajustes de sesión
* No lo ejecutes con una conexión que no sea gym-QAE o gym-dev
* Si `psql` se detiene con un error de permisos, di solo eso en el issue. Leer el catálogo no necesita un rol especial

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
* La fila `l_info_exposed_schemas_setting` puede mostrar un valor de `pgrst.db_schemas`. Si lo muestra, debe coincidir con el panel

| Proyecto | Fecha de la revisión | Esquemas expuestos leídos | Quién |
| --- | --- | --- | --- |
| gym-QAE | | | |
| gym-dev | | | |

## 7. Límites

* Lee el catálogo tal como está en ese momento. Vuelve a ejecutarlo tras una migración que cambie permisos, políticas, vistas o funciones
* La comprobación `g_no_open_policy` solo ve `true` y `1 = 1` literales. Una política como `auth.uid() IS NOT NULL` la cubre `rls-matrix.test.ts`
* Las listas de excepciones permitidas repiten las de `rls-audit.test.ts`. La prueba falla cuando difieren
* El shim difiere de Supabase en `public.rls_auto_enable`: una versión mínima en SQL en el shim, una función de disparador de evento en Supabase. La fila `i_info_rls_auto_enable` muestra la real
