English: [backups.md](backups.md)

# Respaldos

Decisión: ADR 0031.

## Qué es

* El plan Free de Supabase no tiene respaldos descargables ni recuperación a un punto en el tiempo (PITR). Por ahora no se paga Pro
* El respaldo es una foto cifrada de la base, hecha en tu máquina con `pg_dump` y `gpg` (AES256). Se restaura con `pg_restore`
* Nada legible toca el disco. `pg_dump` escribe a una tubería, `gpg` la cifra y escribe solo el archivo cifrado
* El script se niega a guardar dentro del repositorio o dentro de cualquier carpeta que tenga un `.git`
* Los scripts son `backup.mjs`, `verify.mjs`, `restore-check.mjs` y `backup-pipeline.mjs` en `packages/db/scripts`

## Qué contiene y qué no

* Contiene estos esquemas:
  * `app`: funciones de apoyo de las políticas
  * `public`: todas nuestras tablas, funciones, políticas de seguridad por fila y permisos
  * `auth`: usuarios, identidades y sesiones
  * `drizzle`: el registro de migraciones aplicadas
* Sin `auth`, el `user_id` de todas las filas no apuntaría a nadie
* Sin `drizzle`, un proyecto restaurado no sabría qué migraciones ya tiene
* No contiene `storage` (todavía no se guardan archivos), `realtime`, `vault`, `graphql`, `graphql_public`, extensiones ni roles
* Son piezas internas de Supabase que un proyecto nuevo ya trae, y restaurarlas encima lo rompe
* No contiene la configuración del proyecto: proveedores de Auth, plantillas de correo, SMTP, CAPTCHA, URLs de redirección ni llaves de API. Se vuelve a configurar a mano
* El script usa `--no-owner`, porque los dueños de los objetos son roles de Supabase que cambian de un proyecto a otro
* El script no usa `--no-privileges`, porque los permisos y las revocaciones de nuestras migraciones son parte del modelo de seguridad

## Cómo hacerlo

Requisitos:

* `pg_dump` y `pg_restore` 17 o más nuevos (el servidor es PostgreSQL 17), y `gpg` (viene con Git para Windows)
* Si no están en el PATH, el script busca las herramientas de PostgreSQL en `C:/Program Files/PostgreSQL/18/bin`, `C:/Program Files/PostgreSQL/17/bin` y `/usr/lib/postgresql/17/bin`
* Para `gpg` busca en `C:/Program Files/Git/usr/bin`, `C:/Program Files (x86)/GnuPG/bin` y `/usr/bin`
* Con un cliente más viejo que el servidor, `pg_dump` se niega. Actualiza el cliente, nunca al revés

Respaldar gym-dev (datos reales). Lo escribes tú en una terminal. La frase de paso se pide dos veces y no se ve al escribirla:

* `cd packages/db`
* `pnpm db:backup:dev`

Conexión:

* El script lee `DATABASE_URL` de `packages/db/.env.dev.local` (`.env.qae.local` para QAE)
* Usa el puerto 5432 (pooler de sesión o conexión directa)
* El pooler de transacciones, puerto 6543, no sirve para `pg_dump`. El script se detiene antes de conectar
* El script también rechaza una URL con parámetros de consulta, y una URL que no apunte al proyecto del destino
* La contraseña de la base llega a `pg_dump` solo por las variables `PG*` de ese proceso hijo, nunca por argumentos ni por archivo
* Los procesos hijos reciben una lista de variables de entorno permitidas, no todo el entorno

Frase de paso:

* Mínimo 12 caracteres, sin saltos de línea y sin espacios al inicio o al final. Usa una frase larga de varias palabras
* Guárdala en un gestor de contraseñas o en papel, nunca junto al archivo. Si la pierdes, el respaldo no se puede abrir
* Llega a `gpg` solo por su entrada estándar, nunca por argumentos, variables de entorno ni archivos
* `gpg` corre con `--no-symkey-cache`

Resultado:

* El script imprime solo el nombre, el tamaño en bytes y el sha256 del archivo cifrado. Anota el sha256 para detectar copias dañadas
* Escribe primero a un archivo `.partial` y lo renombra solo cuando `pg_dump` y `gpg` terminaron bien
* Un fallo o Ctrl+C borra el archivo parcial
* Después de un corte de luz puede quedar un archivo `.partial`. No es un respaldo. Nunca lo renombres ni lo uses, bórralo
* La salida de error de los procesos hijos se oculta, así que no contiene datos de la conexión
* Si el archivo de salida ya existe, el script se detiene. Espera un segundo y vuelve a correrlo

Comprobar que se puede abrir:

* Hazlo siempre después de respaldar. Un respaldo que nunca se probó no es un respaldo
* `pnpm db:backup:verify -- "$HOME/Backups/gym/gym-dev-<fecha>.dump.gpg"`
* Pide la frase de paso una vez, descifra a una tubería y corre `pg_restore --list`
* Muestra el número de entradas y los nombres de las tablas de `public`
* Falla con una frase equivocada, un archivo truncado o dañado, un archivo que `pg_restore` no puede leer, o un archivo sin tablas en `public`

Otras opciones:

* Otra carpeta: `pnpm db:backup:dev -- --out D:/Respaldos/gym`. Se rechaza una carpeta dentro del repositorio o dentro de otro repositorio git
* Ensayo contra gym-QAE (datos desechables): `pnpm db:backup:qae`
* La variable `BACKUP_TEST_PASSPHRASE_FILE` (ruta de un archivo con una frase aleatoria) existe solo para QAE y permite ensayar sin terminal
* El script de respaldo la rechaza si el destino es dev. `verify` la rechaza para archivos `gym-dev-...`. Borra ese archivo al terminar y no la uses con datos reales
* La guardia dev o qae de `verify` sale del nombre del archivo. Protege contra errores, no contra alguien que renombre un archivo

## Dónde viven los archivos

* Por defecto en `%USERPROFILE%/Backups/gym` en Windows, y en `$HOME/Backups/gym` en otros sistemas
* En sistemas POSIX el script crea la carpeta con modo 700 y el archivo con modo 600, así que solo tu usuario los abre. En Windows aplican los permisos de tu perfil de usuario. Una carpeta que ya existe conserva su modo, así que revísalo. Los archivos que hace el script quedan siempre solo para el dueño (umask 077)
* Nunca en el repositorio, nunca en git, nunca en una carpeta sincronizada o compartida (OneDrive, Drive, Dropbox)
* El script avisa cuando la ruta parece una carpeta sincronizada. El archivo va cifrado, pero igual evita esas carpetas
* Activa BitLocker (o el cifrado de disco de tu sistema). Es una segunda capa, porque el archivo ya va cifrado
* Guarda una copia en un segundo dispositivo que quede desconectado cuando no se use. Compárala con el sha256 anotado. El plan 3 2 1, la retención y los objetivos de recuperación están en [ransomware.es.md](ransomware.es.md)
* Archivos viejos: `pnpm db:backup:prune -- <carpeta>` lista lo que borraría y no borra nada. Con `--apply` borra. Conserva las tres más nuevas de cada destino. Corre antes `db:backup:verify` sobre la más nueva, porque cuenta nombres, no validez

## Cada cuánto

* Antes de cada migración a gym-dev
* Al menos una vez por semana durante el piloto
* Anota la fecha y el sha256 en el registro de Notion

## Ensayar una restauración en este equipo

Restaura un respaldo en un PostgreSQL desechable, cuenta las filas de cada tabla y borra todo. No modifica ningún proyecto de Supabase.

* Necesita Linux, `gpg` y las herramientas de servidor de PostgreSQL 17 (`initdb`, `pg_ctl`, `pg_restore`)
* `cd packages/db`
* `pnpm db:restore:check -- "$HOME/Backups/gym/gym-dev-<fecha>.dump.gpg" --compare`
* Pide la frase de paso una vez. La escribes tú
* `--compare` lee gym-dev o gym-QAE, según el nombre del archivo, en una sola transacción de solo lectura, con la URL de `packages/db/.env.<destino>.local`. Sin esa opción solo se juzga la copia
* Haz un respaldo nuevo justo antes y no uses la app hasta que termine. Las filas agregadas después del respaldo salen como diferencias

Qué revisa:

* Las filas de cada tabla de `public`, `auth` y `drizzle`
* Las migraciones aplicadas, políticas, funciones, disparadores y permisos de `anon` y `authenticated`
* Que cada tabla de `public` tenga seguridad por fila
* Las diferencias en tablas de inicio de sesión y exportación solo se anotan, por ejemplo `auth.sessions`
* Una tabla de `public`, `drizzle`, `auth.users` o `auth.identities` que no se pueda comparar hace fallar la revisión. Las demás tablas de `auth` se anotan

Dónde vive la copia:

* En `/dev/shm`, que es memoria, en una carpeta que solo tu usuario puede abrir
* El servidor local no abre ningún puerto de red y no escribe registro
* Se borra al terminar, también tras un fallo, Ctrl+C o Ctrl+\. Tras un `kill -9` queda hasta reiniciar el equipo, y la siguiente ejecución avisa
* La memoria puede pasar al disco de intercambio, así que mantén el cifrado de disco

El resultado es `restore: OK` y código de salida 0. Solo imprime nombres y conteos. No prueba la recuperación en un proyecto nuevo de Supabase, descrita abajo

## Restaurar en un proyecto Supabase nuevo y vacío

Preparación:

* Ensaya en un proyecto vacío, nunca encima de gym-dev. Si algo sale mal, se borra el proyecto y se repite
* Crea el proyecto nuevo en la misma región, hoy `eu-central-1` (ver [environments.es.md](environments.es.md)), y guarda su contraseña de base
* Arma una URL de conexión en tu terminal, con el puerto 5432: `export NEW_URL='postgresql://postgres.<ref>:<contraseña>@<host>:5432/postgres'`. No la escribas en archivos ni en el repositorio
* Descifra siempre a una tubería, nunca a un archivo: `gpg --decrypt --pinentry-mode loopback <archivo> | pg_restore ...`
* `gpg` pide la frase de paso en la terminal en cada paso. El archivo se lee dos veces, en los pasos 1 y 3
* Un proyecto nuevo ya trae los roles `anon`, `authenticated`, `service_role`, `supabase_auth_admin` y las extensiones `pgcrypto` y `uuid-ossp`
* Si una función nuestra usa otra extensión, actívala antes en el panel (Database, Extensions)

Orden. Importa por las llaves foráneas, los triggers y los permisos. **El paso 4 siempre se hace**, aunque el paso 3 falle a la mitad.

1. Usuarios de `auth` primero, solo los datos de dos tablas. La estructura de `auth` no se restaura, porque la trae el proyecto nuevo con su propia versión de GoTrue y sobrescribirla lo rompe
   * `gpg --decrypt --pinentry-mode loopback <archivo> | pg_restore --no-owner --data-only --dbname "$NEW_URL" -n auth -t users -t identities`
   * La forma `-t auth.users` sin `-n auth` sale con código 0 y no restaura nada. No la uses
   * Comprueba después con `select count(*) from auth.users`
   * Las sesiones y los tokens de refresco no se restauran, así que cada persona vuelve a iniciar sesión
   * Aún no existe nuestro trigger `on_auth_user_created`, por eso los usuarios entran sin crear perfiles vacíos
2. Crea los esquemas y quita los permisos por defecto antes de restaurar, en el editor SQL
   * `pg_restore -n` no crea esquemas
   * Un proyecto Supabase da por defecto todos los permisos de las tablas nuevas de `public` a `anon`, `authenticated` y `service_role`
   * El volcado trae los permisos que existen, no las revocaciones. Sin este paso esos roles quedan con permisos de más
   * `CREATE SCHEMA app; CREATE SCHEMA drizzle;`
   * `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated, service_role;`
   * `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated, service_role;`
   * `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated, service_role;`
3. Nuestros esquemas, estructura y datos
   * `gpg --decrypt --pinentry-mode loopback <archivo> | pg_restore --no-owner --dbname "$NEW_URL" -n app -n drizzle -n public`
   * Errores esperados y sin importancia: tres `permission denied to change default privileges` (`ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin`, que el proyecto nuevo ya tiene)
   * El comando sale con código 1 por esos errores. Lee cualquier otro error antes de seguir
   * Las políticas de seguridad por fila y los permisos viven en el volcado de `public` y `app`, así que se restauran aquí
4. Devuelve los permisos por defecto de un proyecto Supabase, para las migraciones futuras
   * Los mismos tres comandos `ALTER DEFAULT PRIVILEGES` con `GRANT ALL ON ... TO anon, authenticated, service_role` en lugar de `REVOKE ALL ON ... FROM`
5. Crea los dos triggers de `auth.users`, en el editor SQL. Pertenecen al esquema `auth`, así que no se restauraron. Vienen de la migración `0001_rls_policies.sql`
   * `CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION app.handle_new_user();`
   * `CREATE TRIGGER on_auth_user_deleted BEFORE DELETE ON auth.users FOR EACH ROW EXECUTE FUNCTION app.erase_user_data();`
   * Si una migración futura agrega otro objeto sobre `auth`, agrégalo a esta lista

Comprobar:

* Compara con el origen:
  * Filas por tabla de `public`, tablas con RLS y políticas
  * Permisos de tabla, de columna y de función
  * Funciones `SECURITY DEFINER` y triggers
  * Filas de `drizzle.__drizzle_migrations`
* En el ensayo local todo coincidió con el origen. Para las tablas y políticas esperadas ver [data-model.md](data-model.md)
* Inicia sesión con una cuenta de prueba. Revisa que una persona no ve los datos de otra y que `anon` no lee tablas
* `pnpm db:migrate` apuntado al proyecto nuevo no debe aplicar nada

Después:

* Cambia las variables de entorno de la app a la URL y las llaves del proyecto nuevo
* Vuelve a configurar proveedores de Auth, SMTP, CAPTCHA y URLs de redirección

## Después de restaurar: volver a borrar las cuentas borradas tras el respaldo

Un respaldo es una foto. Si una persona borró su cuenta después de la fecha del respaldo, al restaurar vuelven la cuenta y sus datos. Hay que borrarla otra vez antes de que alguien use el proyecto restaurado. El borrado no deja ninguna fila en la base a propósito, así que la lista de cuentas a borrar tiene que venir de fuera del respaldo.

Estado:

* El procedimiento de abajo es manual y usa solo lo que existe hoy: los ids de `auth.users` y el editor SQL
* Aún no existe: un registro de borrados que se escriba solo. Hoy `erase_my_account()` no guarda quién borró, por diseño. Hasta que un issue de seguimiento lo construya, la persona responsable lleva el registro a mano (ver "Fuente B")
* Aún no se ensayó en gym-QAE, ver la lista al final

Qué guardamos y qué no:

* Solo ids opacos: el uuid `auth.users.id`, más la fecha y la hora del borrado
* Nunca un correo, un nombre ni datos de salud, ni en el repositorio, ni en un issue, ni en Notion, ni en el chat
* Los ids no son secretos por sí solos, pero apuntan a una persona al cruzarlos con un respaldo. Guarda la lista junto a los archivos de respaldo, fuera del repositorio, y bórrala cuando se borre el último respaldo anterior a esos borrados
* La lista es texto plano, una línea por cuenta: `<uuid> <fecha y hora ISO>`. Por ejemplo `3f2c0b9e-0000-0000-0000-000000000000 2026-12-01T10:15:00Z` es un id falso

Cómo saber qué cuentas borrar. Usa A si el proyecto vivo aún se puede leer, y B si se perdió. Si existen las dos, usa ambas y une las listas:

* Fuente A, comparar ids con el proyecto vivo (antes de sobrescribir nada):
  * Justo antes de restaurar, si el proyecto vivo aún responde, ejecuta en su editor SQL `select id from auth.users order by id` y guarda el resultado como `live-ids.txt` junto al respaldo. Expórtalo como texto plano, un uuid por línea, sin línea de encabezado y sin comillas
  * Después de restaurar, ejecuta la misma consulta en el proyecto restaurado y guarda `restored-ids.txt` de la misma forma
  * Las cuentas a borrar son los ids de `restored-ids.txt` que no están en `live-ids.txt`. Compara con `comm -13 <(sort live-ids.txt) <(sort restored-ids.txt)`
  * Las cuentas creadas después del respaldo están solo en `live-ids.txt`. La restauración las pierde y no se borran, esas personas deben registrarse otra vez
  * Si el proyecto vivo está caído o ya se reemplazó, esta fuente no existe
* Fuente B, el registro de borrados, fuera del repositorio:
  * Un archivo de texto `erasures.log` en la misma carpeta que los respaldos (ver "Dónde viven los archivos"), con las líneas descritas arriba
  * La persona responsable debe anotar el id en `erasures.log` ANTES del borrado, o en el momento en que la persona pide borrar. Después del borrado el id desaparece de la base, la pantalla `/{locale}/account-deleted` no muestra ningún id, y `erase_my_account()` borra las filas de la persona en `auth.audit_log_entries` (paso 4b). Hoy puede no haber una forma fiable de saber el id después
  * Leer el id de una cuenta borrada en los registros de Auth del panel no está verificado. No cuentes con ello hasta que el ensayo lo demuestre
  * Es manual y puede olvidar un borrado. Es la única fuente cuando el proyecto vivo se perdió
* Mejor, no construido: una tabla `erasure_tombstones` con solo `user_id` y `erased_at`, escrita por `erase_my_account()` y fuera del alcance de la restauración. Necesitaría una migración, una política para que solo la persona responsable pueda leerla, y una decisión en un ADR sobre si guardar un id tras el borrado es aceptable para el aviso de privacidad. No supongas que existe. Se sigue en el issue #84

Procedimiento, después del paso 5 de la restauración y antes de apuntar la app al proyecto restaurado:

1. Mantén cerrado el proyecto restaurado: no apuntes la app a él y no dejes que nadie inicie sesión
2. Arma la lista de ids a borrar con la fuente A, la B, o ambas. Guárdala fuera del repositorio
3. Comprueba que cada línea es un uuid válido (36 caracteres, `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`) antes de pegarla en SQL, y descarta cualquier otra cosa. Luego comprueba que cada id existe en el proyecto restaurado: `select id from auth.users where id = '<uuid>'`. Un id que no existe ya no está, sáltalo
4. Borra cada cuenta en el editor SQL, con una transacción por cuenta. Pega y ejecuta de `begin` a `commit` como un solo lote, para que `set_config(..., true)` siga local a esa transacción. Hace lo mismo que `erase_my_account()`, sin la contraseña ni la comprobación de inicio de sesión reciente, que la persona responsable no puede dar por otra:
   * `begin;`
   * `select set_config('app.erasing_user', '<uuid>', true);`
   * `update public.role_audit set target_user_id = null where target_user_id = '<uuid>';`
   * `update public.role_audit set actor_user_id = null where actor_user_id = '<uuid>';`
   * `select set_config('app.erasing_user', '', true);`
   * `delete from auth.users where id = '<uuid>';`
   * `commit;`
   * Las claves foráneas dan las mismas cascadas y nulos que la función, por ejemplo `programs.created_by` queda en nulo por diseño
   * El disparador `on_auth_user_deleted` (paso 5 de la restauración) limpia primero los registros de entrenamiento, luego las claves foráneas borran en cascada todo lo de la persona
   * Aquí se omite la limpieza de mejor esfuerzo de `auth.audit_log_entries` y `auth.flow_state`. La restauración no trae esas tablas, así que no hay nada que limpiar
   * Si la cuenta borrada era la última admin, este procedimiento no te detiene, a diferencia de la función. Asegúrate antes de que exista otra admin
5. Comprueba que no queda nada, para cada id:
   * Ejecuta esta consulta en el editor SQL, cambiando el uuid. Recorre cada columna `uuid` de cada tabla de `public` y lista las que aún tienen el id. Debe devolver cero filas:
     * `select * from (select c.table_name, c.column_name, (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I where %I = %L', c.table_schema, c.table_name, c.column_name, '<uuid>'), false, true, '')))[1]::text::int as n from information_schema.columns c join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE' where c.table_schema = 'public' and c.data_type = 'uuid') x where n > 0;`
   * Ejecútala como `postgres` en el editor SQL, para que la seguridad por filas no oculte filas
   * `select (select count(*) from auth.users where id = '<uuid>') + (select count(*) from auth.identities where user_id = '<uuid>');` debe devolver 0
   * Hay una excepción por diseño: `programs.created_by` queda en nulo en los programas que una coach hizo para un cliente, así que esas filas no coinciden. Ninguna otra fila puede coincidir
   * La consulta solo encuentra columnas `uuid`. Un id guardado en una columna de texto o json no aparecería, y hoy no hay ninguno
6. Tras todo el ciclo, ejecuta `select count(*) from public.profiles where role = 'admin';`. Debe ser al menos 1. Si es 0, promueve a una admin antes de seguir
7. Solo ahora apunta la app al proyecto restaurado
8. Anota en el registro de Notion la fecha, cuántas cuentas se borraron otra vez y el sha256 del respaldo usado. Nunca escribas los ids ahí
9. Cuando el paso 5 esté verificado para cada id, borra `live-ids.txt` y `restored-ids.txt`. Conserva solo `erasures.log`

Recuerda también:

* Los respaldos más viejos aún contienen esas cuentas. Cualquier restauración posterior desde ellos necesita este procedimiento otra vez, con el mismo registro
* Guarda `erasures.log` al menos mientras guardes el respaldo más antiguo. Borra una línea cuando no exista ningún respaldo anterior a esa fecha
* El aviso de privacidad dice que una cuenta borrada después de un respaldo podría reaparecer y que estamos definiendo cómo borrarla otra vez. Sigue siendo cierto hasta que se haga el ensayo y el registro sea automático, así que aquí no se cambian el aviso ni su versión. Cuando eso esté listo, actualiza la frase y sube la versión

Ensayo en gym-QAE. Pendiente para la persona responsable, porque necesita el `DATABASE_URL` de administración de QAE, que solo ella tiene. No lo pongas en el repositorio:

* [ ] Haz un respaldo de gym-QAE: `pnpm db:backup:qae`
* [ ] Crea una cuenta desechable en gym-QAE y anota su id en un `erasures.log` fuera del repositorio, con la hora
* [ ] Borra esa cuenta en la app (o con `erase_my_account()`) y confirma que ya no está en `auth.users`
* [ ] Restaura el respaldo en un proyecto de prueba vacío, con los pasos de este documento, para que la cuenta vuelva
* [ ] Ejecuta la Fuente A y la Fuente B. Confirma que ambas listas nombran la cuenta desechable
* [ ] Ejecuta el paso 4 para ese id. Confirma en el paso 5 que no queda ninguna fila en `public`, `auth.users` ni `auth.identities`
* [ ] Confirma que las filas de `role_audit` sobre ese id tienen la persona en nulo y se conservan
* [ ] Anota lo que falló o sorprendió en este documento y en el registro de Notion
* [ ] Borra el proyecto de prueba y los archivos desechables

## Estado de los ensayos

Hecho en local:

* El procedimiento completo se ensayó en un PostgreSQL 17 local y desechable, con un respaldo de gym-QAE hecho con estos scripts
* El ensayo emuló los roles de Supabase `anon`, `authenticated`, `service_role` (con BYPASSRLS) y `supabase_auth_admin`
* También emuló un rol `postgres` que no es superusuario, los permisos por defecto de `public` y la estructura de `auth`
* Resultado: filas, RLS, políticas, permisos, funciones y triggers idénticos al origen. Una persona ve solo lo suyo y `anon` no lee tablas

Falta ensayarlo en un proyecto Supabase vacío. Solo se puede probar ahí. Revisa esto una vez antes de confiar en el respaldo:

* Que la restauración de los datos de `auth.users` y `auth.identities` funciona con el rol `postgres` real y la versión de GoTrue de ese proyecto (columnas nuevas o generadas)
* Que las funciones `SECURITY DEFINER` quedan con dueño `postgres` al usar `--no-owner` y siguen funcionando para una persona normal
* Que las políticas dan el mismo resultado con `BYPASSRLS` real. El rol `postgres` de Supabase lo tiene, y el dueño de las tablas también, así que prueba con un usuario normal y no con el panel
* Que el paso 4 devuelve los permisos por defecto originales del proyecto (compara `pg_default_acl` antes y después)
* Que `gpg` pide la frase de paso en la terminal de Git Bash con `--pinentry-mode loopback` cuando su salida va a una tubería
* El ensayo local usó un archivo de frase desechable, no el aviso interactivo

## Límites

* El plan Free no tiene recuperación a un punto en el tiempo. El respaldo es una foto del momento en que se hizo, y todo lo posterior se pierde
* Es manual. Si nadie lo corre, no existe
* Sin la frase de paso no hay forma de abrirlo, y no existe recuperación
* El respaldo contiene datos de salud (cifrados). Trátalo como tal y nunca lo envíes por correo ni por chat
