English: [data-model.md](data-model.md)

# Modelo de datos y seguridad por fila

* Referencia de la base de datos en `packages/db`: tablas, reglas de acceso, funciones, límites y cómo ampliarlas
* Fuentes de verdad: `packages/db/src/schema.ts`, los archivos SQL de `packages/db/drizzle` (migraciones 0000 a 0047) y las pruebas en `packages/db/src`
* La base de datos es PostgreSQL en Supabase, con Drizzle para el esquema. Ver ADR 0004, ADR 0005 y ADR 0006
* Guía del paquete: [packages/db/README.es.md](../packages/db/README.es.md)

## Principios

* Los datos prescritos y los datos realizados nunca comparten tabla
* La carga prescrita se guarda como porcentaje del 1RM. Los kilogramos se calculan al leer el plan
* Los datos realizados guardan los kilogramos reales, así el historial no cambia cuando cambia un 1RM
* Los pesos se guardan en kilogramos como carga total, con la barra incluida, y con tres decimales
* Cuando se escribe un peso, también se guardan el valor y la unidad escritos, así 135 lb se muestra como 135 lb
* Las distancias se guardan en kilómetros. La conversión ocurre en la interfaz
* Las barras son datos: cada persona puede fijar el peso real de su propia barra
* Una fecha que pertenece a un día es una columna `date` en la zona horaria de la persona. Un instante es un `timestamptz`
* Toda tabla con datos personales tiene seguridad por fila (RLS). El acceso se hace cumplir en la base de datos, nunca solo en middleware
* Borrar una cuenta borra todos sus datos
* Las traducciones del contenido de ejercicios viven en su propia tabla, una fila por idioma

## Esquemas

* `public` contiene las 35 tablas y las funciones que la app puede llamar
* `app` contiene funciones de apoyo usadas por políticas y disparadores. Nunca se expone por la API
* `app` tiene `USAGE` solo para `authenticated` (migración 0001). `anon` no tiene privilegios sobre ninguna tabla ni función
* Regla para una función nueva: si la app la llama, va en `public`. Si solo la llama una política o un disparador, va en `app`

## Tablas por área

### Identidad y roles

* `profiles`: una fila por cuenta, con el mismo id del usuario de autenticación. Rol, nombre, idioma, unidades, estatura, fecha de nacimiento, sexo, zona horaria, consentimiento de privacidad
* `coach_clients`: el vínculo entre un coach y una persona cliente, con un estado y los alcances que la persona permite

### Programas y datos prescritos

* `programs`: un programa de entrenamiento de una persona. `created_by` es la persona o el coach que lo hizo. Un programa activo por persona
* `program_phases`: fases de un programa (strength, deload, power, peak, test, holiday, custom)
* `program_weeks`: semanas de un programa, con kilómetros de carrera objetivo, nivel de core y una etiqueta libre
* `workouts`: un día planeado dentro de una semana
* `workout_sections`: secciones de un entrenamiento (warmup, plyometric, strength, core, sprint, neck, mobility)
* `workout_exercises`: las líneas de prescripción. Series, repeticiones, medida, regla de carga, tipo de carga, descanso y las columnas del grupo de ejercicios
* `run_plans`: la carrera prescrita para un entrenamiento
* `one_rep_maxes`: máximos que escribe la persona. No son una prescripción, pero las cargas prescritas por porcentaje se calculan con ellos
* `goals`: metas de una persona, opcionalmente ligadas a un programa
* `test_results`: resultados de pruebas, opcionalmente ligados a un programa
* `plan_revisions`: propuestas para adaptar un programa, guardadas como json con un estado

### Datos realizados

* `workout_logs`: un entrenamiento hecho por la persona. Solo un entrenamiento abierto a la vez por persona
* `set_logs`: las series hechas, con carga real, barra, repeticiones y esfuerzo
* `workout_log_prescriptions`: una copia de las líneas de prescripción, guardada al terminar el entrenamiento, para que ediciones posteriores no cambien la comparación
* `run_logs`: carreras hechas por la persona

### Check-in y cuerpo

* `daily_check_ins`: datos subjetivos de un día: sueño, esfuerzo de la sesión, tolerancia digestiva, notas
* `check_in_discomforts`: zonas con molestia y una intensidad, por check-in
* `body_metrics`: peso y grasa corporal de un día. El peso del check-in se guarda aquí en kilogramos
* `health_samples`: muestras de una plataforma de salud (Apple Health o Health Connect), únicas por persona, fuente e id externo

### Biblioteca de ejercicios

* `exercises`: los ejercicios públicos no tienen dueño. Los privados pertenecen a una persona
* `default_measure` y `default_load_rule` dan valores iniciales para una línea o una serie (migración 0037)
* `exercise_translations`: nombre, descripción e indicaciones, una fila por ejercicio e idioma
* `bars`: barras del sistema (sin dueño) y barras de una persona

### Nutrición

* Lee primero [nutrition.es.md](nutrition.es.md). Todas las tablas de nutrición son solo del dueño
* `foods`: alimentos propios de una persona, con valores por 100 g, todos opcionales
* `food_portions`: porciones con nombre de un alimento y sus gramos
* `food_logs`: alimentos comidos (realizado). Los valores son una copia hecha al registrar
* `water_logs`: una fila por cada agua agregada (realizado)
* `nutrition_targets`: objetivos por fecha de inicio y día de la semana opcional (prescrito)
* `nutrition_preferences`: nutrición activada o no, ocultar calorías, ocultar macros. Si falta la fila, está apagada
* `meal_plans`: un menú prescrito, con un estado. Un menú activo por persona
* `meal_plan_items`: las líneas de un menú

### Auditoría e intentos

* `role_audit`: registro solo de agregado de cada cambio de rol
* `auth_attempts`: contadores de verificaciones de contraseña y de exportaciones. Sin política y sin permisos para los roles de la API
* `erasure_tombstones`: el `user_id` opaco y `erased_at` de cada cuenta borrada, nada más. Sin clave foránea. Solo la escribe `erase_my_account()` y la purga `purge_erasure_tombstones()` (migración 0048, [ADR 0042](adr/0042-erasure-log-for-restores.es.md))
* `auth_throttle`: hashes con clave de un correo o una dirección con contadores de inicios de sesión fallidos y solicitudes de recuperación, migración 0049. Sin relación con una persona, sin política y sin permisos
* `write_throttle`: una fila por persona y grupo con un conteo de escrituras, el inicio de una ventana de 10 minutos y la última transacción que contó, migración 0050 ([ADR 0046](adr/0046-write-rate-limit-in-the-database.es.md)). `user_id` con cascada, así que un borrado la quita. Sin política, sin permisos, fuera de la exportación
* `known_devices` y `device_secrets`: las familias de navegador desde las que una persona inició sesión, para el aviso de dispositivo nuevo, migración 0053 ([ADR 0040](adr/0040-new-device-notice.es.md)). `known_devices` guarda un hash SHA-256 con sal y la primera fecha, nunca el agente de usuario, una IP ni un lugar, como máximo 20 por persona. `device_secrets` guarda la sal aleatoria y la hora del último aviso, en una tabla aparte para que la sal nunca esté junto a los hashes. `user_id` con cascada, así que un borrado de cuenta quita ambas. Quedan fuera de la exportación a propósito: un hash y una sal no le dicen nada a la persona

### Enumeraciones

* `schema.ts` define 29 enumeraciones, por ejemplo `role`, `coach_scope`, `program_status`, `load_rule` y `meal`
* Una enumeración no puede perder un valor. `nutrition_source` y el valor `nutrition` de `coach_scope` siguen en los tipos, pero nada puede usarlos
* Las migraciones se aplican en una sola transacción, así que una migración no puede agregar un valor de enumeración y usarlo en la misma corrida. Crea un tipo nuevo

## Diagrama

* Las líneas punteadas son copias sin llave foránea, hechas a propósito para que el historial sobreviva a ediciones y borrados
* Los grupos de ejercicios (superseries) son columnas de `workout_exercises` y `workout_log_prescriptions`, no una tabla

```mermaid
erDiagram
  profiles ||--o{ coach_clients : "coach"
  profiles ||--o{ coach_clients : "client"
  profiles ||--o{ bars : owns
  profiles ||--o{ exercises : "created by"
  bars |o--o{ exercises : "default bar"
  exercises ||--o{ exercise_translations : "named in"
  profiles ||--o{ programs : owns
  profiles ||--o{ programs : "created by"
  programs ||--o{ program_phases : has
  programs ||--o{ program_weeks : has
  program_phases |o--o{ program_weeks : groups
  program_weeks ||--o{ workouts : plans
  workouts ||--o{ workout_sections : "split in"
  workout_sections ||--o{ workout_exercises : contains
  exercises ||--o{ workout_exercises : prescribed
  workouts ||--o| run_plans : "may be"
  programs ||--o{ plan_revisions : adapts
  programs ||--o{ goals : targets
  programs ||--o{ test_results : tests
  profiles ||--o{ goals : sets
  profiles ||--o{ test_results : records
  profiles ||--o{ one_rep_maxes : has
  exercises ||--o{ one_rep_maxes : measured
  bars |o--o{ one_rep_maxes : "bar used"
  one_rep_maxes ||--o| one_rep_maxes : corrects
  profiles ||--o{ workout_logs : performs
  workouts |o--o{ workout_logs : "performed as"
  workout_logs ||--o{ set_logs : records
  exercises ||--o{ set_logs : performed
  bars |o--o{ set_logs : "bar used"
  workout_exercises |o--o{ set_logs : "answered by"
  workout_logs ||--o{ workout_log_prescriptions : "saved at finish"
  workout_exercises ||..o{ workout_log_prescriptions : "copy, no key"
  profiles ||--o{ run_logs : performs
  workouts |o--o{ run_logs : "performed as"
  profiles ||--o{ body_metrics : measures
  profiles ||--o{ daily_check_ins : reports
  daily_check_ins ||--o{ check_in_discomforts : has
  profiles ||--o{ health_samples : syncs
  profiles ||--o{ foods : creates
  foods ||--o{ food_portions : has
  profiles ||--o{ food_logs : eats
  foods |o--o{ food_logs : "used in"
  meal_plan_items ||..o{ food_logs : "copy, no key"
  profiles ||--o{ water_logs : drinks
  profiles ||--o{ nutrition_targets : has
  profiles ||--o| nutrition_preferences : sets
  profiles ||--o{ meal_plans : owns
  meal_plans ||--o{ meal_plan_items : has
  foods |o--o{ meal_plan_items : "used in"
  profiles ||--o{ auth_attempts : counts
  profiles ||..o{ role_audit : "target or actor, no key"
```

## Prescrito y realizado

* Prescrito: `programs` y sus tablas hijas, `plan_revisions`, `nutrition_targets`, `meal_plans`, `meal_plan_items`
* Realizado: `workout_logs`, `set_logs`, `run_logs`, `food_logs`, `water_logs`, `body_metrics`, `daily_check_ins`
* Una fila realizada nunca necesita la prescripción para seguir siendo válida. `set_logs.planned_line_id` y `food_logs.plan_item_id` son copias de uuid sin llave foránea
* Un disparador llena la regla de carga y el lado de una serie a partir de la línea que responde, o `total` y no por lado para una serie libre
* `workout_log_prescriptions` guarda la línea, el 1RM del día y la carga prescrita en kilogramos
* El contenido lo llena solo el disparador `fill_log_prescription`. El dueño solo puede nombrar la línea, y solo mientras el registro está abierto. `public.finish_workout` borra y recrea las filas
* En un entrenamiento terminado no se puede insertar, mover ni borrar una serie, y el entrenamiento no se puede reabrir (migraciones 0034 y 0036, ADR 0024)
* Un entrenamiento terminado también conserva sus horas y su `id` (migraciones 0046 y 0047)
* El día de un registro se limita desde el inicio de su rutina hasta hoy, y un registro terminado lo conserva (migración 0044, ADR 0035, ver [workout-log.es.md](workout-log.es.md#registrar-una-sesión-pasada))
* Las repeticiones, la carga y el RPE de las series existentes, y las notas y el esfuerzo del registro, todavía se pueden editar. El ADR 0024 acepta este límite
* Solo un entrenamiento abierto puede ser borrado por su dueño
* Los valores de un alimento se copian a `food_logs` al registrar. Editar o borrar un alimento no cambia ninguna fila del registro

## Roles y quién puede leer qué

* `user`: el rol de toda cuenta nueva. `handle_new_user` crea el perfil al registrarse
* `coach`: lo asigna un admin. Un coach lee a una persona cliente solo mediante un vínculo `accepted` que incluya el alcance, y solo mientras siga siendo coach
* `admin`: gestiona roles, la biblioteca pública de ejercicios y las barras del sistema. Un admin no puede leer perfiles, datos de entrenamiento ni de salud de otras personas
* Las visitas anónimas no tienen acceso a nada
* El rol nunca se toma de metadatos que la persona pueda editar. `profiles.role` no tiene permiso `UPDATE`. Solo `app.set_role` lo cambia

### Vínculos con coach

* Solo una persona con rol coach puede crear un vínculo, hacia otra persona, y empieza como `pending`
* La persona cliente actualiza `status`, `scopes` y `responded_at`. El coach no puede aceptar un vínculo ni ampliar sus alcances
* La persona cliente puede borrar cualquier vínculo. El coach puede borrar un vínculo `pending` o `accepted`
* Alcances permitidos: `training`, `body_metrics`, `health_samples`. El valor `nutrition` sigue en la enumeración, pero un CHECK lo rechaza en `scopes` (migración 0038)
* Una persona cliente puede tener como máximo 5 solicitudes pendientes, y un coach como máximo 50 solicitudes pendientes
* Dejar el rol de coach borra todos los vínculos de ese coach. Revocar un vínculo surte efecto en la siguiente consulta

### Matriz

* Notación: dueño = la persona dueña de los datos. Coach = un coach con vínculo aceptado que incluye el alcance. Admin = una persona con rol admin
* `profiles`
  * El dueño lee la fila y actualiza las columnas de ajustes: fecha de nacimiento, nombre, unidad de distancia, estatura, ocultar peso, idioma, sexo, zona horaria, unidad de peso
  * El coach lee la fila cuando el vínculo está aceptado y tiene al menos un alcance. El admin solo lee su propia fila
  * El admin lista perfiles con `public.admin_support_profiles`, que devuelve solo id, role, created_at, display_name y locale
* `coach_clients`: el coach y la persona cliente leen sus vínculos. El admin lee todos los vínculos
* `programs`, `program_phases`, `program_weeks`, `workouts`, `workout_sections`, `workout_exercises`, `run_plans`
  * El dueño lee y escribe
  * El coach con alcance `training` lee. Un coach escribe solo los programas que él creó para esa persona, con origen `coach`
  * Admin: sin acceso
  * En `programs` solo se actualizan `name` y `goal`, y un programa nuevo es un borrador sin fechas (migración 0045)
* `plan_revisions`: escribe el dueño del programa. Leen el dueño y el coach con `training`
* `goals`, `test_results`, `one_rep_maxes`, `workout_logs`, `set_logs`, `run_logs`
  * El dueño lee y escribe
  * El coach con alcance `training` solo lee. Un coach no puede escribir registros
* `workout_log_prescriptions`: lee el dueño. Insertar y borrar solo mientras el registro está abierto. Un coach no tiene acceso
* `body_metrics`: escribe el dueño. Lee el coach con alcance `body_metrics`
* `health_samples`: escribe el dueño. Lee el coach con alcance `health_samples`
* `daily_check_ins`, `check_in_discomforts`: solo el dueño. Ningún alcance los cubre (ADR 0010)
* Tablas de nutrición (`foods`, `food_portions`, `food_logs`, `water_logs`, `nutrition_targets`, `nutrition_preferences`, `meal_plans`, `meal_plan_items`)
  * Solo el dueño. Sin política de coach y sin política de admin
  * El alcance `nutrition` no está permitido para coaches (ADR 0029 y ADR 0030)
* `exercises`, `exercise_translations`: toda persona con sesión lee las filas públicas y sus filas privadas. El dueño escribe las filas privadas. El admin escribe las filas públicas
* `bars`: toda persona con sesión lee las barras del sistema y las propias. El dueño escribe sus barras. El admin escribe las barras del sistema
* `role_audit`: lee el admin. Nadie escribe por la API
* `auth_attempts`: sin política y sin permisos. Solo las funciones de abajo la tocan
* `erasure_tombstones`: seguridad por filas activada, no forzada. Lee el admin. Nadie escribe por la API. Anon no tiene nada
* `auth_throttle`: sin política y sin permisos. Solo `check_auth_throttle` y `record_auth_failure` la tocan
* `write_throttle`: sin política y sin permisos. Solo la función de trigger `app.limit_write_rate` la toca
* `known_devices` y `device_secrets`: sin política y sin permisos. Solo la función `public.register_device` las toca, para la persona de la sesión

### Reglas de las políticas

* La migración 0051 (issue 130, ADR 0041) no cambia ninguna tabla y no agrega columnas, políticas ni funciones. Reemplaza `app.coach_can`, `app.set_role`, `admin_support_profiles` y las políticas `coach_clients_select`, `profiles_select` y `role_audit_select` para que también exijan el claim `aal2` del token. La cantidad de políticas es la misma. El segundo factor vive en Supabase Auth, nada de él está en nuestro esquema
* En la migración 0041 la base de datos tiene 155 políticas: 126 permisivas y 29 restrictivas. Las políticas de escritura son una por acción, nunca `FOR ALL`
* Las políticas restrictivas `*_refs_*` comprueban que un ejercicio, barra, alimento, programa o fase referenciado sea visible para quien llama. Una llave foránea sola acepta cualquier id
* Los permisos son por columna donde una columna debe quedar de solo lectura, por ejemplo `user_id` y `logged_on` no se pueden actualizar en `food_logs`
* Los privilegios por defecto de `anon` y `authenticated` están revocados (migración 0001). Una tabla sin permisos está cerrada
* Un disparador de evento (`app.enforce_rls`) activa RLS en toda tabla creada en `public` con `CREATE TABLE`, `CREATE TABLE AS` o `SELECT INTO`
* El disparador de evento no cubre vistas, así que no crees vistas en `public`
* Las funciones de búsqueda no devuelven nada si quien llama no puede leer el programa, así que no sirven para averiguar de quién es un id

## Funciones

* En la migración 0047 hay 71 funciones: 52 en `app` y 19 en `public`. 44 se pueden llamar y 27 son funciones de disparador
* Toda función tiene un `search_path` vacío. `anon` y `PUBLIC` no pueden ejecutar ninguna (migración 0020, revisado por `function-grants.test.ts`)
* `authenticated` puede ejecutar las 44 funciones llamables. No puede ejecutar ninguna de las 27 funciones de disparador
* Las funciones de `public` no reciben el dueño como argumento. La persona siempre es `auth.uid()`

### Funciones públicas (las llama la app)

* `create_program(p_name, p_goal, p_plan)`: invoker. Crea un programa con su árbol en una transacción. Los topes están en la sección de límites
* `activate_program(p_program, p_starts_on)`: definer. Activa un programa y termina el anterior (migración 0045, ADR 0036)
* `finish_program(p_program)`: definer. Estas dos son la única vía por la que un rol de la API escribe `status`, `starts_on` y `ends_on` de un programa
* `finish_workout(p_log)`: invoker. Termina un entrenamiento abierto y guarda la copia de la prescripción
* `save_check_in(...)`: invoker. Guarda un check-in con sus molestias, para un día dentro de la ventana
* `delete_own_exercise(p_exercise)` y `merge_own_exercise(p_own, p_public)`: invoker. Atómicas, con las políticas de quien llama (ADR 0023)
* `create_meal_plan(p_plan)`: invoker. Crea solo un menú en borrador
* `remove_meal_plan(p_plan)`: invoker
* `update_food_with_portions(p_food)`: invoker. Edita un alimento propio y sus porciones en una transacción
* `export_my_data()`: invoker. Ver la sección de exportación
* `activate_meal_plan(p_plan, p_starts_on)` y `finish_meal_plan(p_plan)`: definer. Escriben `status`, `starts_on` y `ends_on`, que los roles de la API no pueden actualizar (migración 0040)
* `begin_password_attempt(p_action)` y `begin_export_attempt()`: definer. Cuentan intentos en `auth_attempts`
* `check_auth_throttle(p_action, p_account_key, p_client_key)` y `record_auth_failure(...)`: definer, abiertas a anon a propósito, ver ADR 0044
* `app.limit_write_rate(grupo)`: función de trigger, definer, cerrada a todo rol de la API. Trigger por sentencia en las tablas que una persona escribe. Cuenta una escritura por transacción para `auth.uid()` y rechaza sobre el límite con el SQLSTATE `GY429`, ver [write-limits.es.md](write-limits.es.md)
* `erase_my_account()`: definer. Ver la sección de borrado
* `purge_erasure_tombstones(p_older_than_days)`: definer, solo admin. Borra las filas del registro de borrados de al menos 180 días de antigüedad y devuelve cuántas
* `record_privacy_consent(p_version)`: definer. Escribe el consentimiento solo cuando el perfil no tiene ninguno (ADR 0021)
* `pending_coach_requests()`: definer. Lista las solicitudes pendientes de quien llama como cliente
* `admin_support_profiles(p_limit, p_offset)`: definer. Solo admin, como máximo 100 filas por llamada

### Funciones de apoyo en app (las llaman políticas y funciones)

* Invoker: `bar_visible`, `exercise_visible`, `food_visible`, `canonical_time_zone`, `profile_today`, `in_check_in_window`, `signed_in_within`, `percent_load_kg`, `phase_in_program` (migración 0054)
* Definer, para leer tablas sin recursión: `is_admin`, `is_coach`, `coach_can`, `can_read_program`, `can_write_program`, `program_user`
* Definer, búsquedas del padre: `program_of_week`, `program_of_workout`, `program_of_section`, `program_of_workout_exercise`, `user_of_workout_log`
* Definer, comprobaciones de un registro: `line_fits_log`, `log_links_ok`
* Definer, usadas por el borrado y la unión de ejercicios: `own_exercise_use`, `repoint_log_prescriptions` (ADR 0023)
* Definer: `set_role(target, new_role)`. Comprueba `is_admin()` por sí misma, así que solo un admin cambia un rol
* Todas se conceden solo a `authenticated`

### Funciones de disparador

* Definer: `handle_new_user`, `erase_user_data`, `audit_role_change`, `limit_program_rows`, `limit_pending_coach_requests`, `enforce_rls`
* Invoker: `check_exercise_group`, `fill_log_prescription`, `keep_program_parent`, `no_reopen_log`, `check_finished_workout_times`, `check_finished_workout_id`, `check_workout_log_day`, `normalize_profile_time_zone`, `one_rep_max_corrects_frozen`
* Invoker: `refuse_finished_set_delete`, `refuse_finished_set_insert`, `role_audit_guard`, `set_log_snapshot`, `touch_nutrition_preferences`
* Invoker: `limit_foods`, `limit_food_portions`, `limit_food_logs`, `limit_water_logs`, `limit_nutrition_targets`, `limit_meal_plans`, `limit_meal_plan_items`

### Definer o invoker

* Lo normal es `SECURITY INVOKER`, así se aplican las políticas de quien llama
* Una función es `SECURITY DEFINER` solo cuando debe hacer algo que quien llama no puede
* Por ejemplo leer una tabla sin recursión, escribir una columna que los roles de la API no pueden actualizar, o tocar `auth.users`
* Toda función definer fija un `search_path` vacío y califica cada nombre
* Una función definer en `public` no recibe el dueño como argumento y filtra por `auth.uid()` en cada sentencia, porque se salta RLS

## Límites y topes

* Los límites viven en la base de datos, porque la API se puede llamar sin nuestra app
* Los conteos los revisan disparadores que toman un candado consultivo, así dos solicitudes a la vez no pasan las dos
* El código de error es 23514 y la mayoría de los mensajes empieza con `limit_reached:`

### Conteo de filas

* Programas: 20 por persona
* Fases: 60 por programa. Semanas: 60 por programa. Entrenamientos: 14 por semana. Secciones: 12 por entrenamiento. Líneas: 30 por sección y 3000 por programa
* Un grupo de ejercicios tiene como máximo 10 líneas
* Solicitudes pendientes de coach: 5 por cliente y 50 por coach. Alcances: como máximo 10 valores por vínculo
* Alimentos propios: 500 por persona. Porciones: 20 por alimento
* Entradas de comida: 100 por persona y día. Agregados de agua: 50 por persona y día
* Filas de objetivos de nutrición: 500 por persona
* Menús: 20 por persona. Líneas: 600 por menú

### Cargas de datos

* `create_program`: el json del plan pesa como máximo 600000 bytes, con como máximo 200 ejercicios nuevos
* `create_meal_plan`: el json del plan pesa como máximo 600000 bytes, con como máximo 200 alimentos, 600 líneas y 20 porciones por alimento
* `update_food_with_portions`: como máximo 50000 bytes y 20 porciones
* `save_check_in`: como máximo 11 molestias
* `plan_revisions`: `input_summary` como máximo 65536 bytes y `proposal` como máximo 262144 bytes

### Largo de texto (restricciones CHECK)

* Perfil: nombre 80, sexo 20, zona horaria 64
* Barras: nombre 80, notas 500
* Ejercicios: slug 80, equipo 80, ruta de animación 200, como máximo 10 músculos y 400 caracteres en total
* Traducciones: nombre 120, descripción 2000, indicaciones 2000
* Programas: nombre 120, meta 500. Fases: nombre 120. Semanas: notas 1000, etiqueta 60. Entrenamientos: título 120. Secciones: etiqueta 120
* Líneas: tempo 20, notas 500, texto de prescripción 120, texto de unidad 120, equipo 80
* Metas y resultados de pruebas: métrica 60, unidad 20. Notas del registro de entrenamiento 1000. Notas del check-in 500
* Alimentos: nombre 120, marca 120, id externo 100. Etiqueta de porción 60. Registro de comida: nombre 120, notas 500
* Menús: nombre 120, notas 500. Líneas de menú: nombre 120, notas 200
* Muestras de salud: tipo 60, unidad 20, id externo 100. Motivo en la auditoría de roles 200. Modelo de la revisión de plan 80

### Rangos de valores

* Ejemplos: peso de 20 a 500 kg en `body_metrics` (el CHECK se agregó `NOT VALID`, así que solo se revisan las filas nuevas)
* Más ejemplos: carga de 0 a 2000 kg en `set_logs`
* Barras: mayor que 0 y hasta 100 kg en `bars` y `workout_exercises.bar_kg`, de 0 a 100 kg en `set_logs.bar_kg`, porcentaje del 1RM mayor que 0 y hasta 120
* Cantidad prescrita: hasta 200 para `reps`, 28800 para `seconds` y 30000 para `meters`. Cantidad realizada: hasta 200, 86400 y 500000 ([ADR 0050](adr/0050-long-aerobic-sets.md)). Series hasta 100. RPE de 1 a 10. Descanso de 0 a 7200 segundos
* La lista completa de restricciones CHECK está en `schema.ts`

### Límites de frecuencia en la base de datos

* Verificación de contraseña: 5 cada 30 minutos por persona (`begin_password_attempt`, acción `current_password`)
* Exportación: 3 por hora por persona (`begin_export_attempt`, acción `export_data`)

## Zona horaria y ventana del check-in

* `profiles.timezone` es `UTC` por defecto y debe ser un nombre de la base de datos IANA. Un disparador la guarda con la mayúscula canónica
* Una zona desconocida se rechaza con el código 23514 y el prefijo `invalid_time_zone:`. No se aceptan desfases ni las copias `posix/` y `right/`
* `app.profile_today(p_user)`: hoy en la zona de la persona, o la fecha UTC cuando la zona falta o no es válida. Lee el perfil como quien llama
* `app.in_check_in_window(p_user, p_day)`: verdadero cuando el día va desde hoy menos 14 días hasta hoy
* La ventana aplica a los inserts de `daily_check_ins`, a los inserts y updates de `food_logs` y `water_logs`, y a `save_check_in` (prefijo de error `day_out_of_window:`)
* `nutrition_targets`: un insert necesita `valid_from` desde hoy hasta 366 días adelante. Un update necesita `valid_from` de hoy o posterior. El dueño puede borrar filas antiguas
* Fecha de inicio, prefijo de error `start_out_of_window:`, como máximo 90 días adelante en las dos:
  * `activate_program`: desde 14 días atrás, o más mientras hoy siga dentro del programa, 7 días por semana menos 1 (ADR 0034)
  * `activate_meal_plan`: desde 14 días atrás
* Terminar un programa o un menú llena la fecha de fin con `profile_today` cuando está vacía
* Ver [check-in.es.md](check-in.es.md), ADR 0013 y ADR 0025

## Exportación y borrado

* Los detalles están en [account-export-erasure.es.md](account-export-erasure.es.md) y en el ADR 0011. Ninguno necesita una llave de servicio

### export_my_data

* Invoker, así que la seguridad por fila se aplica a cada fila. No recibe argumentos
* Necesita un inicio de sesión con contraseña en los últimos 60 segundos (código de error 28000)
* Limitada a 3 exportaciones por hora (código de error 53400)
* Como máximo 50000 filas en todo el documento, con un conteo temprano sobre las seis tablas más grandes: `health_samples`, `set_logs`, `food_logs`, `water_logs`, `body_metrics` y `run_logs`
* Como máximo 500 revisiones de plan
* Un máximo de 8 MiB, revisado sobre la estimación y sobre el documento ya armado
* Si pasa un tope devuelve un json con `format` igual a `gym-account-export-error` y `error` igual a `export_too_large`
* El documento tiene el perfil, los programas con su árbol, los registros con series y copias de prescripción
* También tiene máximos, check-ins, métricas corporales, metas, resultados de pruebas y carreras
* También tiene registros de comida, objetivos, porciones, registros de agua, preferencias, menús con líneas y muestras de salud
* También tiene barras propias, ejercicios privados con traducciones, alimentos propios y los vínculos con coach de la persona

### erase_my_account

* Definer, sin argumentos, actúa solo sobre `auth.uid()`. Necesita un inicio de sesión con contraseña en los últimos 60 segundos
* Se niega a borrar al último admin (código 55000)
* Pone en NULL los ids de la persona en `role_audit`, así las filas de auditoría quedan pero anónimas
* Escribe el id opaco y la fecha en `erasure_tombstones`, en la misma transacción, justo antes del borrado. Es lo único que conserva el id (ADR 0042)
* Limpia `auth.audit_log_entries` y `auth.flow_state` de la persona en la medida de lo posible
* Borra la fila de `auth.users`. Antes, un disparador borra los registros de entrenamiento, para que la guardia de entrenamientos terminados no bloquee las cascadas
* Todas las demás tablas se borran por la cascada de su llave foránea
* Una tabla nueva con datos personales debe agregarse a `export_my_data`, y debe hacer cascada desde `profiles` o desde un padre que la haga

## Roles en la base de datos

* Solo `app.set_role(target, new_role)` cambia un rol. Es `SECURITY DEFINER`, vive en `app` y no se expone por la API
* Exige que quien llama sea admin (`app.is_admin()`). Un admin no puede cambiar su propio rol
* Toma un candado consultivo, así la base de datos nunca se queda sin admins (código de error 55000)
* Un actor puede cambiar como máximo 100 roles por hora (código de error 53400)
* Por eso el primer admin no se puede crear con `set_role`. Hay que hacerlo fuera de la API, por alguien con acceso directo a la base de datos
* Dejar el rol de coach quita todos los vínculos de ese coach con sus clientes
* Un disparador en `profiles` escribe cada cambio de rol en `role_audit`
* Un disparador en `role_audit` rechaza todo borrado, vaciado o actualización, salvo la anonimización que hace `erase_my_account`

## Datos semilla

* La migración 0005 carga la biblioteca pública de ejercicios y las barras del sistema. La migración 0030 agrega el catálogo público de ejercicios de noviembre de 2026.
* Ver [exercise-library.es.md](exercise-library.es.md)
* Barras del sistema: Olympic bar 20 kg, Women olympic bar 15 kg, EZ curl bar 10 kg, Technique bar 7 kg, Trap bar 25 kg
* La semilla se puede correr de nuevo sin duplicados. `src/seed.test.ts` lo comprueba
* Los datos de prueba deben usar nombres propios, porque la semilla ya usa nombres como `Olympic bar` y slugs como `deadlift`

## Pruebas que fijan las reglas

* `policies.test.ts`: cuentas nuevas, visitas anónimas, dueños, coaches, admins, la biblioteca y la red de seguridad
* `coverage.test.ts`: cada alcance de coach, estados de vínculo, permisos por columna, escrituras anónimas, aislamiento de esquemas
* `function-grants.test.ts`: ninguna función abierta a `anon` o `PUBLIC`, funciones de disparador cerradas a `authenticated`, marcas definer
* `performance.test.ts`: como máximo una política permisiva por tabla y acción, un índice por cada llave foránea, RLS en toda tabla
* `app-contract.test.ts`: lo que la app escribe es lo que las políticas permiten
* `role-audit.test.ts`, `account-export.test.ts`, `account-erasure.test.ts`, `auth-attempts.test.ts`: roles, exportación, borrado y contadores
* `nutrition-schema.test.ts`, `meal-plans.test.ts`, `meal-plan-status.test.ts`: las tablas de nutrición y los menús
* `src/testing/pglite.ts`: arma un PostgreSQL en memoria con un reemplazo mínimo de Supabase y aplica todas las migraciones

## Agregar una tabla de forma segura

* 1. Abre un issue. Escribe un ADR si la decisión importa. Decide quién es dueño de las filas y si son prescritas o realizadas
* 2. Agrega la tabla a `schema.ts`. Usa `user_id` con cascada hacia `profiles`, o un padre que lo tenga. Agrega límites CHECK para texto, números y json
* 3. Agrega un índice que empiece con las columnas de cada llave foránea. `performance.test.ts` falla sin él
* 4. Corre `pnpm db:generate` en `packages/db` para la tabla. Agrega una migración personalizada para políticas y funciones con `pnpm exec drizzle-kit generate --custom --name=my_change`
* 5. Empieza la migración con un comentario de encabezado: el issue, el ADR, por qué, qué cambia, notas de seguridad y los códigos de error. Mira la migración 0040 como ejemplo
* 6. En la migración, corre `ALTER TABLE ... ENABLE ROW LEVEL SECURITY`. El disparador de evento también lo hace, pero la migración lo declara
* 7. Concede a `authenticated` solo lo necesario, por columna donde una columna deba quedar de solo lectura. Nunca concedas a `anon`
* 8. Escribe una política por acción. Agrega políticas restrictivas para cada id referenciado que quien llama deba poder ver
* 9. Para cada función nueva: `REVOKE ALL ... FROM PUBLIC, anon` y `GRANT EXECUTE ... TO authenticated` en la misma migración. A las funciones de disparador se les revoca a todos
* 10. Pon `SET search_path = ''` y califica cada nombre. Usa definer solo con una razón escrita
* 11. Agrega topes con un disparador cuando la tabla pueda crecer sin límite
* 12. Agrega la tabla a `export_my_data`. Comprueba que borrar una cuenta elimina sus filas
* 13. Escribe pruebas que intenten romper el acceso: otra persona, un coach con y sin el alcance, un admin y `anon`. Corre `pnpm test` en `packages/db`
* 14. Nunca edites una migración que ya se aplicó. Corrige hacia adelante con una nueva

## Límites conocidos

* El alcance de entrenamiento también expone metas, resultados de pruebas, frecuencia cardiaca de carreras y revisiones de plan
* Revisa qué pueden contener antes de agregar campos de texto libre
* Un coach puede enviar una solicitud pendiente a cualquier id conocido, dentro de los topes de arriba. La capa de la API debería agregar límites de frecuencia
* Las series existentes y el registro de un entrenamiento terminado todavía se pueden editar en sus valores y notas (ADR 0024)
* Las vistas y vistas materializadas no las cubre el disparador de evento. No las crees en `public` sin políticas
* No está decidido si las plantillas de coach son `programs` con una marca o su propia tabla
