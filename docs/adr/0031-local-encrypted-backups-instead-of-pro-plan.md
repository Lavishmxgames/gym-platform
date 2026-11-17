# ADR 0031: Local encrypted pg_dump backups instead of the Supabase Pro plan

Español: [0031-local-encrypted-backups-instead-of-pro-plan.es.md](0031-local-encrypted-backups-instead-of-pro-plan.es.md)

* Status: accepted, merged on 2026-11-16 (PR #228)
* Date: 2026-11-16
* Issue: 227. The procedure is in `docs/backups.md`

## Resumen

* Por ahora NO se contrata el plan Pro de Supabase. El plan Free no ofrece respaldos descargables ni recuperacion a un punto en el tiempo (PITR)
* Decision: respaldo local con `pg_dump` en formato custom, cifrado con `gpg` (AES256, frase de paso) y restaurable con `pg_restore` en un proyecto Supabase nuevo
* Nada legible toca el disco: `pg_dump` escribe a una tuberia y `gpg` escribe solo el archivo cifrado. La frase de paso se escribe a mano, sin eco, y llega a `gpg` por su entrada estandar, nunca por argumentos, variables de entorno ni archivos
* El archivo nunca se guarda dentro del repositorio (el script lo rechaza) ni en una carpeta compartida en la nube
* Esquemas respaldados: `app`, `public`, `auth` y `drizzle`. No se respaldan `storage`, `realtime`, `vault`, `graphql`, extensiones ni roles
* Un respaldo que nunca se probo no es un respaldo: `db:backup:verify` abre el archivo y lista su contenido, y la restauracion en un proyecto vacio se ensaya antes de confiar
* Limite honesto: es una foto del momento en que se hizo. Lo que pase despues se pierde si no hay otro respaldo
* Se revisa esta decision cuando el piloto crezca o haya presupuesto para Pro

## Context

* gym-dev tiene datos reales y sensibles de salud de cinco personas. Hoy no existe ninguna copia fuera de Supabase
* El plan Free no incluye respaldos diarios descargables ni PITR. Pro cuesta dinero y el proyecto no puede pagarlo
* La cadena de conexion de la base es una credencial de administrador y no se entrega a GitHub (ADR 0027), asi que un respaldo programado en CI no es opcion
* `pg_dump` y `pg_restore` 17 y `gpg` ya estan en la maquina del dueno

## Options

* A. Pagar Pro. Rechazada por ahora: sin presupuesto
* B. No respaldar. Rechazada: un error de migracion o un borrado accidental perderia datos de salud sin remedio
* C. Respaldo en CI con una credencial en GitHub. Rechazada por ADR 0027: un secreto de administrador en Actions
* D. `pg_dump` local cifrado con `gpg`. Elegida
* E. Guardar el volcado sin cifrar y confiar en el cifrado del disco. Rechazada: un archivo suelto se copia, se sincroniza o se sube por error

## Decision

* Scripts en `packages/db/scripts`: `backup.mjs` y `verify.mjs`, con los comandos `db:backup:dev`, `db:backup:qae` y `db:backup:verify`
* Guardia de proyecto: la URL debe contener la referencia del proyecto del destino (dev o qae), si no se aborta, como `qae-only.mjs`
* `pg_dump -Fc --no-owner` de los esquemas `app`, `public`, `auth` y `drizzle`. Sin `--no-privileges`: los permisos y revocaciones de nuestras migraciones son parte del modelo de seguridad y una restauracion sin ellos caeria en los valores por defecto
* La contrasena de la base llega a `pg_dump` solo por las variables `PG*` del proceso hijo, no por argumentos (que otros procesos pueden leer) ni por archivo
* Cifrado: `gpg --symmetric --cipher-algo AES256`, minimo 12 caracteres, escrita dos veces. Se escribe a un archivo `.partial` que se renombra solo si `pg_dump` y `gpg` terminaron bien, y se borra si algo falla
* `BACKUP_TEST_PASSPHRASE_FILE` existe SOLO para el ensayo contra gym-QAE (datos desechables). El script la rechaza para dev
* Defensas extra: el puerto 6543 (pooler de transacciones, no sirve para `pg_dump`) se rechaza, los procesos hijos reciben una lista blanca de variables de entorno y `gpg` usa `--no-symkey-cache`
* Frecuencia: antes de cada migracion a gym-dev y al menos cada semana durante el piloto. Una copia en un segundo dispositivo, nunca en git ni en una nube compartida

## Consequences

* Perder la frase de paso es perder el respaldo. No hay recuperacion. El dueno la guarda aparte del archivo
* El respaldo es manual: si nadie lo corre, no existe. La rutina semanal se apunta en el registro de Notion
* No cubre archivos de Storage (hoy no se guardan), la configuracion del proyecto (proveedores de Auth, SMTP, CAPTCHA, llaves) ni cambios posteriores a la foto
* Restaurar en otro proyecto exige pasos manuales (usuarios de `auth` primero) y se ensaya en un proyecto vacio
* Si se contrata Pro mas adelante, este ADR se reemplaza o se complementa con el de PITR

---

## Context (EN)

* gym-dev holds real, sensitive health data of five people and no copy exists outside Supabase
* The Free plan has no downloadable daily backups and no point in time recovery (PITR). Pro costs money the project does not have
* The database connection string is an administrator credential and is not given to GitHub (ADR 0027), so a scheduled CI backup is not an option
* `pg_dump` and `pg_restore` 17 and `gpg` are already on the owner's machine

## Decision (EN)

* No Pro plan for now. A local `pg_dump` in custom format, encrypted with `gpg` (AES256, passphrase), restorable with `pg_restore` into a new Supabase project
* Nothing readable touches the disk: `pg_dump` writes to a pipe and `gpg` writes only the encrypted file. The passphrase is typed by hand with no echo and reaches `gpg` through its stdin, never through arguments, environment variables or files
* The file never lives inside the repository (the script refuses) or in a shared cloud folder
* Schemas saved: `app`, `public`, `auth` and `drizzle`. Not saved: `storage`, `realtime`, `vault`, `graphql`, extensions and roles
* No `--no-privileges`: the grants and revokes of our migrations are part of the security model
* The database password reaches `pg_dump` only through the `PG*` variables of that child process, not through arguments or a file
* The `.partial` file is renamed only when both tools ended well and is deleted on any failure
* `BACKUP_TEST_PASSPHRASE_FILE` exists ONLY for the rehearsal against gym-QAE (disposable data) and is refused for dev
* Extra defenses: port 6543 (transaction pooler, unusable for `pg_dump`) is refused, child processes get a whitelist of environment variables and `gpg` uses `--no-symkey-cache`
* Frequency: before every migration to gym-dev and at least weekly during the pilot, with a copy on a second device
* A backup never tested is not a backup: `db:backup:verify` opens the file and lists its contents, and the restore into an empty project is rehearsed before relying on it

## Consequences (EN)

* Losing the passphrase means losing the backup, there is no recovery. The owner keeps it apart from the file
* The backup is manual: if nobody runs it, it does not exist. The weekly routine is noted in the Notion log
* It does not cover Storage files (none are stored today), project settings (Auth providers, SMTP, CAPTCHA, keys) or anything after the snapshot
* Restoring into another project needs manual steps (`auth` users first) and is rehearsed in an empty project
* If Pro is bought later, this ADR is superseded or complemented by the PITR one
