English: [admin-access.md](admin-access.md)

# Acceso de administración

* Quién puede actuar como admin, cómo se asigna un rol y qué paneles externos necesitan segundo factor (issue 51)
* El único camino para asignar un rol es una función de la base de datos, con registro. La app nunca envía un rol
* Ninguna contraseña por defecto, compartida o temporal está en el repositorio. Una prueba lo comprueba
* Relacionado: [auth.es.md](auth.es.md), [passwords.es.md](passwords.es.md), [security.es.md](security.es.md),
  [secrets-inventory.es.md](secrets-inventory.es.md), [pilot-invitations.es.md](pilot-invitations.es.md)
* Segundo factor dentro de la app: [ADR 0041](adr/0041-totp-second-factor-for-coach-and-admin.es.md) (aceptado), issue 130 y [mfa.md](mfa.md). Segundo factor en los paneles: paso de la persona dueña, issue 136

## El único camino para asignar un rol

* La función es `app.set_role(target uuid, new_role role)`, definida en `packages/db/drizzle/0001_rls_policies.sql`
* Fue reemplazada por un cuerpo más estricto en `packages/db/drizzle/0022_account_export_erasure.sql`
* La tabla `role_audit` y su disparador están en el mismo archivo de la migración 0022
* Cómo se cumple cada punto y qué prueba lo cubre:

| Punto | Dónde | Prueba |
| --- | --- | --- |
| Corre como la dueña de la función (`SECURITY DEFINER`) con un `search_path` vacío y fijo | 0022, `app.set_role` | `rls-audit.test.ts`, "security definer audit" (revisión del catálogo de toda función definer en `public` y `app`: `search_path` vacío, nada para anon ni PUBLIC). `role-audit.test.ts`, "takes the same lock as the erasure and checks the admin again after it" lee la definición (bloqueo, dos comprobaciones de admin, comprobación final) |
| Solo un admin puede llamarla, un usuario o coach es rechazado, y la comprobación de admin se repite tras el bloqueo | 0022, `app.set_role` | `role-audit.test.ts`, "records nothing when the change is refused" y "takes the same lock as the erasure". `policies.test.ts`, "only an admin can change a role" |
| Un admin no puede cambiar su propio rol | 0022, `app.set_role` | `role-audit.test.ts`, "records nothing when the change is refused" |
| Un perfil desconocido es rechazado | 0022, `app.set_role` | `role-audit.test.ts`, la misma prueba |
| Quien llama no puede nombrar al actor: la función recibe solo un destino y un rol | 0022, `app.set_role` | `role-audit.test.ts`, la misma prueba revisa la firma |
| Anon no puede ejecutarla, solo `authenticated` | permisos de 0001, conservados por 0022 | `review-findings.test.ts` (hallazgo 6), `account-migration.test.ts`, `coverage.test.ts`, `function-grants.test.ts` (toda función cerrada a anon y PUBLIC) |
| Una persona no puede actualizar su propio rol por la API | permiso por columnas de `profiles` en 0001 | `role-audit.test.ts`, "cannot be skipped by a person updating their own role through the API" |
| Todo cambio de rol queda registrado, con actor, destino, rol anterior y rol nuevo | disparador en `profiles`, 0022 | `role-audit.test.ts`, "what is recorded" |
| Un cambio hecho en el editor SQL también se registra, sin actor | disparador en `profiles`, 0022 | `role-audit.test.ts`, "records the removal of a role too, and a change made in the SQL editor with no actor" |
| `role_audit` solo permite añadir, para los roles de la API y para la dueña de la base de datos | disparadores en 0022 | `role-audit.test.ts`, "append only" |
| `role_audit` solo la lee un admin y está cerrada a anon | seguridad por filas en 0022 | `role-audit.test.ts`, "who reads it" |
| Ninguna función que la API pueda llamar escribe en `role_audit` | 0022 | `role-audit.test.ts`, "is not reachable through a function the API can call" |
| Un actor tiene un tope de 100 cambios de rol por hora | disparador en 0022 | `role-audit.test.ts`, "the cap" |
| No se puede quitar al último admin, tampoco con dos admins a la vez (bloqueo consultivo) | 0022, `app.set_role` y `erase_my_account` | `role-audit.test.ts`, "never zero admins through app.set_role". `account-erasure.test.ts`, "serialises with app.set_role". El script `packages/db/scripts/admin-concurrency.mjs` lo ensaya |
| Las únicas funciones que mencionan `role_audit` son el disparador, la guardia y el borrado | 0022 | `role-audit.test.ts`, la misma prueba de "not reachable" |

* `function-grants.test.ts` cubre en general los permisos de todas las funciones: ninguna es ejecutable por anon ni PUBLIC
  * No tiene un caso con el nombre de `app.set_role`. El caso de `set_role` está en `review-findings.test.ts` y `account-migration.test.ts`
* Borrar una cuenta anonimiza sus filas de `role_audit` (el id de la persona pasa a NULL) y nunca las elimina
  * Lo cubre `account-erasure.test.ts`: la prueba cerca de la línea 100 ("the audit rows stay and are anonymised") y la atómica cerca de la línea 294
  * La regla de que solo el ajuste de `erase_my_account` puede poner un id en NULL está en `role-audit.test.ts`, "append only"
* Un cambio hecho por quien tiene acceso directo a la base de datos (el editor SQL) se registra sin actor, así que ese acceso es tan sensible como el rol de admin. Mira la fila de Supabase más abajo

## La app nunca envía un rol

* Comprobado con una búsqueda el 2026-12-26 sobre `apps`, `packages/shared`, `scripts` y `.github`: el nombre `set_role` no aparece fuera de `packages/db`
* La actualización de perfil que envía la app la arma `toProfileUpdate` en `packages/shared/src/profile.ts`. Nombra nombre visible, idioma, unidades, zona horaria y la opción de ocultar el peso. Nunca un rol
* La base de datos también lo rechaza: el permiso de actualizar `profiles` lista columnas y `role` no es una de ellas
* Guardia: `apps/web/src/default-passwords.test.ts` falla si el nombre `set_role` aparece en un archivo de código fuera de `packages/db` y `supabase/migrations`
  * La búsqueda lee los archivos de código versionados, pruebas incluidas. Una llamada que oculta el nombre (armado por partes, leído de un archivo) no se encuentra, así que la revisión sigue importando
  * El propio archivo de la prueba es el único otro archivo que puede contener el nombre

## Ninguna contraseña por defecto, compartida o temporal en el repositorio

* La prueba es `apps/web/src/default-passwords.test.ts` y el detector es `apps/web/src/lib/password-guard.ts` (una ayuda que ningún código de la app importa). Lee los archivos de texto versionados y falla si encuentra:
  * un literal de contraseña entre comillas en código o configuración: una clave que termina en password, passwd, pwd o passphrase (`DB_PASSWORD="x"`, `user_password: 'x'`, `password: string = "x"`)
  * una línea de env, shell, yaml, ini o Docker con valor: `KEY=value`, `KEY: value`, `- KEY=value`, `ENV KEY value`, `ENV KEY=value`, `ARG KEY=value`
  * una contraseña SQL: `CREATE ROLE ... PASSWORD 'x'`, `ALTER USER ... WITH PASSWORD 'x'`, `ENCRYPTED PASSWORD 'x'`
  * un valor por defecto común (admin, changeme, postgres y parecidos) usado como contraseña
  * una contraseña dentro de una URL de conexión, también con usuario vacío, o como `?password=` o `&password=`
  * en documentos, en inglés y en español, una línea que da el valor de una contraseña temporal, por defecto, inicial, compartida o de fábrica, entre comillas inversas, comillas, negrita o sola
  * bloques de código delimitados en `.md` y `.mdx`, con las mismas reglas que el código
  * un script o ayuda que nombra las llamadas de la API de administración que crean un usuario o fijan una contraseña (`createUser`, `updateUserById` y la ruta REST de los usuarios de administración), en todo archivo de código versionado que no sea una prueba, incluidas las ayudas de extremo a extremo
* Se aceptan como marcadores: vacío, `<nombre>`, `${NOMBRE}`, `${{ secrets.X }}`, `{{ nombre }}`, un `$NOMBRE` en mayúsculas, `$(comando)`, `your-password` y `your_password`. Un `$nombre` en minúsculas es un literal
* Informa el archivo y la línea, nunca el valor
* Omitidos a propósito: los archivos de prueba y las carpetas de extremo a extremo (valores inventados, pero sus ayudas sí se revisan por los nombres de la API de administración), los archivos de bloqueo, los de mensajes i18n y todo archivo JSON
* Los JSON no se revisan. Revisarlos llenaría la guardia de textos de la interfaz como "Contraseña"
* Lista de excepciones: `ALLOWED` en la prueba, vacía hoy. Cada entrada pide el archivo y un motivo, y la prueba comprueba ambos. Una entrada omite el archivo completo, así que úsala solo para un archivo que tenga únicamente datos inventados
* Resultado de la comprobación del 2026-12-26 sobre la línea de [pilot-invitations.es.md](pilot-invitations.es.md) que habla de una contraseña temporal fijada con la API de administración:
  * La línea dice que la persona dueña usa un script local que nunca se versiona
  * Una búsqueda en los archivos versionados no encontró ese script ni ningún valor
  * La prueba lo mantiene así
* Límites de la guardia
  * Busca formas evidentes. Una contraseña armada por partes, codificada (base64, hex) o decodificada al ejecutar no se encuentra
  * Mira una línea a la vez. Un valor en la línea siguiente no se encuentra
  * Un parámetro de línea de comandos como `mysql -p...` o `--password x` no se encuentra
  * Un valor por defecto como `process.env.X ?? "literal"` no se encuentra, porque la clave no va seguida de un literal
  * Una línea comentada en un archivo env se omite, así que un valor real dejado en un comentario no se encuentra
  * Una clave en snake case con una comilla detrás y un espacio antes de los dos puntos se lee como texto, para evitar falsos avisos con un ternario
  * Una palabra suelta en un documento cuenta solo si tiene un dígito o un símbolo, así que una palabra común usada como contraseña en prosa no se encuentra
  * No lee el historial de Git. Si un valor se subió alguna vez, rótalo, mira [secrets-inventory.es.md](secrets-inventory.es.md)
  * No sabe si un literal es real. Lo decide quien revisa, y un dato inventado va en un archivo de prueba
  * La guardia no revisa los paneles, solo el repositorio

## Paneles de administración externos

* Quién es dueño de cada uno y las comprobaciones que anota la persona dueña. Ella llena las dos últimas columnas y la fecha, con la forma `sí, 2026-MM-DD`
* Nunca escribas aquí un correo, un usuario, un id de proyecto ni un valor
* Los pasos están en el issue 136

| Panel | Qué controla | Segundo factor (comprobado por la persona dueña, fecha) | Sin cuenta compartida (comprobado por la persona dueña, fecha) |
| --- | --- | --- | --- |
| Supabase | La base de datos, los ajustes de inicio de sesión, la API de administración, las copias y el editor SQL donde se pueden cambiar roles | sí, 2026-12-27 | sí, 2026-12-27 |
| Vercel | Los despliegues, las variables de entorno y los dominios | sí, 2026-12-27 | sí, 2026-12-27 |
| GitHub | El repositorio, la protección de ramas, Actions, los secretos y quién puede fusionar | sí, 2026-12-27 | sí, 2026-12-27 |
| Correo | El buzón que es dueño de las otras cuentas y recibe sus mensajes de recuperación | sí, 2026-12-27 | sí, 2026-12-27 |
| Brevo | El remitente de los correos de inicio de sesión y recuperación y su clave de API | sí, 2026-12-27 | sí, 2026-12-27 |
| Cloudflare Turnstile | Las claves del CAPTCHA y sus ajustes | sí, 2026-12-27 | sí, 2026-12-27 |

* La cuenta de correo es la llave de todas las demás, porque los mensajes de recuperación llegan ahí. Ponle segundo factor primero
