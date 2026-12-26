English: [backend-attacks.md](backend-attacks.md)

# Ataques directos al backend

* Issue 38, revisado el 2026-12-25. Resultado: no se encontró ningún fallo real y no cambió código de la aplicación
* Una acción del servidor es un endpoint HTTP público, igual que una ruta de API. Todo lo que la pantalla oculta se puede enviar a mano
* El inventario vive en el código: `apps/web/src/security-inventory.ts`. Una prueba falla si existe una acción o una ruta que no esté en la lista
* Relacionado: [security.es.md](security.es.md), [data-model.es.md](data-model.es.md), [auth.es.md](auth.es.md)

## Reglas que sigue toda acción

* Sesión: `supabase.auth.getUser()`, que pregunta a Supabase y no se fía solo del token. Sin sesión redirige a `/login` y se detiene
* Consentimiento: las acciones que escriben empiezan con `assertConsent()` o `requireConsentForAction()` (ADR 0021). Las de nutrición revisan además el interruptor de lanzamiento y las preferencias
* Rol: ninguna acción necesita coach o admin. Cada acción trabaja solo con las filas de la persona con sesión, así que no hay un rol al que subir. Los permisos de coach y admin viven en políticas de la base de datos
* Propiedad: la persona dueña es la sesión, nunca un campo del formulario. La acción añade un filtro por dueño, y la seguridad por filas o una función con `auth.uid()` decide otra vez en la base de datos
* Entradas: todo id se valida con `z.uuid()` antes de usarse. Los demás campos usan los esquemas de `packages/shared`
* Errores: códigos fijos que la pantalla convierte en texto. No se devuelve nada de la base de datos ni de Supabase Auth

## Acciones del servidor

* Todas exigen sesión salvo que la tabla diga pública
* Si no se indica otra cosa, la propiedad la imponen el filtro de la acción y la seguridad por filas de la tabla

| Área | Acciones | Ids | Propiedad en la base de datos | Protección contra abuso |
| --- | --- | --- | --- | --- |
| Entrar y salir (`auth.ts`) | signIn, signUp, requestPasswordReset, signOut (públicas) | ninguno | ninguna, crean o cierran la sesión de quien llama | límites de intentos por cuenta y por dirección en la base de datos (0049), límites de Supabase, CAPTCHA si está activo, misma respuesta para cualquier correo, piloto solo con invitación |
| Cuenta (`account.ts`) | updatePassword, changeEmail, eraseAccount | ninguno | Supabase Auth actúa sobre la persona con sesión, `erase_my_account` usa `auth.uid()` | prueba de la contraseña actual, contador de intentos en la base de datos, CAPTCHA si está activo |
| Cuenta (`sign-out-everywhere.ts`, `consent.ts`, `profile.ts`) | signOutEverywhere, recordConsent, saveProfile | ninguno | solo la sesión, `record_privacy_consent` usa `auth.uid()`, sin permiso de columna para rol o consentimiento | topes y límites de tamaño |
| Chequeo diario (`check-in.ts`) | saveCheckIn, saveWeeklyWeight, deleteCheckIn | checkInId | `save_check_in` usa `auth.uid()`, RLS | ventana de 14 días, topes |
| Ejercicios (`exercises.ts`) | create, update, delete, merge | exerciseId, targetId | RLS solo deja escribir una fila privada propia, `delete_own_exercise` y `merge_own_exercise` son funciones invoker | campo de confirmación, topes |
| Máximos (`maxes.ts`) | add, saveEstimate, correct, delete | exerciseId, barId, correctsId, maxId | RLS, filtro por `user_id` | topes |
| Programas (`programs.ts`, `program-import.ts`) | create, delete, activate, finish, import | programId | `create_program`, `activate_program` y `finish_program` usan `auth.uid()`, las columnas de estado no tienen permiso | límite de texto, topes, un solo programa activo |
| Entrenamientos (`workouts.ts`) | start, startPlanned, addSet, deleteSet, finish, discard | workoutId, programId, workoutLogId, setId, exerciseId, barId, workoutExerciseId | RLS: series solo en el entrenamiento propio, `finish_workout` usa `auth.uid()` | un entrenamiento abierto se retoma, topes |
| Alimentos (`nutrition-foods.ts`) | create, update, delete | foodId | `created_by` es la sesión, `update_food_with_portions` | topes |
| Registro de comidas y agua (`nutrition-log.ts`) | guardar, actualizar y borrar entrada, añadir y borrar agua | entryId, foodId, portionId, waterId | RLS, filtro por `user_id`, el alimento y la porción deben ser propios | topes |
| Menús (`nutrition-menus.ts`, `nutrition-import.ts`) | activate, finish, remove, copiar línea, vista previa, guardar menú | planId, lineId | `activate_meal_plan` y `finish_meal_plan` usan `auth.uid()`, `remove_meal_plan` es invoker, `create_meal_plan` | un solo menú activo, topes, límite de texto |
| Objetivos y preferencias (`nutrition-targets.ts`, `nutrition.ts`, importar objetivos) | guardar, actualizar y borrar objetivo, activar, guardar preferencias | targetId | RLS, filtro por `user_id` | topes |

* Las acciones de nutrición también se niegan si `NUTRITION_ENABLED` no es exactamente `true`, antes de cualquier llamada a la base de datos

## Rutas de API

| Ruta | Métodos | Acceso | Se salta el proxy | Protección |
| --- | --- | --- | --- | --- |
| `/api/csp-report` | POST | pública por diseño | sí | no lee ni guarda datos, cuerpo cortado a 8 KB, solo se registran campos conocidos, 30 líneas de registro por minuto |
| `/auth/callback` | GET | pública | sí | código de un solo uso ligado a la cookie verificadora del navegador, `next` debe quedarse en este sitio, `Cache-Control: no-store` |
| `/{locale}/app/account/export` | POST | con sesión | no | el Origin debe coincidir con el host, solo tipo de contenido de formulario, cuerpo de 4 KB, `getUser()`, prueba de la contraseña actual, 3 exportaciones por hora en la base de datos, el archivo debe llevar el id de quien lo pide |
| `/{locale}/manifest.webmanifest` y `/manifest.webmanifest` | GET | pública | sí | texto público estático, sin sesión y sin cookies |

* Los otros métodos reciben 405 de Next.js, porque solo se exportan los manejadores de la lista
* Redirección abierta: `safeRedirectPath` rechaza `//host`, un esquema, una barra invertida y caracteres de control. El callback construye la dirección con su propio origen
* CSRF: las acciones del servidor son solo POST y Next.js compara Origin y Host. La ruta de exportación revisa el Origin por su cuenta. La cookie de sesión es `SameSite=Lax`
* El proxy es solo la primera pantalla. Renueva la sesión y pone cabeceras, nunca decide el acceso. Cada página privada, acción y ruta revisa la sesión otra vez, y la base de datos decide al final

## Clave service role

* Ningún código de la aplicación ni de los paquetes lee una clave service role. `apps/web` usa la clave anon con la sesión de la persona, y una prueba (`secrets-exposure.test.ts`) falla si hay una clave secreta en código de cliente
* La exportación y el borrado funcionan sin ella, ver [account-export-erasure.es.md](account-export-erasure.es.md)

## Pruebas

* `apps/web/src/backend-attacks.test.ts`
  * La guarda: toda acción exportada y toda ruta están en el inventario con su archivo, métodos y razones, y las exclusiones del proxy coinciden
  * Cada acción que exige sesión, llamada sin sesión y con una redirección que no lanza error, no hace lecturas, escrituras ni llamadas de autenticación
  * Cada campo de id de cada acción, con texto hostil, nunca llega a la base de datos ni a Supabase Auth
  * Un formulario con dueño, rol, estado o fecha de consentimiento falsos nunca los pone en una escritura
  * La ruta de exportación rechaza otro origen y la falta de sesión con códigos fijos. El callback nunca sale del sitio
* `packages/db/src/backend-attacks.test.ts` (PGlite, roles y políticas reales)
  * Bob no lee nada de Alice en las tablas que usa la aplicación, y no puede actualizar, borrar ni plantar una fila por id
  * Bob llama a cada función que usa la aplicación con los ids de Alice. Nada cambia y la respuesta es la misma que para un id que no existe
  * Quien no tiene sesión no puede leer, escribir ni ejecutar esas funciones
* Una acción nueva debe añadirse al inventario. Si no, la guarda falla

## Puntos abiertos

* Límite de frecuencia de las escrituras (issue 100): hecho en la base de datos con triggers por persona y grupo, ventanas de 10 minutos, ver [write-limits.es.md](write-limits.es.md) y el ADR 0045. Los borrados, los cambios de rol y consentimiento y las lecturas no cuentan. `/api/csp-report` tiene un tope por instancia, en memoria
* La guarda lee el código con patrones. Una acción exportada de una forma que no ven requiere a quien revisa
* El resultado va al boletín de ciberseguridad. Sin ADR: no cambió ninguna decisión
