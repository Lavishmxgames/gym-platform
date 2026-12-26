English: [write-limits.md](write-limits.md)

# Límite de frecuencia de las escrituras

* Trabajo del issue 100, salido de la revisión de ataques directos al backend ([backend-attacks.es.md](backend-attacks.es.md))
* Decisión: [ADR 0045](adr/0045-write-rate-limit-in-the-database.es.md). Migración 0050. Relacionado: [bots-abuse.es.md](bots-abuse.es.md) para los intentos antes de iniciar sesión
* Reutilizado, no repetido: [security.es.md](security.es.md), [data-model.es.md](data-model.es.md), [backdoors.es.md](backdoors.es.md)

## El problema

* Las acciones de servidor y las rutas que escriben no tenían un límite propio. La base de datos limita filas y tamaños, pero una persona con sesión, o con una sesión robada, podía repetir escrituras tan rápido como respondiera la API
* Un límite en nuestro código de servidor o en el proxy no frena una llamada directa a la API REST, así que el límite vive en la base de datos, igual que los topes

## Cómo funciona

* La tabla `write_throttle` tiene una fila por persona y grupo: un conteo, el inicio de una ventana fija y el id de la última transacción que contó. Sin política y sin permisos, solo la función del trigger la toca
* Un trigger `BEFORE INSERT OR UPDATE` por sentencia en cada tabla que una persona escribe llama a `app.limit_write_rate(grupo)`
  * Lee `auth.uid()`, así que cuenta solo a la persona de la sesión, nunca un valor enviado en la fila
  * Cuenta UNA escritura por transacción. Importar un programa, guardar un check in o insertar varias filas cuenta una vez. Los topes de filas siguen acotando las filas
  * Sobre el límite lanza el SQLSTATE `GY429` con un mensaje fijo y la transacción se revierte. Una escritura rechazada no se guarda ni se cuenta
  * No hace nada si no hay sesión o el rol no es `authenticated` (el dueño, las migraciones, las restauraciones, el seed)
* Las ediciones cuentan, los borrados no. Un borrado está acotado por las filas que existen, y cada fila costó un insert contado
* La ventana es de 10 minutos, fija, y empieza con la primera escritura contada. Al terminar, el conteo vuelve a empezar
* Falla en cerrado: si no se puede escribir el contador, la escritura falla

## Grupos y límites

| Grupo | Tablas | Límite por 10 minutos | Por qué este número |
| --- | --- | --- | --- |
| `workout_sets` | `set_logs` | 200 | Una sesión pesada tiene unas 100 series. 200 permite registrarla tarde, con ediciones, a una cada 3 segundos |
| `workout_logs` | `workout_logs`, `run_logs`, `workout_log_prescriptions` | 40 | Iniciar, terminar y descartar algunos entrenamientos |
| `check_ins` | `daily_check_ins`, `check_in_discomforts`, `body_metrics` | 40 | Un check in es una llamada. 40 permite muchas correcciones |
| `maxes` | `one_rep_maxes`, `test_results`, `goals` | 60 | Una persona anota varios máximos de golpe, uno por ejercicio |
| `food_log` | `food_logs` | 200 | Un día de comida anotado por la noche, o un menú copiado línea por línea |
| `water` | `water_logs` | 100 | El tope diario es de 50 adiciones por día (ADR 0030), esto frena la velocidad |
| `nutrition_setup` | `nutrition_targets`, `nutrition_preferences` | 60 | Los objetivos y los interruptores cambian poco |
| `profile` | `profiles`, solo los ajustes propios | 30 | Nombre, unidades, estatura, zona horaria. El rol y el consentimiento no cuentan, tienen sus propios topes |
| `library` | `exercises`, `exercise_translations`, `foods`, `food_portions`, `bars`, `meal_plan_items`, `meal_plans`, `programs` y sus partes (`program_phases`, `program_weeks`, `workouts`, `workout_sections`, `workout_exercises`, `run_plans`, `plan_revisions`) | 60 | Crear y editar ejercicios, alimentos, programas y menús, incluidas las importaciones (una llamada cuenta una vez). Un alimento propio son dos llamadas (el alimento y sus porciones), así que unos 30 alimentos por 10 minutos. Revisar con uso real |
| `health_samples` | `health_samples` | 200 | Una sincronización envía un lote. Una llamada con muchas filas cuenta una vez |
| `coach_links` | `coach_clients` | 60 | Solicitudes a un entrenador y sus respuestas. Por encima del tope de 50 solicitudes pendientes por entrenador (migración 0009), que sigue vigente |

* El uso normal queda muy por debajo. El más alto, 200 series en 10 minutos, es más de una serie cada 3 segundos durante 10 minutos
* Un script que repite una escritura se detiene en segundos, y una sesión robada puede añadir como mucho 200 series, 30 alimentos propios y así por cada 10 minutos
* El límite es por persona y grupo. Una persona en su límite no afecta a nadie más ni a los otros grupos de la misma persona
* Las tablas nuevas que una persona escribe deben entrar en un grupo con un trigger. `write-throttle.test.ts` falla cuando una tabla con permiso INSERT o UPDATE para `authenticated` no tiene trigger ni excepción escrita (la lista de excepciones está vacía)
* Reintentos y repeticiones sin conexión: el cliente debe enviarlos en UNA llamada con muchas filas (una transacción cuenta una vez), no en muchas llamadas
* Un entrenador que actúa por sus atletas cuenta en su propio contador, no en el del atleta. Hoy ningún entrenador escribe por un atleta
* Una función que escribe muchas tablas como la persona (`create_program`) cuenta una vez por grupo, con prueba

## Qué ve la persona

* Una frase fija en español e inglés: "Demasiados cambios en poco tiempo. Espera unos minutos y vuelve a probar". No nombra contador, límite ni grupo
* La app lee solo el código `GY429` (`apps/web/src/lib/write-limit.ts`) y lo convierte en la clave `rate_limited` de las pantallas de series, máximos, check in, peso, nutrición y programas
* Las pantallas sin clave propia (ajustes del perfil, ejercicios, activación de programas, menús) muestran el genérico "no se pudo guardar, intenta de nuevo". Nunca muestran el mensaje de la base de datos

## `/api/csp-report`

* Es pública, no tiene persona, no lee datos y solo guarda una línea de registro acotada
* Un contador en la base de datos necesitaría una clave para quien llama sin sesión (una dirección) y una función pública, que el ADR 0044 permite solo donde no hay otra forma
* Por eso guarda 120 solicitudes por minuto por instancia en memoria y responde 429 con cuerpo vacío antes de leer el cuerpo. Un navegador envía pocos reportes por página, así que el uso real queda muy por debajo
* Cada instancia cuenta por sí misma. Evita que una instancia gaste su tiempo en una inundación, no es un límite por persona. Las reglas WAF de Vercel son la siguiente capa, ver [traffic-floods.es.md](traffic-floods.es.md)

## Privacidad del contador

* El único dato personal es `user_id`, con `ON DELETE CASCADE`: borrar la cuenta quita las filas. Es igual que `auth_attempts` y no lleva hash. Un hash hecho en la base de datos necesitaría un secreto en la base de datos, y el id ya está en cada tabla de la persona
* La tabla guarda conteos y el inicio de una ventana. Sin correo, sin dirección, sin valores de salud, y no se registra nada en los logs
* No forma parte de la exportación de datos, igual que `auth_attempts`: es contabilidad de seguridad, no datos de la persona

## Pruebas

* `packages/db/src/write-throttle.test.ts`: rechazo tras el límite, mensaje fijo, nada guardado sobre el límite, las ediciones cuentan, una ventana nueva funciona, independencia de otras personas y de otros grupos, el uso normal de un día completo pasa, una escritura por transacción, el dueño no cuenta, sin acceso al contador, borrado de la cuenta
* `apps/web/src/app/actions/workouts.test.ts` y `apps/web/src/lib/write-limit.test.ts`: el código se convierte en `rate_limited`, no se muestra nada del mensaje, existen las frases en es y en
* `apps/web/src/app/api/csp-report/route.test.ts`: el tope por minuto, 429 antes de leer el cuerpo
* Las pruebas de guarda listan la nueva función de trigger (`backdoors.test.ts`, `function-grants.test.ts`) y la nueva tabla (`rls-audit.test.ts`)

## Lista del propietario

* Antes de fusionar el PR
  * Aplicar la migración 0050 como indica el flujo del propietario de [migrations.es.md](migrations.es.md): ensayo en gym-QAE y luego gym-dev
  * Ensayo: iniciar sesión como usuario de prueba, añadir series en un bucle por la API y ver la 201 rechazada con el código `GY429` en menos de 10 minutos, y ver que otro usuario de prueba no se afecta
  * La suite de extremo a extremo en gym-QAE también necesita la migración. Una suite que escribe más que los límites en 10 minutos con un mismo usuario necesita una pausa u otro usuario
* Después del despliegue
  * Usar la app un día normal (registrar un entrenamiento, comida y agua) y confirmar que nada se rechaza
* Anotar el resultado en la página de Notion "Boletin de ciberseguridad"

## Puntos abiertos

* La ventana es fija, así que hasta el doble del límite puede pasar en el borde de una ventana
* El límite de `library` cubre muchas tablas y las ediciones de programas. Revisarlo con uso real
* Los límites son una primera elección para un piloto de cinco personas. Se suben con una migración si el uso real los alcanza
* El límite de la ruta de CSP es por instancia. Una inundación repartida en muchas instancias es trabajo del WAF
* La guarda mira los permisos sobre la tabla entera y sobre columnas sueltas
* Los borrados y los cambios de rol y consentimiento no cuentan
* Las acciones de servidor que solo leen no se limitan aquí
