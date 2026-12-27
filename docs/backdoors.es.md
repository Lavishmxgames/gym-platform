English: [backdoors.md](backdoors.md)

# Auditoría de puertas traseras

* Revisión de accesos ocultos que se saltan la autenticación, en nuestro código, en la base de datos y en una dependencia. Issue 39, punto 8 de la lista de amenazas
* Revisado el 2026-12-26 contra las migraciones reales de `packages/db/drizzle` (construidas en PGlite), el código de `apps/web` y los paquetes instalados
* Lista cada cuenta, rol y función con privilegios altos con un dueño, un motivo y el lugar donde se aplica el acceso
* No repite otros documentos, los enlaza: [security.es.md](security.es.md), [backend-attacks.es.md](backend-attacks.es.md), [session-security.es.md](session-security.es.md), [supply-chain.es.md](supply-chain.es.md), [secrets-inventory.es.md](secrets-inventory.es.md), [passwords.es.md](passwords.es.md), [environments.es.md](environments.es.md), [e2e.es.md](e2e.es.md)
* Decisiones detrás: ADR 0006 (roles), ADR 0011 (borrado sin llave de servicio), ADR 0027 (pruebas de extremo a extremo en QAE), ADR 0033 (política de dependencias)

## 1. Resultado en corto

* No se encontró ninguna puerta trasera. Ninguna ruta, encabezado, parámetro o variable abre acceso, ninguna migración crea una cuenta, un rol o una contraseña, y la app web no tiene cliente de base de datos
* Huecos pequeños corregidos: no existían las guardas de abajo, y CODEOWNERS no tenía línea propia para las migraciones, los scripts de la base de datos, el proxy, la configuración de Next.js y la guarda de extremo a extremo. Ahora la tienen
* No hizo falta un cambio real en la base de datos, así que no hay migración ni ADR
* Lo que solo el dueño puede ver está en la sección 8

## 2. Inventario

### 2.1 Roles de la base de datos

| Rol | Dueño y motivo | Qué puede hacer | Dónde se aplica | Guarda |
| --- | --- | --- | --- | --- |
| `postgres` | Lo crea Supabase, dueño de todos los objetos. Solo se usa con el `DATABASE_URL` del dueño en scripts locales | Todo | Nunca en la app web, nunca en Vercel, nunca en GitHub Actions. Ver [secrets-inventory.es.md](secrets-inventory.es.md) | `secrets-exposure.test.ts`, sección 3 |
| `anon` | Rol de la API de Supabase para peticiones sin sesión | Sin uso del esquema `app`, sin tablas, sin secuencias, y sin funciones nuestras salvo las dos de límite de intentos del ADR 0044 | Revocaciones en las migraciones 0001, 0002 y 0020 | `backdoors.test.ts`, `function-grants.test.ts`, `rls-audit.test.ts` |
| `authenticated` | Rol de la API de Supabase para personas con sesión. Los roles user, coach y admin son datos en `profiles.role`, no roles de la base de datos | Select, insert, update y delete en las tablas con permiso, siempre con seguridad por filas. Execute en las funciones de la sección 2.2. Nunca truncate, references ni trigger | Permisos y políticas de las migraciones | `backdoors.test.ts`, `policies.test.ts`, `rls-audit.test.ts` |
| `service_role` | Lo crea Supabase. No lo usamos | Nada en nuestro código. Ninguna migración lo nombra y la app web no tiene llave para él | `SUPABASE_SECRET_KEY` no se usa y no debe crearse | Las migraciones nunca lo nombran (`backdoors.test.ts`), el código web nunca lo nombra (`backdoors.test.ts`, `secrets-exposure.test.ts`) |
| `PUBLIC` | Valor por defecto de PostgreSQL | Sin execute en nuestras funciones, sin permisos en tablas | `ALTER DEFAULT PRIVILEGES` en 0001 y el barrido de 0020 | `function-grants.test.ts`, `backdoors.test.ts` (todo permiso de toda migración va a `authenticated`) |
| Cualquier rol propio | Ninguno | No aplica | Ninguna migración crea o cambia un rol, ni usa `BYPASSRLS`, `SUPERUSER`, `SET ROLE` o `SESSION AUTHORIZATION` | `backdoors.test.ts` |

### 2.2 Funciones SECURITY DEFINER

* Las 36 son de `postgres` y fijan `search_path = ''` (el ayudante de Supabase `rls_auto_enable` es la única excepción, no tiene ruta de búsqueda propia y solo activa la seguridad por filas)
* PUBLIC no puede ejecutar ninguna. Anon solo puede ejecutar las dos funciones de límite de intentos del tipo antes de la sesión (ADR 0044, migración 0049). Authenticated solo puede ejecutar las filas marcadas con sí
* La lista completa con un motivo por función es la tabla `SECURITY_DEFINER` de `packages/db/src/backdoors.test.ts`. La prueba falla cuando existe una función que no está en la tabla, o la tabla nombra una que no existe
* Cada tipo tiene una regla que la prueba comprueba en el catálogo

| Tipo | Funciones | Authenticated puede ejecutar | Regla | Se aplica en |
| --- | --- | --- | --- | --- |
| Admin | `app.set_role`, `public.admin_support_profiles` | Sí, y se niega si no es admin | El cuerpo llama a `app.is_admin()` por sí mismo. `set_role` es la única que escribe `profiles.role`, nunca el rol propio, candado de aviso, siempre queda al menos un admin, todo cambio queda auditado | La función, ADR 0006, ADR 0011, `role-audit.test.ts` |
| Función de datos propios | `activate_program`, `finish_program`, `activate_meal_plan`, `finish_meal_plan`, `begin_export_attempt`, `begin_password_attempt`, `pending_coach_requests`, `record_privacy_consent`, `erase_my_account`, `own_exercise_use`, `repoint_log_prescriptions` | Sí | El cuerpo lee `auth.uid()` y actúa solo sobre esa persona | La función y las acciones de `apps/web/src/security-inventory.ts` |
| Límite antes de la sesión | `check_auth_throttle`, `record_auth_failure` | Sí, y anon también, la única excepción | Todavía no hay sesión, así que no usan `auth.uid()`. Reciben hashes con clave de 64 caracteres hexadecimales, tocan solo la tabla privada `auth_throttle` y no dicen nada de ninguna cuenta. Las filas están acotadas, ver [bots-abuse.es.md](bots-abuse.es.md) | Las funciones, ADR 0044, `auth-throttle.test.ts`, `backdoors.test.ts`, `function-grants.test.ts` |
| Ayudante de políticas, lee la sesión | `is_admin`, `is_coach`, `coach_can`, `can_read_program`, `can_write_program`, `line_fits_log`, `user_of_workout_log` | Sí, las políticas lo necesitan | El cuerpo lee `auth.uid()`. Devuelve un booleano o un id | Las políticas de las tablas |
| Ayudante de políticas, búsqueda con compuerta | `program_of_section`, `program_of_week`, `program_of_workout`, `program_of_workout_exercise`, `program_user` | Sí, las políticas lo necesitan | Convierte un id en el id de un programa o de su dueño y termina en `app.can_read_program()`, así que devuelve NULL si quien llama no puede leer el programa (migración 0001). La prueba comprueba la compuerta y el tipo de retorno | Las políticas de las tablas |
| Ayudante de políticas, booleano sin compuerta | `log_links_ok`, `phase_in_program` | Sí, las políticas lo necesitan | Devuelve solo un booleano sobre dos ids, sin sesión y sin compuerta. Solo revela si dos ids están ligados, y los ids son uuids al azar que quien llama ya tiene | Las políticas de las tablas, punto abierto 2 |
| Trigger | `handle_new_user`, `erase_user_data`, `audit_role_change`, `limit_pending_coach_requests`, `limit_program_rows`, `limit_write_rate` | No | Tipo de retorno trigger, ningún rol de la API puede ejecutarlas | `backdoors.test.ts`, `function-grants.test.ts` |
| Trigger de evento | `enforce_rls` | No | Activa la seguridad por filas en toda tabla nueva de `public` | `rls-audit.test.ts`, `backdoors.test.ts` |
| Ayudante de Supabase | `public.rls_auto_enable` | No | La crea la opción del panel. Execute quitado en 0002 | `rls-audit.test.ts`, `backdoors.test.ts` |

### 2.3 Asignación de roles y primer admin

* Solo `app.set_role` escribe `profiles.role`. La prueba lee el cuerpo de cada función y falla si otra lo hace. La API no tiene permiso de columna sobre `role`, ni insert en `profiles`, ni escritura en `role_audit`
* Un perfil nuevo siempre empieza como `user`. `handle_new_user` nunca lee metadatos de la persona
* Un trigger en `profiles` escribe una fila de solo agregar en `role_audit` por cada cambio de rol, desde cualquier camino, incluso cuando el dueño lo cambia a mano con SQL (el actor queda vacío)
* El primer admin no se puede crear por la API. El dueño lo hace a mano con acceso directo a la base de datos, ver [data-model.es.md](data-model.es.md). La fila queda en `role_audit`
* Ninguna migración pone un rol de admin. Después de todas las migraciones la base de datos no tiene usuarios, ni perfiles, ni filas de auditoría (prueba)
* No se puede borrar al último admin y `set_role` se niega a dejar cero admins

### 2.4 Cuentas semilla, demo y de prueba

* Migraciones: ninguna. No crean cuentas, hashes de contraseña, llamadas a `crypt` ni inserts en `auth` (prueba)
* La semilla del catálogo de ejercicios (0005, 0030) tiene filas de ejercicios públicos y ninguna persona
* Cuentas de extremo a extremo: cuatro sintéticas, `e2e-...@example.test`, solo en gym-QAE, con rol user. La contraseña son 24 bytes al azar escritos en `apps/web/.env.e2e.local`, que git ignora, y se reescribe en cada semilla. Ver [e2e.es.md](e2e.es.md) y el ADR 0027
* Las guardas rechazan cualquier proyecto que no sea gym-QAE: `apps/web/e2e/guard.ts` para la suite del navegador y `packages/db/scripts/qae-only.mjs` para la semilla. Las pruebas inician sesión con el formulario real, no hay ayudante que falsifique una sesión. CI nunca las corre
* Contraseñas por defecto en documentos o scripts: no se encontró ninguna. Una búsqueda en el repositorio de `password = "..."` fuera de las pruebas no halló nada

### 2.5 Scripts y cadenas de conexión

| Script | Credencial | Dueño y motivo | Guarda |
| --- | --- | --- | --- |
| `backup.mjs`, `restore-check.mjs` | `DATABASE_URL` de gym-dev o gym-QAE, base local desechable para la restauración | El dueño, respaldos cifrados, ADR 0031 | `backup-common.mjs`, `local-only.mjs`, `backup.test.ts`, `restore-check.test.ts` |
| `e2e-seed.mjs`, `e2e-cleanup.mjs` | `DATABASE_URL` de gym-QAE | El dueño, cuentas de prueba | `qae-only.mjs`, `qae-guard.test.ts` |
| `admin-concurrency.mjs`, `exercise-concurrency.mjs`, `export-timing.mjs` | `CONCURRENCY_DATABASE_URL`, `EXPORT_TIMING_DATABASE_URL` | El dueño, solo PostgreSQL local desechable | `local-only.mjs`, `local-guard.test.ts`, `CONFIRM_THROWAWAY_DB` |
| `pnpm db:migrate` | `DATABASE_URL` del entorno | El flujo del dueño de [migrations.es.md](migrations.es.md). Un agente nunca aplica una migración | `drizzle.config.ts` |

* La app web no importa ningún cliente de base de datos y no lo lista en `package.json` (prueba). Habla con Supabase solo con la llave publicable
* `DATABASE_URL` no se entrega a GitHub Actions ni a Vercel

### 2.6 GitHub, Vercel y llaves nombradas en el repositorio

* Cuentas nombradas en el repositorio: el dueño `Lavishmxgames` (CODEOWNERS, `scripts/setup-github.sh`). No se nombra otra persona, bot ni llave de despliegue
* CODEOWNERS: `*` y las rutas que deciden acceso o guardan una credencial tienen línea propia: `.github`, `.githooks`, `.claude`, `scripts`, el lockfile y los manifiestos, `packages/db/drizzle`, `packages/db/scripts`, `apps/web/src/proxy.ts`, `apps/web/next.config.mjs`, `apps/web/e2e/guard.ts`, `apps/web/vercel.json`
* Workflows: token de solo lectura, ningún secreto del repositorio salvo el `GITHUB_TOKEN` automático, acciones fijadas, sin `pull_request_target`. Ver [supply-chain.es.md](supply-chain.es.md)
* Las llaves de despliegue, las llaves SSH y los tokens personales viven fuera del repositorio. Ver la lista para el dueño

## 3. Depuración y accesos ocultos

* Qué se buscó a mano en `apps/web/src`, `next.config.mjs`, `apps/web/e2e`, la configuración de Playwright, los scripts y los workflows: rutas de depuración y de prueba, ramas por `NODE_ENV` y `VERCEL_ENV`, encabezados y parámetros que saltan controles, tokens, correos y uuids escritos en el código, banderas de E2E, comparaciones de rol con un literal y cualquier forma de "saltar autenticación"
* La prueba de guarda cubre solo archivos `.ts`, `.tsx` y `.mjs` de `apps/web/src` y `next.config.mjs`. La carpeta e2e, la configuración de Playwright y los scripts se buscaron a mano y la prueba no los cubre. La revisión de encabezados no ve `headers["x"]`, `.has()` ni `forEach`
* Resultado: ninguno. Las rutas y acciones son las de `security-inventory.ts`, ver [backend-attacks.es.md](backend-attacks.es.md). El proxy solo refresca la sesión y nunca autoriza, el acceso lo decide la base de datos
* El acceso en la app es solo por sesión. Ningún camino confía en un encabezado: los únicos que se leen son `x-vercel-ip-country` (orden de las secciones de privacidad), `x-gym-pathname` (el proxy lo sobrescribe en cada petición, solo evita un bucle de redirección), `origin`, `host` y `x-forwarded-host` (la revisión del origen), `x-real-ip` y `x-vercel-forwarded-for` (solo la clave del límite por dirección, ADR 0044), y los tamaños y tipos de las rutas de exportación y de reportes
* Los únicos parámetros de consulta que se leen son `code` (de un solo uso, atado a la cookie del verificador) y `next` (`safeRedirectPath` lo mantiene en este sitio)

### Variables de entorno que cambian el comportamiento

| Variable | Valor por defecto | Si se pone en Producción | Decide la autenticación |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Ninguno, obligatorias. Una petición que las necesita falla cerrada | Apuntan a gym-dev. Una llave pública no abre nada, decide la seguridad por filas | No |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Sin definir, sin CAPTCHA | Definida. Solo agrega un widget | No |
| `CSP_ENFORCE` | Sin definir, la política de contenido solo reporta | Hoy no está definida. `true` hace que bloquee, no puede aflojar nada | No |
| `AUTH_THROTTLE_SECRET` | Sin definir, inicio de sesión y recuperación responden "no disponible" | Definida, 32 caracteres o más. Solo da clave a los hashes de los límites de intentos, si falta se rechaza | No |
| `NUTRITION_ENABLED` | Sin definir, nutrición apagada | `true`. Un interruptor de una función, los datos son solo de la persona en la base de datos en ambos casos | No |
| `NODE_ENV` | Lo pone Next.js | `production`. Cambia la bandera secure de dos cookies y la concesión de desarrollo de la política de contenido | No |

* La prueba `apps/web/src/backdoors.test.ts` falla cuando la app lee cualquier otra variable, cuando aparecen `VERCEL_ENV`, `VERCEL_URL` o `NEXT_RUNTIME`, cuando se lee `NODE_ENV` fuera de los tres archivos que lo usan, cuando aparece una variable `E2E_` en la app, y cuando una variable falta en [environments.es.md](environments.es.md)
* Las variables de scripts y pruebas (`CI`, `E2E_PORT`, `PRIVACY_NOTICE_FINAL`, `QAE_ENV_FILE`, `CONFIRM_THROWAWAY_DB` y las demás) nunca corren en la app web. Están en [secrets-inventory.es.md](secrets-inventory.es.md)
* Los despliegues de Preview usan gym-QAE, y [environments.es.md](environments.es.md) dice que la protección de despliegues está activa. El repositorio no puede verlo, así que el dueño lo confirma en la lista. Ninguna variable relaja nada ahí

## 4. Dependencias

* Política: ADR 0033 y [supply-chain.es.md](supply-chain.es.md), no se repite
* Revisado a mano el 2026-12-26: cada dependencia directa de los cuatro `package.json`, 25 paquetes del registro (27 versiones fijadas, algunos tienen dos) más el paquete del workspace `@gym/shared`, que es código nuestro. Cada una se comprobó contra el registro con `npm view nombre@versión`
* Qué se comparó: el hash `dist.integrity` contra el lockfile (las 27 versiones fijadas coinciden), los mantenedores y quién publica, el repositorio, los scripts de instalación (ninguno), las atestaciones de procedencia y el nombre contra typosquatting
* Agregadas o cambiadas en los últimos 30 días, según `git log` de los manifiestos y el lockfile: `@supabase/supabase-js` 2.121.0, `next` 16.5.3, `next-intl` 4.17.5, `postgres` 4.3.0, `postcss`, el grupo de menores y parches del 2026-12-24, el override de `vite` 8.3.8. Todas coinciden con el registro y vienen del repositorio oficial de cada proyecto
* `@supabase/*` (los paquetes que manejan la autenticación): `auth-js`, `ssr`, `supabase-js`, `postgrest-js`, `storage-js`, `realtime-js`, `functions-js` y `phoenix` se leyeron en `node_modules`. Sin script de instalación, sin `eval`, sin `new Function`, sin `child_process`, sin carga en base64, y sin direcciones de red salvo hosts de Supabase y enlaces de documentación. `@supabase/ssr` lo publica GitHub Actions con atestación de procedencia
* Sin atestación: `eslint` y `@eslint/js`, `postgres`, `typescript` y los paquetes `@types/*`. Sus mantenedores coinciden con los equipos conocidos de cada proyecto
* Nombres y repositorios vistos: `react` y `react-dom` ahora apuntan a `react/react` en GitHub, el proyecto se movió de `facebook/react` y ambas direcciones llevan al mismo repositorio. [supply-chain.es.md](supply-chain.es.md) se actualizó
* Sin typosquatting: cada nombre es el oficial. Los paquetes `@eloqnt/*` y `@next/safe-image-optimization*` de las subidas de diciembre son transitivos y se revisaron en el ADR 0033

## 5. Huecos encontrados y corregidos

* La base de datos tenía guardas de ruta de búsqueda y de anon, pero no una lista de quién es dueño de cada función con privilegios altos. Ahora `packages/db/src/backdoors.test.ts` falla cuando existe una función SECURITY DEFINER que no está con un tipo, una migración y un motivo
* Nada comprobaba que solo `set_role` escribe un rol, que ninguna migración crea una cuenta o un rol, ni que todo permiso va a `authenticated`. Ahora sí
* Nada impedía que una variable de entorno, un encabezado, un parámetro, una ruta de prueba o un token escrito en el código llegara a la app. Ahora lo impide `apps/web/src/backdoors.test.ts`
* CODEOWNERS cubría las migraciones, los scripts de la base de datos, el proxy, la configuración de Next.js y la guarda de extremo a extremo solo con la línea general. Ahora tienen líneas propias y una prueba las mantiene
* Son cambios pequeños y dirigidos. No cambian el comportamiento, así que no hay migración

## 6. Pruebas de guarda

| Prueba | Falla cuando |
| --- | --- |
| `packages/db/src/backdoors.test.ts` | Una función SECURITY DEFINER no está en la lista o tiene un tipo equivocado. Anon puede ejecutar una función. Una función distinta de `set_role` escribe un rol. Una migración crea un rol, `BYPASSRLS`, `SET ROLE`, un insert en auth, un hash de contraseña, u otorga permisos a algo que no sea `authenticated`. Una vista corre como su dueño. Una política queda abierta a todas las filas en una escritura. Aparece un trigger en `auth.users` o un trigger de evento. CODEOWNERS pierde una ruta de seguridad |
| `apps/web/src/backdoors.test.ts` | La app lee una variable, encabezado o parámetro que no está en la lista. Una ruta o carpeta se llama debug, test, admin, internal y similares. Hay un token, JWT, encabezado Authorization, nombre de service role, contraseña, correo o uuid escrito en el código. La app web importa un cliente de base de datos |

* Ambas leen solo archivos y el catálogo, y usan `fileURLToPath` y barras normales, así que corren en Windows y en Linux
* Guardas relacionadas: `function-grants.test.ts`, `rls-audit.test.ts`, `role-audit.test.ts`, `policies.test.ts`, `backend-attacks.test.ts`, `secrets-exposure.test.ts`, `supply-chain-controls.test.ts`
* Llamadas nuevas a `console` de este cambio: ninguna

## 7. Entrada del boletín

Lista para pegar en la página de Notion "Boletin de ciberseguridad":

```
2026-12-26 Auditoría de puertas traseras (issue 39)
* Revisado: roles y permisos de la base de datos, 34 funciones SECURITY DEFINER, asignación de roles y primer admin, cuentas semilla y de prueba, scripts con cadenas de conexión, CODEOWNERS, variables de entorno, rutas de depuración y de prueba, encabezados y parámetros que saltan controles, tokens escritos en el código, 25 dependencias directas del registro contra el registro, paquetes @supabase leídos en node_modules
* Resultado: no se encontró ninguna puerta trasera. Ninguna cuenta, rol o contraseña en las migraciones, solo set_role escribe un rol, anon no tiene nada, la app web no tiene cliente de base de datos ni variable que decida la autenticación
* Corregido: líneas de CODEOWNERS para migraciones, scripts de la base de datos, proxy, configuración de Next.js y guarda de e2e. Dos pruebas nuevas: lista del catálogo de la base de datos con dueño y motivo, y guarda del código web para variables, encabezados, rutas y tokens
* Pendiente para el dueño: ver la lista en docs/backdoors.es.md
```

## 8. Lista para el dueño

* Solo el dueño puede leer o cambiar esto. El repositorio no lo puede mostrar
* [ ] Panel de Supabase, gym-dev y gym-QAE: miembros de la organización y del proyecto, y sus roles. Quitar a quien no deba estar
* [x] Supabase, Project Settings, API keys: no existe ninguna clave secreta y las claves antiguas están desactivadas, gym-dev y gym-QAE, 2026-12-27 (ADR 0047)
* [ ] Supabase, ajustes de la Data API: "Exposed schemas" lista solo `public`. El esquema `app` no debe exponerse, porque `authenticated` puede ejecutar sus funciones
* [ ] Supabase, Authentication: confirmar que no hay usuarios con un correo desconocido, y que la lista de admins en `profiles` es la esperada (`SELECT id, role FROM public.profiles WHERE role <> 'user'` en el editor SQL, luego `role_audit`)
* [ ] Supabase, Database, Roles: no se agregó ningún rol a mano. Solo los de Supabase
* [ ] Vercel: miembros del equipo y roles, tokens de acceso y la lista de integraciones. Protección de despliegues activa en Preview. Las variables de entorno de Producción son exactamente las cuatro de [environments.es.md](environments.es.md), sin ninguna extra
* [ ] GitHub: Settings, Collaborators and teams. Deploy keys (Settings, Deploy keys) vacías o cada una conocida. Secretos y variables de Actions vacíos salvo lo que conozcas. Tokens personales y llaves SSH de la cuenta revisados, con fecha de vencimiento
* [ ] GitHub: GitHub Apps y OAuth apps instaladas, y webhooks del repositorio
* [ ] Supabase: si se cambia "Enable automatic RLS" en el panel, `public.rls_auto_enable` puede recrearse con permisos por defecto. Revisar que la migración 0002 siga vigente (sin execute para `anon`, `authenticated` ni PUBLIC)
* [ ] npm: no existe cuenta de npm ni token de publicación para este proyecto. No crear ninguno
* [ ] Cloudflare (Turnstile), Brevo y el registrador del dominio: miembros y llaves de API
* [ ] Anotar la fecha de la revisión en el boletín de Notion y repetirla cada 6 meses o cuando se una una persona

## 9. Puntos abiertos

1. `public.rls_auto_enable` la crea Supabase como SECURITY DEFINER sin ruta de búsqueda. La migración 0002 quita execute a todos los roles de la API y solo la corre el dueño, así que no se puede alcanzar. Fijar su ruta de búsqueda pediría una migración sobre un objeto que no es nuestro. Se deja así y está en la lista de la prueba
2. `app.phase_in_program` y `app.log_links_ok` son booleanos sin compuerta: dicen si dos ids están ligados, para cualquier id recibido. Los ids son uuids al azar y la respuesta es un bit, nunca una fila. Las cinco búsquedas (`program_user`, `program_of_week`, `program_of_workout`, `program_of_section`, `program_of_workout_exercise`) tienen compuerta y devuelven NULL si quien llama no puede leer el programa. Hoy las políticas necesitan las siete para correr como dueño, así que se quedan. La prueba de la sección 10 recomienda pasar `phase_in_program` a invoker. Un cambio futuro podría poner compuerta también a los dos booleanos. La prueba y la recomendación están en la sección 10
3. Todo lo que el repositorio no puede mostrar (paneles, tokens, miembros) depende de la lista de arriba
4. Una puerta trasera dentro de un paquete que solo corre al importarse no la detiene la prohibición de scripts de instalación, ver [supply-chain.es.md](supply-chain.es.md). La revisión de arriba es un punto en el tiempo
5. El TOTP para coach y admin está construido (issue 130, ADR 0041, migración 0051, [mfa.md](mfa.md)). Hace que una contraseña robada de admin o coach valga menos una vez activado el factor. Hasta entonces la contraseña es la única protección de esa cuenta

## 10. Prueba de SECURITY INVOKER para los dos booleanos (issue 152)

* Qué se probó: una corrida de prueba, sin guardar, que cambió `app.phase_in_program` y luego `app.log_links_ok` a `SECURITY INVOKER` en la base en memoria y corrió 26 archivos de pruebas, uno a la vez. Fueron las pruebas de comportamiento de `definer-helpers.test.ts` (con la vía de INSERT de `program_weeks_refs_insert` y `public.create_program`), la matriz de acceso, el alcance de definer, la auditoría de seguridad por filas, políticas, cobertura, permisos de funciones, backdoors y las pruebas de contrato que escriben `workout_logs` y `program_weeks`
* Resultado para `app.phase_in_program`: fallaron 6 pruebas y pasaron 615, sin error de recursión. Las 6 son justo las que fijan el diseño de hoy: 4 en `definer-helpers.test.ts` (las filas del coach sin entrenamiento, el coach revocado y la persona ajena, y la prueba "is not blocked by the policies of program_phases"), 1 en `backdoors.test.ts` y 1 en `definer-scope.test.ts` (las dos listas de funciones definer). Fallan porque la función pasa a responder según lo que quien llama puede leer, que es el objetivo del cambio. Todas las pruebas de actualización, inserción, políticas y contrato pasaron, incluida `create_program`
* Resultado para `app.log_links_ok`: los mismos 6 fallos (4, 1 y 1 en los mismos tres archivos) y ningún error de recursión, en la primera corrida de 26 archivos. También pasó todas las pruebas de actualización, pero cambia el sentido ante una fila que no se ve. La comprobación da true cuando no hay serie ligada, así que quien no puede leer las series recibiría true en lugar de false. Hoy solo llega la persona dueña del registro y ella lee sus series, así que nada se rompe, pero dejaría de fallar cerrado
* Por qué no se rechaza una actualización legítima con `app.phase_in_program`: solo la persona dueña y un coach con el alcance de entrenamiento que creó el programa pasan el `USING` de `program_weeks`, y ambos pueden leer las fases de ese programa. Un coach revocado, un coach sin el alcance y una persona ajena nunca llegan a la comprobación
* Recomendación: pasar `app.phase_in_program` a `SECURITY INVOKER` y mantener `app.log_links_ok` como `SECURITY DEFINER`
* Decisión de hoy: aquí no se escribe ninguna migración. Una migración que toca un ayudante de políticas de tablas de datos de salud necesita el ensayo en gym-QAE y la auditoría por el flujo de la persona dueña en [migrations.es.md](migrations.es.md)
* Riesgo aceptado mientras ambas sigan como `SECURITY DEFINER`: cada una es un sí o no para un par de ids que pasa quien llama. La respuesta es un bit para ids imposibles de adivinar, y nunca una fila. Los controles son los permisos (solo authenticated, ver `function-grants.test.ts`), el `search_path = ''`, la clasificación en `definer-scope.test.ts` y `backdoors.test.ts`, y las pruebas de comportamiento de `definer-helpers.test.ts`
* La migración 0054 está escrita y sin aplicar: la decisión de arriba y los pasos de abajo siguen hasta que la persona dueña la ensaye
* Seguimiento para la persona dueña, si acepta la recomendación:
  * abrir un issue de migración que ejecute `ALTER FUNCTION app.phase_in_program(uuid, uuid) SECURITY INVOKER`, con una nota de reversa que la devuelva a `SECURITY DEFINER`. `ALTER FUNCTION` conserva `SET search_path = ''` y es transaccional
  * el ayudante se usa también en la política de INSERT `program_weeks_refs_insert`, y `public.create_program` (invoker, migraciones 0011 y 0013) inserta una fase y luego una semana que apunta a ella. La prueba cubrió ambas
  * ensayarla en gym-QAE, auditarla por el flujo de la persona dueña y aplicarla en gym-dev
  * en el ensayo, correr `EXPLAIN ANALYZE` de una actualización y de una lectura en un programa con muchas semanas: cada fila evaluaría la política de lectura de `program_phases` mediante `can_read_program`
  * en el mismo pull request, quitar la función de `SECURITY_DEFINER` en `backdoors.test.ts` y de `definer-scope.test.ts`, y cambiar las líneas de `definer-helpers.test.ts` que fijan a la persona ajena y al coach revocado, y sacar `phase_in_program` de la lista definer en `data-model.es.md` y en `data-model.md`
