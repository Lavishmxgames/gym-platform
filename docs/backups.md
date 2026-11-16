# Backups

Issue: [#227](https://github.com/Lavishmxgames/gimnasio-rutina-alimentacion/issues/227). Decision: ADR 0031.

## Resumen

### Que es

* El plan Free de Supabase no tiene respaldos descargables ni recuperacion a un punto en el tiempo (PITR), y por ahora no se paga Pro
* Este respaldo es una foto cifrada de la base, hecha en tu maquina con `pg_dump` y `gpg` (AES256). Se restaura con `pg_restore`
* Nada legible toca el disco: `pg_dump` escribe a una tuberia, `gpg` la cifra y solo escribe el archivo cifrado. El script se niega a guardar dentro del repositorio o de cualquier carpeta con un `.git`

### Que contiene y que no

* Contiene los esquemas `app` (funciones de apoyo de las politicas), `public` (todas nuestras tablas, funciones, politicas de seguridad por fila y permisos), `auth` (las cuentas: usuarios, identidades, sesiones) y `drizzle` (el registro de migraciones aplicadas)
* Sin `auth` los `user_id` de todas las filas no apuntarian a nadie. Sin `drizzle` un proyecto restaurado no sabria que migraciones ya tiene
* NO contiene `storage` (no guardamos archivos todavia), `realtime`, `vault`, `graphql`, `graphql_public`, extensiones ni roles: son piezas internas de Supabase que un proyecto nuevo ya trae, y restaurarlas encima lo rompe
* NO contiene la configuracion del proyecto: proveedores de Auth, plantillas de correo, SMTP, CAPTCHA, URLs de redireccion, llaves de API. Eso se vuelve a configurar a mano
* Se usa `--no-owner` (los duenos de los objetos son roles de Supabase que cambian de un proyecto a otro) y NO `--no-privileges`: los permisos y revocaciones de nuestras migraciones son parte de la seguridad

### Como hacerlo

* Requisitos: `pg_dump` y `pg_restore` 17 o mas nuevos (el servidor es PostgreSQL 17), y `gpg` (viene con Git para Windows). Si no estan en el PATH, el script los busca en `C:/Program Files/PostgreSQL/17/bin` y `C:/Program Files/Git/usr/bin`
* Cliente mas viejo que el servidor: `pg_dump` se niega. Actualiza el cliente, nunca el reves
* Respaldar gym-dev (datos reales). Escribelo TU en una terminal, la frase de paso se pide dos veces y no se ve al escribirla:
  * `cd packages/db`
  * `pnpm db:backup:dev`
* La frase de paso: minimo 12 caracteres. Usa una frase larga de varias palabras. Guardala en un gestor de contrasenas o en papel, NUNCA junto al archivo. Si la pierdes, el respaldo no se puede abrir
* El script imprime solo el nombre, el tamano en bytes y el sha256 del archivo cifrado. Anota el sha256 para detectar copias danadas
* Conexion: usa el puerto 5432 (pooler de sesion o conexion directa). El pooler de transacciones, puerto 6543, NO sirve para `pg_dump` y el script se detiene antes de conectar
* Si un respaldo se interrumpe (Ctrl+C, corte de luz) puede quedar un archivo `.partial`. NUNCA lo renombres ni lo uses: no es un respaldo. Borralo
* Comprobar que se puede abrir (hazlo SIEMPRE despues de respaldar, un respaldo que nunca se probo no es un respaldo):
  * `pnpm db:backup:verify -- "$HOME/Backups/gym/gym-dev-<fecha>.dump.gpg"`
  * Pide la frase de paso, descifra a una tuberia, corre `pg_restore --list` y muestra el numero de entradas y los nombres de las tablas de `public`. Falla con frase equivocada o archivo truncado
* Otra carpeta: `pnpm db:backup:dev -- --out D:/Respaldos/gym`. Se rechaza cualquier carpeta dentro del repositorio o dentro de otro repositorio git
* Ensayo contra gym-QAE (datos desechables): `pnpm db:backup:qae`. Solo para QAE existe la variable `BACKUP_TEST_PASSPHRASE_FILE` (ruta de un archivo con una frase aleatoria), que permite ensayar sin terminal. El script la rechaza si el destino es dev y verify la rechaza para archivos `gym-dev-...`. Borra ese archivo al terminar. No la uses con datos reales
* La guardia dev o qae de `verify` sale del nombre del archivo: protege contra errores, no contra alguien que renombre un archivo

### Donde viven los archivos

* Por defecto en `%USERPROFILE%/Backups/gym` (en Windows). Nunca en el repositorio, nunca en git, nunca en una carpeta sincronizada o compartida (OneDrive, Drive, Dropbox)
* El script avisa si la ruta parece de OneDrive, Dropbox, Google Drive o iCloud. El archivo va cifrado, pero igual evita carpetas sincronizadas
* Activa BitLocker (o el cifrado de disco de tu sistema) en el disco: es una segunda capa, el archivo ya va cifrado
* Guarda una copia en un segundo dispositivo (la USB o la laptop con Linux). Comparala con el sha256 anotado
* Los archivos viejos se borran a mano. Conserva al menos los ultimos tres

### Cada cuanto

* Antes de cada migracion a gym-dev
* Al menos una vez por semana durante el piloto
* Anota la fecha y el sha256 en el registro de Notion

### Restaurar en un proyecto Supabase NUEVO y vacio

* Se ensaya en un proyecto vacio, nunca encima de gym-dev. Si algo sale mal, se borra el proyecto y se repite
* Antes: crea el proyecto nuevo (misma region), guarda su contrasena de base y arma una URL de conexion en tu terminal, con el puerto 5432: `export NEW_URL='postgresql://postgres.<ref>:<contrasena>@<host>:5432/postgres'`. No la escribas en archivos ni en el repositorio
* Descifra siempre a una tuberia, nunca a un archivo: `gpg --decrypt --pinentry-mode loopback <archivo> | pg_restore ...`. gpg pide la frase de paso en la terminal en cada paso (son dos lecturas del archivo, en los pasos 1 y 3)
* Un proyecto nuevo ya trae los roles `anon`, `authenticated`, `service_role`, `supabase_auth_admin` y las extensiones `pgcrypto` y `uuid-ossp`. Si una funcion nuestra usa otra extension, activala antes en el panel (Database, Extensions)
* Orden (importa por las llaves foraneas, los triggers y los permisos). El paso 4 se hace SIEMPRE, aunque el paso 3 falle a la mitad:
  * 1. Usuarios de `auth` primero, solo los datos de dos tablas. NO se restaura la estructura de `auth`: la trae el proyecto nuevo con su version de GoTrue, y sobrescribirla lo rompe
    * `gpg --decrypt --pinentry-mode loopback <archivo> | pg_restore --no-owner --data-only --dbname "$NEW_URL" -n auth -t users -t identities`
    * La forma `-t auth.users` sin `-n auth` sale con codigo 0 y NO restaura nada, no la uses. Comprueba despues con `select count(*) from auth.users`
    * Las sesiones y tokens de refresco no se restauran: cada persona vuelve a iniciar sesion
    * Aun no existe nuestro trigger `on_auth_user_created`, por eso los usuarios entran sin crear perfiles vacios
  * 2. Crea los esquemas y quita los permisos por defecto antes de restaurar. `pg_restore -n` NO crea esquemas, y un proyecto Supabase da por defecto todos los permisos de las tablas nuevas de `public` a `anon`, `authenticated` y `service_role`. El volcado solo trae los permisos que SI existen, no las revocaciones, asi que sin este paso esos roles quedarian con permisos de mas (en el ensayo local fueron 714 permisos de tabla en vez de 205). En el editor SQL:
    * `CREATE SCHEMA app; CREATE SCHEMA drizzle;`
    * `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated, service_role;`
    * `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated, service_role;`
    * `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated, service_role;`
  * 3. Nuestros esquemas, estructura y datos: `gpg --decrypt --pinentry-mode loopback <archivo> | pg_restore --no-owner --dbname "$NEW_URL" -n app -n drizzle -n public`
    * Errores esperados y sin importancia: tres `permission denied to change default privileges` (`ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin`, que el proyecto nuevo ya tiene). Cualquier otro error se lee antes de seguir. El comando sale con codigo 1 por esos errores
    * Las politicas de seguridad por fila y los permisos viven en el volcado de `public` y `app`, se restauran aqui
  * 4. Devuelve los permisos por defecto de un proyecto Supabase (para las migraciones futuras): los mismos tres comandos con `GRANT ALL ON ... TO anon, authenticated, service_role` en lugar de `REVOKE ALL ON ... FROM`
  * 5. Los dos triggers que cuelgan de `auth.users` pertenecen al esquema `auth`, asi que no se restauraron. Crealos en el editor SQL, son los de la migracion `0001_rls_policies.sql`:
    * `CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION app.handle_new_user();`
    * `CREATE TRIGGER on_auth_user_deleted BEFORE DELETE ON auth.users FOR EACH ROW EXECUTE FUNCTION app.erase_user_data();`
    * Si una migracion futura agrega otro objeto sobre `auth`, se agrega a esta lista y a este documento
* Comprobar (en el ensayo local con un respaldo de QAE dieron lo mismo que en el origen): numero de filas por tabla de `public`, tablas con RLS (34), politicas (155), permisos de tabla, de columna y de funcion, funciones `SECURITY DEFINER` (32), triggers, filas de `drizzle.__drizzle_migrations`. Inicia sesion con una cuenta de prueba y revisa que un usuario NO ve datos de otro y que `anon` no lee tablas. `pnpm db:migrate` apuntado al proyecto nuevo no debe aplicar nada
* Despues: cambia las variables de entorno de la app a la URL y las llaves del proyecto nuevo, y vuelve a configurar proveedores de Auth, SMTP, CAPTCHA y URLs de redireccion

### Ensayo hecho y lo que falta

* HECHO: el procedimiento completo se ensayo en un PostgreSQL 17 local y desechable, con un respaldo de gym-QAE hecho con estos scripts. Se emularon los roles de Supabase (`anon`, `authenticated`, `service_role` con BYPASSRLS, `supabase_auth_admin`), un `postgres` que no es superusuario, los permisos por defecto de `public` y la estructura de `auth`. Resultado: conteos de filas, RLS, politicas, permisos, funciones y triggers identicos al origen, un usuario ve solo lo suyo y `anon` no lee tablas
* PENDIENTE, solo se puede probar en un proyecto Supabase real y vacio. Revisa ahi, una vez, antes de confiar en el respaldo:
  * que la restauracion de los datos de `auth.users` y `auth.identities` funciona con el rol `postgres` real y la version de GoTrue de ese proyecto (columnas nuevas o generadas)
  * que las funciones `SECURITY DEFINER` quedan con dueno `postgres` al usar `--no-owner` y siguen funcionando para un usuario normal
  * que las politicas ven el mismo resultado con `BYPASSRLS` real (el rol `postgres` de Supabase lo tiene, el dueno de las tablas tambien, asi que prueba siempre con un usuario normal y no con el panel)
  * que el paso 4 devuelve los permisos por defecto originales del proyecto (compara con `pg_default_acl` antes y despues)
  * que gpg pide la frase de paso en la terminal de Git Bash con `--pinentry-mode loopback` cuando su salida va a una tuberia. En el ensayo local se uso un archivo de frase desechable, no el aviso interactivo

### Limites honestos

* El plan Free no tiene recuperacion a un punto en el tiempo: el respaldo es una foto del momento en que se hizo. Todo lo posterior se pierde
* Es manual: si nadie lo corre, no existe
* Sin la frase de paso no hay forma de abrirlo. No existe recuperacion
* El respaldo contiene datos de salud (cifrados). Tratalo como tal: sin enviarlo por correo ni chat

## Summary

### What it is

* The Supabase Free plan has no downloadable backups and no point in time recovery (PITR), and Pro is not paid for now
* This backup is an encrypted snapshot of the database, made on your machine with `pg_dump` and `gpg` (AES256). It is restored with `pg_restore`
* Nothing readable touches the disk: `pg_dump` writes to a pipe, `gpg` encrypts it and writes only the encrypted file. The script refuses to write inside the repository or inside any folder with a `.git`

### What it holds and what it does not

* It holds the schemas `app` (helper functions of the policies), `public` (all our tables, functions, row level security policies and grants), `auth` (the accounts: users, identities, sessions) and `drizzle` (the log of applied migrations)
* Without `auth` the `user_id` of every row would point to nobody. Without `drizzle` a restored project would not know which migrations it already has
* It does NOT hold `storage` (we store no files yet), `realtime`, `vault`, `graphql`, `graphql_public`, extensions or roles: they are Supabase internals a new project already has, and restoring them on top breaks it
* It does NOT hold the project settings: Auth providers, email templates, SMTP, CAPTCHA, redirect URLs, API keys. Those are configured again by hand
* `--no-owner` is used (object owners are Supabase roles that differ between projects) and `--no-privileges` is NOT: the grants and revokes of our migrations are part of the security model

### How to run it

* Requirements: `pg_dump` and `pg_restore` 17 or newer (the server is PostgreSQL 17), and `gpg` (it comes with Git for Windows). If they are not on PATH the script looks in `C:/Program Files/PostgreSQL/17/bin` and `C:/Program Files/Git/usr/bin`
* A client older than the server: `pg_dump` refuses. Upgrade the client, never the other way
* Back up gym-dev (real data). YOU type it in a terminal, the passphrase is asked twice and is not shown as you type:
  * `cd packages/db`
  * `pnpm db:backup:dev`
* The passphrase: at least 12 characters. Use a long phrase of several words. Keep it in a password manager or on paper, NEVER next to the file. If you lose it, the backup cannot be opened
* The script prints only the file name, the size in bytes and the sha256 of the encrypted file. Note the sha256 to detect damaged copies
* Connection: use port 5432 (session pooler or direct connection). The transaction pooler, port 6543, does NOT work with `pg_dump` and the script stops before connecting
* If a backup is interrupted (Ctrl+C, power cut) a `.partial` file may be left. NEVER rename or use it: it is not a backup. Delete it
* Check that it opens (ALWAYS do it after a backup, a backup that was never tested is not a backup):
  * `pnpm db:backup:verify -- "$HOME/Backups/gym/gym-dev-<date>.dump.gpg"`
  * It asks for the passphrase, decrypts into a pipe, runs `pg_restore --list` and shows the number of entries and the table names of `public`. It fails with a wrong passphrase or a truncated file
* Another folder: `pnpm db:backup:dev -- --out D:/Backups/gym`. Any folder inside the repository or inside another git repository is refused
* Rehearsal against gym-QAE (disposable data): `pnpm db:backup:qae`. The variable `BACKUP_TEST_PASSPHRASE_FILE` (path of a file with a random passphrase) exists ONLY for QAE, it allows a rehearsal without a terminal. The script refuses it when the target is dev and verify refuses it for `gym-dev-...` files. Delete that file when done. Never use it with real data
* The dev or qae guard of `verify` comes from the file name: it protects against mistakes, not against someone who renames a file

### Where the files live

* By default in `%USERPROFILE%/Backups/gym` (on Windows). Never in the repository, never in git, never in a synced or shared folder (OneDrive, Drive, Dropbox)
* The script warns when the path looks like OneDrive, Dropbox, Google Drive or iCloud. The file is encrypted, but still avoid synced folders
* Turn on BitLocker (or your system disk encryption): it is a second layer, the file is already encrypted
* Keep a copy on a second device (the USB or the Linux laptop). Compare it with the noted sha256
* Delete old files by hand. Keep at least the last three

### How often

* Before every migration to gym-dev
* At least once a week during the pilot
* Note the date and the sha256 in the Notion log

### Restore into a NEW empty Supabase project

* Rehearse it in an empty project, never on top of gym-dev. If something goes wrong, delete the project and repeat
* Before: create the new project (same region), keep its database password and build a connection URL in your terminal, with port 5432: `export NEW_URL='postgresql://postgres.<ref>:<password>@<host>:5432/postgres'`. Do not write it in files or in the repository
* Always decrypt into a pipe, never to a file: `gpg --decrypt --pinentry-mode loopback <file> | pg_restore ...`. gpg asks for the passphrase in the terminal at each step (two reads of the file, in steps 1 and 3)
* A new project already has the roles `anon`, `authenticated`, `service_role`, `supabase_auth_admin` and the extensions `pgcrypto` and `uuid-ossp`. If one of our functions uses another extension, enable it first in the dashboard (Database, Extensions)
* Order (it matters because of foreign keys, triggers and grants). Step 4 is ALWAYS run, even if step 3 fails halfway:
  * 1. `auth` users first, the data of two tables only. The structure of `auth` is NOT restored: the new project brings it with its own GoTrue version, and overwriting it breaks it
    * `gpg --decrypt --pinentry-mode loopback <file> | pg_restore --no-owner --data-only --dbname "$NEW_URL" -n auth -t users -t identities`
    * The form `-t auth.users` without `-n auth` exits with code 0 and restores NOTHING, do not use it. Check afterwards with `select count(*) from auth.users`
    * Sessions and refresh tokens are not restored: everyone signs in again
    * Our trigger `on_auth_user_created` does not exist yet, so users come in without creating empty profiles
  * 2. Create the schemas and remove the default privileges before restoring. `pg_restore -n` does NOT create schemas, and a Supabase project by default gives all privileges on new `public` tables to `anon`, `authenticated` and `service_role`. The dump holds only the grants that exist, not the revokes, so without this step those roles would end up with extra privileges (in the local rehearsal: 714 table grants instead of 205). In the SQL editor:
    * `CREATE SCHEMA app; CREATE SCHEMA drizzle;`
    * `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated, service_role;`
    * `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated, service_role;`
    * `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated, service_role;`
  * 3. Our schemas, structure and data: `gpg --decrypt --pinentry-mode loopback <file> | pg_restore --no-owner --dbname "$NEW_URL" -n app -n drizzle -n public`
    * Expected and harmless errors: three `permission denied to change default privileges` (`ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin`, which the new project already has). Read any other error before moving on. The command exits with code 1 because of those errors
    * The row level security policies and the grants live in the dump of `public` and `app`, they are restored here
  * 4. Put back the default privileges of a Supabase project (for future migrations): the same three commands with `GRANT ALL ON ... TO anon, authenticated, service_role` instead of `REVOKE ALL ON ... FROM`
  * 5. The two triggers on `auth.users` belong to the `auth` schema, so they were not restored. Create them in the SQL editor, they are the ones of migration `0001_rls_policies.sql`:
    * `CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION app.handle_new_user();`
    * `CREATE TRIGGER on_auth_user_deleted BEFORE DELETE ON auth.users FOR EACH ROW EXECUTE FUNCTION app.erase_user_data();`
    * If a future migration adds another object on `auth`, add it to this list and to this document
* Check (in the local rehearsal with a QAE backup they matched the source): row counts per `public` table, tables with RLS (34), policies (155), table, column and function grants, `SECURITY DEFINER` functions (32), triggers, rows of `drizzle.__drizzle_migrations`. Sign in with a test account and check that a user does NOT see another user's data and that `anon` cannot read tables. `pnpm db:migrate` pointed at the new project must apply nothing
* Afterwards: point the app environment variables to the URL and keys of the new project, and configure Auth providers, SMTP, CAPTCHA and redirect URLs again

### Rehearsal done and what is missing

* DONE: the whole procedure was rehearsed on a local, disposable PostgreSQL 17 with a gym-QAE backup made by these scripts. It emulated the Supabase roles (`anon`, `authenticated`, `service_role` with BYPASSRLS, `supabase_auth_admin`), a `postgres` that is not a superuser, the default privileges of `public` and the structure of `auth`. Result: row counts, RLS, policies, grants, functions and triggers identical to the source, a user sees only their own data and `anon` cannot read tables
* PENDING, it can only be proven on a real, empty Supabase project. Check there, once, before relying on the backup:
  * that restoring the data of `auth.users` and `auth.identities` works with the real `postgres` role and the GoTrue version of that project (new or generated columns)
  * that the `SECURITY DEFINER` functions end up owned by `postgres` with `--no-owner` and keep working for a normal user
  * that the policies give the same result with real `BYPASSRLS` (the Supabase `postgres` role has it, and so does the table owner, so always test with a normal user and not with the dashboard)
  * that step 4 restores the original default privileges of the project (compare `pg_default_acl` before and after)
  * that gpg asks for the passphrase in the Git Bash terminal with `--pinentry-mode loopback` when its output goes to a pipe. The local rehearsal used a throwaway passphrase file, not the interactive prompt

### Honest limits

* The Free plan has no point in time recovery: the backup is a snapshot of the moment it was taken. Everything after it is lost
* It is manual: if nobody runs it, it does not exist
* Without the passphrase there is no way to open it. There is no recovery
* The backup holds health data (encrypted). Treat it as such: never send it by email or chat
