English: [account-export-erasure.md](account-export-erasure.md)

# Exportar y borrar la cuenta, y auditoría de roles

* Decisión: [ADR 0011](adr/0011-account-export-and-erasure-without-a-service-key.md)
* Migración: `packages/db/drizzle/0022_account_export_erasure.sql`

## Resumen

* La persona puede descargar todos sus datos en un archivo JSON (hasta 3 veces por hora) y borrar su cuenta de forma permanente. La web no usa llave de servicio
* Los dos pasos piden la contraseña actual y un inicio de sesión reciente que verifica la base de datos. Borrar pide además escribir una frase
* Los cambios de rol quedan en un registro que solo se agrega y que solo leen los admins. Los admins tienen una lista de soporte con campos básicos
* No controlamos los respaldos del proveedor de alojamiento

## Exportar

* Pantalla: `/{locale}/app/account`, sección "Tus datos"
  * El formulario envía la contraseña actual con `fetch` a `POST /{locale}/app/account/export` y guarda la respuesta como archivo en el navegador
* Ruta: `apps/web/src/app/[locale]/app/account/export/route.ts`. Orden de las comprobaciones:
  * El Origin coincide con el host
  * El cuerpo es un formulario urlencoded pequeño
  * El token del CAPTCHA, cuando el CAPTCHA está activo
  * La persona se confirma con `getUser()`
  * La contraseña actual se comprueba detrás del contador de 5 por 30 minutos, con un inicio de sesión en un cliente que no guarda nada
  * Luego `rpc("export_my_data")` en ese cliente
* Respuesta: `200` con `Content-Disposition: attachment; filename="gym-export-YYYY-MM-DD.json"`, `Cache-Control: no-store` y `X-Content-Type-Options: nosniff`
* Un fallo responde solo `{ "error": "<código>" }` con un estado:
  * `400 invalid_input`, `400 captcha_required`, `400 captcha_failed`
  * `401 unauthenticated`
  * `403 bad_origin`, `403 wrong_password`, `403 recent_sign_in`
  * `413 too_large`, y `413 invalid_input` cuando el cuerpo pasa de 4 KiB
  * `429 locked`, `429 rate_limited`, `429 export_limited`. `Retry-After` se envía con `locked` y `export_limited`
  * `503 timeout`: la base de datos cortó la función en su tiempo límite de sentencia (`57014`). No se exporta ni se cuenta nada
  * `503 unavailable` y `500 failed`
  * Cuando se rechaza el CAPTCHA y la llave del sitio no está definida, la respuesta es `503 unavailable` y no `400 captcha_failed` (`captchaRefusalAnswer`)
* Nada del documento se registra. Un fallo registra solo el código de error de Postgres
* La sesión temporal de la comprobación se cierra justo después de la llamada (`signOut({ scope: "local" })`)
  * La sesión de la persona en el navegador no se toca, y las otras sesiones no se cierran
* El archivo se envía en trozos de 64 KiB con su longitud. La ruta permite 30 segundos (`maxDuration`)
  * La base de datos todavía arma un documento en memoria, por eso el tope de 8 MiB
* Función de la base de datos: `public.export_my_data()`, SECURITY INVOKER, sin parámetros. El encabezado de la migración lista las guardas y las consultas de auditoría

### Documento, versión de formato 1

* Nivel superior: `format`, `format_version`, `exported_at`, `user_id`, `profile`
* La fila `profile` incluye el consentimiento de privacidad (`privacy_consent_at`, `privacy_notice_version`, migración 0023). Es nulo en las cuentas creadas antes del aviso
* Listas:
  * `programs`, cada uno con `phases`, `weeks` > `workouts` > `sections` > `lines`, `run_plan` y `plan_revisions`
  * `workout_logs`, cada uno con `sets` y `prescriptions`
  * `one_rep_maxes`, donde la cadena de correcciones se conserva con `corrects_id`
  * `daily_check_ins`, cada uno con `discomforts`. Las filas se exportan con `to_jsonb`, así que una columna nueva no pide cambios en la función
  * `body_metrics`, `goals`, `test_results`, `run_logs`, `health_samples`, `bars`
  * `private_exercises` (con `translations`) y `custom_foods`
  * `coach_links`, con `my_side` y sin el id de la otra persona
  * Nutrición (migraciones 0038 y 0039):
    * `food_logs`, `nutrition_targets`, `food_portions` y `water_logs`
    * `nutrition_preferences` (una lista de a lo sumo una fila)
    * `meal_plans`, cada uno con sus `items`
* Las líneas y las series llevan `exercise_slug`, así que el archivo se lee sin la biblioteca
* El slug solo se da para ejercicios públicos y los privados de la persona (migración 0024). Cualquier otro ejercicio da `null`
* No incluye: `auth_attempts`, `role_audit`, `erasure_tombstones`, la biblioteca pública de ejercicios, las barras del sistema ni nada que pertenezca a otra persona
* Las filas conservan las columnas de la base de datos. Los números y las fechas son como PostgreSQL los escribe en JSON. Las unidades son las guardadas (kilogramos), no las que se ven en pantalla
* Cuando agregues una tabla con datos personales, haz las tres cosas, o la prueba falla:
  * Agrégala a `export_my_data` en una migración nueva
  * Agrégala a `packages/db/src/testing/person-data.ts`
  * Agrégala al mapa de `packages/db/src/account-export.test.ts`
* Sube `format_version` solo cuando una clave existente cambie de forma

### Límites

* 3 exportaciones por cuenta por hora. El contador es `auth_attempts` con la acción `export_data`. Nada lo reinicia salvo el fin de la ventana
* El tamaño se mide antes de armar nada:
  * A lo sumo 50000 filas y a lo sumo 500 revisiones de plan
  * Una estimación y un documento final de a lo sumo 8 MiB
  * La estimación es el tamaño guardado de las filas multiplicado por dos, y la longitud del texto en las revisiones de plan
* Demasiado grande es una respuesta y no un error. La base de datos devuelve la clave `export_too_large` y la ruta responde HTTP 413 con el código `too_large` y sin archivo
  * Cuenta como una de las tres exportaciones
  * Una excepción desharía el contador y haría gratis repetir la medición
  * Los errores antes de cualquier trabajo (sin inicio de sesión reciente, límite alcanzado) no cobran nada
* 50000 filas es conservador, porque con SECURITY INVOKER la seguridad por filas corre por cada fila y las políticas de las tablas grandes llaman funciones de apoyo
  * Sale de leer las políticas, no de medir una cuenta grande. Mide una cuenta generada en gym-dev antes de subirlo
* La API de Supabase tiene un tiempo límite de sentencia para los roles con sesión. Una exportación muy grande podría alcanzarlo antes del tope
  * La ruta entonces responde `503 timeout` con un mensaje traducido
  * Un reintento después de un tiempo agotado igual gasta un intento de la comprobación de contraseña (5 por 30 minutos), aunque la exportación no se cuente

## Borrar

* Pantalla: `/{locale}/app/account`, sección "Eliminar mi cuenta". Muestra qué se borra y qué no, y pide una frase escrita y la contraseña actual
* Acción: `eraseAccountAction` en `apps/web/src/app/actions/account.ts`. Orden:
  * Forma del formulario
  * Frase del idioma de la pantalla (no gasta nada)
  * `getUser()`
  * Token del CAPTCHA, cuando el CAPTCHA está activo
  * Contraseña actual detrás del contador
  * `rpc("erase_my_account")`
  * Cerrar sesión y luego redirigir a `/{locale}/account-deleted`
* Función de la base de datos: `public.erase_my_account()`, SECURITY DEFINER, sin parámetros, solo `auth.uid()`
  * Una transacción: inicio de sesión reciente, candado de aviso, candado de fila, revisión del último admin, `role_audit` anonimizado, el id y la fecha escritos en `erasure_tombstones`, `DELETE FROM auth.users`
* Errores:
  * `55000`: último admin. La persona debe nombrar otro admin primero
  * `28000`: sin inicio de sesión con contraseña en los últimos 60 segundos
  * `P0002`: cuenta no encontrada. La acción lo toma como hecho, porque la cuenta ya no existe (por ejemplo un segundo clic)
  * Un error sin código (tiempo agotado, conexión reiniciada): la acción no puede saber si se confirmó, así que la persona ve un mensaje neutro
* Pruebas en `packages/db/src/account-erasure.test.ts`
  * Crean datos en todas las tablas para dos personas, borran a una y comparan una foto de cada tabla del esquema `public` antes y después
  * No queda ninguna fila ni id de la persona borrada, y nada de la otra persona cambió
  * También cubren casos de tokens robados, llamadas anónimas, el último admin, diez llamadas a la vez, un fallo a la mitad, un entrenador con clientes y el token fantasma de una cuenta borrada

### Qué se borra y qué no

* Se borra, todo por `ON DELETE CASCADE`:
  * La cuenta, el perfil y cada fila que depende de ellos
  * Los dos lados de los vínculos con entrenador, las barras, los ejercicios privados, los alimentos propios y sus porciones
  * Registro de comidas, registro de agua, objetivos y preferencias de nutrición (migración 0038), y menús con sus líneas (migración 0039)
* Se queda con la otra persona: los programas que un entrenador hizo para un cliente. El creador queda vacío
  * Las líneas de esos programas que usan un ejercicio privado del entrenador borrado desaparecen
* Se anonimiza: las filas de `role_audit`. El id de la persona pasa a NULL y los roles y las fechas se quedan
  * Solo el borrado de esa persona puede hacerlo. La guarda de la tabla revisa el ajuste `app.erasing_user`
* Se conserva a propósito, la única fila que guarda el id: `erasure_tombstones` tiene el id opaco y la fecha del borrado (migración 0048, [ADR 0042](adr/0042-erasure-log-for-restores.es.md))
  * Para qué: volver a borrar la cuenta tras restaurar un respaldo más antiguo, ver [backups.es.md](backups.es.md). Nada más, ni correo ni nombre
  * La leen las administradoras del servicio, nadie la escribe por la API y se purga a mano a los 180 días más o menos. Una copia `erasures.log` queda junto a los respaldos, fuera de la base de datos. La regla de retención única está en [backups.es.md](backups.es.md)
  * LEGAL: la base legal, el plazo y la redacción del aviso esperan la revisión legal (issues 21 y 70)
* Mejor esfuerzo: las filas de la persona en `auth.audit_log_entries` y `auth.flow_state` también se borran, cada una en una subtransacción
  * Un permiso que falta nunca bloquea el borrado. Lanza un NOTICE sin datos personales y esas filas se quedan
* No está en la exportación a propósito: las filas de `role_audit` sobre la persona
  * Una línea del programa de un cliente que usa un ejercicio privado de un entrenador tiene `exercise_slug: null` en la exportación del cliente
* Fuera de nuestro control:
  * Los respaldos y la recuperación a un punto en el tiempo del proveedor de alojamiento
  * Los registros del proveedor de alojamiento y del CDN
  * El proveedor de correo, con los mensajes ya enviados y sus registros
  * Los archivos que la persona descargó
  * El aviso de privacidad debe decirlo, con la retención del proyecto real

### Comprobación en el proyecto real, una vez, con una cuenta desechable

* Ejecuta la última consulta de auditoría del encabezado de la migración. Comprueba que el rol de migraciones puede borrar de `auth.users`, y debe decir `true`
* Crea una cuenta, agrega un entrenamiento, un máximo y un check-in, expórtala y lee el archivo
* Borra la cuenta. En el editor SQL, confirma que no queda ninguna fila con ese id en `public`
  * Confirma que `auth.users`, `auth.identities`, `auth.sessions` y `auth.refresh_tokens` tampoco tienen ninguna
* Abre el archivo en un teléfono y en una laptop. Confirma que los claims del inicio de sesión traen `amr` con el método `password`
  * Si no, la exportación y el borrado responden "se requiere un inicio de sesión reciente"

## Auditoría de roles y lista de soporte

* `public.role_audit` solo se agrega y solo la leen los admins
  * Un disparador en `profiles` la escribe en cada cambio de rol, desde la app o desde SQL
  * El actor queda vacío cuando el cambio se hace fuera de la API
* No existe permiso ni política de insert, update o delete para nadie
  * Un disparador rechaza deletes, truncates y todo update salvo la anonimización, incluso para el dueño de la base de datos
  * Eliminar la tabla o desactivar el disparador sigue siendo posible para el dueño y se ve en el historial de migraciones
* Un actor puede cambiar a lo sumo 100 roles por hora
* `public.admin_support_profiles(limit, offset)` devuelve id, role, created_at, display_name y locale
  * Solo para admins, y un error para cualquier otra persona. A lo sumo 100 filas por llamada
  * Todavía no hay pantalla. Cuando exista debe mostrar el nombre como texto no confiable
* `app.set_role` toma un candado de aviso, vuelve a revisar al admin después y se niega a dejar la base de datos sin admin
* Una restauración o un reinicio que ejecuta `TRUNCATE` en las tablas públicas falla en `role_audit` a propósito, porque su disparador lo rechaza
  * Restaura la tabla junto con las demás, o desactiva sus disparadores en ese paso y vuelve a activarlos, y escríbelo en el runbook
* Para leer el registro como admin, ejecuta `SELECT * FROM public.role_audit ORDER BY changed_at DESC` por la API con la sesión del admin

## Límites conocidos

* Sin llave de servicio no se puede trabajar en nombre de quien no puede iniciar sesión. Quien perdió la contraseña usa primero el flujo de restablecer
* Quien entra solo con un enlace mágico no puede exportar ni borrar hasta que fije una contraseña
* El motivo de un cambio de rol siempre queda vacío, porque `app.set_role` no tiene parámetro para él
* Si la respuesta del borrado se pierde, la acción no puede saber si se confirmó
  * La persona ve un mensaje neutro: no pudimos confirmarlo, intenta iniciar sesión, y si no puedes, la cuenta se borró
* PGlite no puede ejercitar los candados de dos admins a la vez, así que las pruebas unitarias revisan que el candado exista y los resultados en secuencia
  * `packages/db/scripts/admin-concurrency.mjs` ensaya el cruce en un PostgreSQL 17 local, ver el ADR 0011
  * Pruébalo en gym-dev con dos sesiones antes del piloto
* El access token de una cuenta borrada sigue siendo válido hasta que vence, pero no tiene nada que leer y no puede escribir
