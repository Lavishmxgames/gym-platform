English: [agents-and-review.md](agents-and-review.md)

# Agentes y revisión

Cómo se trabaja en este repositorio. Las reglas obligatorias están en [CONTRIBUTING.es.md](../CONTRIBUTING.es.md) y en `CLAUDE.md`.

## Cómo se trabaja

* Se planea en issues. Usa las plantillas de `.github/ISSUE_TEMPLATE`, una por tipo
* Cada issue tiene las etiquetas `type:`, `area:` y `phase:`, y un hito que corresponde a una fase de la hoja de ruta
* Se trabaja en una rama con el nombre `feat/`, `fix/`, `chore/` o `docs/` más un nombre corto
* Se abre un pull request que cierra el issue con `Closes #n`
* Se fusiona con squash a través del pull request. Nunca se sube directo a `main`
* `main` está protegida por un ruleset de GitHub: solo la persona dueña fusiona en ella. Los cambios van por pull requests y se fusionan con squash
* `.github/CODEOWNERS` indica la persona responsable de cada ruta
* Las decisiones costosas de revertir van en un ADR en `docs/adr/`
* El control de acceso vive en la base de datos con seguridad por fila, nunca solo en el middleware o un proxy
* Los datos prescritos se mantienen separados de los datos realizados
* Los roles existen desde el primer día: user, coach y admin

## Roles de los agentes

Los roles viven en `.claude/agents/*.md`. Cada archivo tiene un nombre, una descripción, una lista de herramientas y las reglas del rol.

* `dev`: implementa issues en el monorepo con pruebas, migraciones y commits pequeños
  * Herramientas: Read, Write, Edit, Grep, Glob, Bash
  * Sigue los patrones existentes, mantiene el cambio pequeño y valida las entradas con zod
  * Abre el pull request con la plantilla y lo mantiene en verde, con etiquetas e hito puestos al crearlo
  * Antes del último push corre `git fetch`, hace rebase sobre `origin/main`, repite los checks del área tocada y clasifica las tablas, vistas y funciones definer nuevas en las pruebas de la matriz RLS y del alcance definer
* `tech-lead`: planea el trabajo, escribe ADR y revisa el diseño de los pull requests
  * Herramientas: Read, Grep, Glob, Bash, WebSearch, WebFetch
  * Convierte metas en issues pequeños con criterios de aceptación, etiquetas e hito
  * Escribe un ADR con al menos dos alternativas para cada decisión costosa de revertir
  * Rechaza pull requests sin pruebas para el comportamiento nuevo y avisa de todo cambio que obligue a un servicio de pago
  * Cierra un issue de prueba de uso solo con un comentario que nombra los insumos y la evidencia de cada criterio, y en la revisión de listo dice qué puntos ya cubren pruebas o documentos existentes
* `qa`: diseña el plan de pruebas, busca casos límite y verifica los resultados contra una referencia independiente
  * Herramientas: Read, Write, Edit, Grep, Glob, Bash
  * Solo escribe y edita pruebas y no cambia el código que prueba: reporta el defecto a `dev`
  * Rompe el código a propósito para ver fallar la prueba y luego lo restaura. Devuelve su informe a quien lo llamó y nunca fusiona ni aprueba
* `reviewer-qa-security`: revisa calidad, pruebas y seguridad de la aplicación
  * Herramientas: Read, Grep, Glob, Bash. No tiene las herramientas Write ni Edit, así que es de solo lectura por rol
  * Bash sigue disponible, así que la regla de solo lectura también es una instrucción
  * Se usa antes de fusionar cualquier pull request, sobre todo si toca auth, base de datos, roles y datos de salud
* `reviewer-legal-privacy`: primera revisión legal y de privacidad de funciones con datos de salud
  * Herramientas: Read, Grep, Glob, Bash, WebSearch, WebFetch. Es de solo lectura por rol
  * Compara el aviso de privacidad y los textos de consentimiento con lo que hace el código, y prepara las preguntas para una abogada o un abogado
  * No es abogado: no da asesoría legal, cita cada fuente con su fecha y marca lo que debe confirmar una persona
* `reviewer-health`: primera revisión del contenido de salud y ejercicio, la evidencia y los textos de seguridad
  * Herramientas: Read, Grep, Glob, Bash, WebSearch, WebFetch y las búsquedas de PubMed y Consensus. Es de solo lectura por rol
  * Revisa la evidencia detrás de una sugerencia, la redacción y las señales de alerta, y prepara las preguntas para un profesional de la salud
  * No es clínico: no da consejo médico y marca lo que debe confirmar una persona
* `security-watch`: reúne los avisos públicos de seguridad para la revisión diaria y prepara la entrada del boletín
  * Herramientas: Read, Grep, Glob, Bash, WebSearch, WebFetch. Es de solo lectura por rol
  * Revisa las dependencias directas, `pnpm audit`, Next.js, Node.js, Supabase y GitHub Actions contra nuestras versiones, y propone una acción concreta
  * Nunca escribe en Notion ni abre issues: quien lo llama publica. Un hallazgo sobre nuestro propio código no se escribe, va por el canal privado
* Todos los roles siguen CONTRIBUTING.es.md, escriben los comentarios primero en español y luego en inglés, y nunca agregan atribución a commits, PRs ni comentarios

## Skills

Las skills del proyecto viven en `.claude/skills/<nombre>/SKILL.md`. Son texto y se revisan como código (`.claude/` tiene responsable de código).

* `gym-ui-craft`: oficio de interfaz para `apps/web`. Está subordinada a `CLAUDE.md`, `CONTRIBUTING.md` y el ADR 0014, y lo dice en su sección de precedencia
* Una skill del proyecto no lleva scripts, hooks ni descargas. Una skill que necesite alguno de ellos pasa antes por un ADR
* Las skills de terceros nunca se copian a este repositorio. Se revisan en solo lectura, se fijan a un commit y se guardan en la carpeta de usuario de cada equipo, sin actualizarlas con `git pull`
* Una skill que cambia las reglas de diseño cambia en el mismo pull request que el ADR que las fija

## Flujo de un issue

* `tech-lead` deja el issue listo, ver [work-batches.es.md](work-batches.es.md)
* `dev` lo trabaja en una rama y abre el pull request
* `qa` lo verifica y devuelve su informe a quien lo llamó, que lo publica en el pull request
* `dev` corrige los hallazgos bloqueantes
* `reviewer-qa-security` hace la revisión final independiente
* La persona dueña confirma y el pull request se fusiona con squash
* `reviewer-legal-privacy` y `reviewer-health` participan antes de abrir al piloto una función con datos de salud
  * `reviewer-legal-privacy` también participa en cualquier cambio del aviso de privacidad, la casilla de consentimiento o la lista de proveedores
* Los dos devuelven el informe a quien los llama
  * Esa persona guarda la versión privada completa fuera del repositorio y publica solo un resumen seguro para un repositorio público
  * La confirmación humana se anota en el issue, nunca la hace el agente
* Cada paso se pide con palabras simples, por ejemplo "Trabaja el issue 64 con dev" o "Que el revisor revise el pull request 80"

## Revisión independiente

* Una revisión independiente la hace un agente revisor aparte, y una persona cuando hay una disponible
* El revisor no es el agente que escribió el cambio
* Agrega la etiqueta `risk: health data` solo en los casos de la sección de uso de las etiquetas de [CONTRIBUTING.es.md](../CONTRIBUTING.es.md)
* Usa `status: needs review` mientras esperas y `status: blocked` cuando el pull request no puede avanzar

Qué revisa el revisor:

* Corrección: casos límite, manejo de errores y condiciones de carrera
* Pruebas: el comportamiento nuevo está cubierto y las pruebas son deterministas
* Seguridad basada en OWASP: inyección, control de acceso roto, manejo de auth y sesiones, SSRF, deserialización insegura y dependencias vulnerables
* Control de acceso: cada consulta revisa el rol y la propiedad, y un coach solo ve a clientes que aceptaron
* Base de datos: seguridad por fila en las tablas con datos personales
* Privacidad: los datos de salud se minimizan, nunca se registran en logs y se pueden borrar a petición
* Secretos: ninguno en el código, el historial ni los logs
* i18n: ningún texto para personas usuarias escrito a mano en el código
* Accesibilidad y rendimiento básicos en los cambios de interfaz
* Lo que falta: pruebas, rutas de error, revisiones de permisos y marcha atrás

Hallazgos:

* Cada hallazgo se etiqueta como bloqueante, sugerencia o pregunta
* Bloqueante significa que el pull request no se puede fusionar hasta corregir el punto
* Una sugerencia o una pregunta no bloquea. Separa lo que debe cambiar de una preferencia
* El revisor aprueba solo cuando no hay ningún hallazgo bloqueante abierto y el CI está en verde
* Cuando el CI no puede correr, el revisor aprueba solo si se cumplen las condiciones de la sección de facturación de CONTRIBUTING.md y ha visto
  evidencia de las pruebas locales en el commit exacto de la cabeza
* Si no, no aprueba y dice qué condición falta

Severidad de los hallazgos:

* Bloqueante:
  * control de acceso ausente o débil en una tabla, función o ruta con datos de salud
  * un secreto o datos de salud reales en el repositorio
  * una migración sin nota de marcha atrás
  * un valor erróneo, o que falta sin aviso, que puede llegar a un resultado
  * un check en rojo o que no se leyó
* Sugerencia: nombres, estructura, una prueba extra para un caso límite poco probable y una cobertura más amplia que puede esperar a un issue de seguimiento
* Pregunta: algo que quien escribió el cambio debe explicar. No bloquea
* Denegación de servicio:
  * bloqueante cuando una sola petición de tamaño realista, de una persona anónima o con sesión, puede colgar el servidor, agotar la memoria o bloquear una tabla
  * una sugerencia cuando necesita mucho más tráfico que el del piloto. La inundación de tráfico y los bots tienen sus propios issues
* Un criterio cumplido a medias es bloqueante. No bloquea solo cuando se cumple todo esto:
  * el pull request dice qué falta
  * usa `Refs` en vez de `Closes` o nombra un issue de seguimiento
  * ningún resultado depende de lo que falta
  * la persona dueña lo acepta
* El pull request 60 y el issue 63 son un ejemplo de un criterio cumplido a medias que no bloquea

Cómo se aplican los hallazgos:

* Quien escribió el cambio corrige cada hallazgo bloqueante en un commit nuevo de la misma rama
* El commit de la cabeza cambia, así que las pruebas locales vuelven a correr con el commit exacto nuevo (ver la sección de facturación más abajo)
* El revisor mira las correcciones antes de aprobar

## Formato de los comentarios de review

* Cada comentario de review se escribe primero en español y luego en inglés
* Corto, amable, con viñetas con `*` y sin guiones como puntuación
* Explica el riesgo y muestra la corrección, nunca avergüences

```
ES
* Gracias por el cambio. ¿Podrías validar este campo antes de guardarlo?

EN
* Thanks for the change. Could you validate this field before saving it?
```

## Forma de un hallazgo

* Los revisores, `qa` y `tech-lead` (cuando revisa) reportan cada hallazgo con los mismos campos:
  * id
  * hallazgo
  * evidencia, con archivo y línea
  * severidad: bloqueante, sugerencia o pregunta
  * quién confirma
  * público o privado
* `reviewer-legal-privacy` mantiene su escala Alta, Media y Baja, que se lee como bloqueante para la apertura, bloqueante antes de abrir y sugerencia
* `reviewer-health` y `reviewer-legal-privacy` mantienen su tabla y suman sus propias columnas (fuente y fecha, riesgo) a estos campos
* Todo informe termina con un veredicto de una línea en español y en inglés
* `reviewer-health` y `reviewer-legal-privacy` terminan además con "Inputs read" (rutas), "Searches made" (consultas genéricas o ninguna), "Not reviewed" y "Open sign-offs"
  * Las confirmaciones pendientes se listan y el agente nunca las marca como confirmadas: quien lo llama pregunta a la persona
* Un hallazgo ya conocido de una pasada anterior se cita como N-k (issue N, punto k). Las preguntas para la persona humana terminan en el issue de preguntas que indique quien llama, con `status: needs owner`. Quién puede firmar se define por rol y se anota sin nombres
* Un hallazgo privado: un fallo real va solo por el canal privado de [SECURITY.es.md](../SECURITY.es.md)
  * El resumen público dice solo "existe un hallazgo privado, usa el canal de SECURITY", sin detalle
  * Los informes describen controles, nunca fallos, porque el repositorio es público. Vale para todos los revisores y para `security-watch`

## Entrega sin pull request

* Cuando quien llama aún no tiene un pull request, el informe da:
  * la rama y el commit
  * qué cambió
  * qué se verificó y contra qué, y qué no se verificó
  * qué falta antes del pull request
* Una revisión sin pull request o sin informe de QA igual lee el diff contra `origin/main` y dice cuál de los tres falta: pull request, CI o informe de QA
* El veredicto vale entonces solo para ese commit y no es una aprobación

## Idioma del informe a quien llama

* Un informe a quien llamó al agente se escribe primero en español y luego en inglés, como un comentario
* Todo lo que se publica en GitHub sigue el mismo orden

## Quién publica y quién fusiona

* Los agentes revisores devuelven el informe a quien los llamó. No publican comentarios, no abren issues y no fusionan, aunque tengan `Bash`
* Quien llama publica el veredicto como comentario, primero en español y luego en inglés, y nombra el commit exacto que cubre
* "Aprueba" en este documento significa un veredicto sin bloqueos en el informe. No es el botón de aprobar de GitHub
* Nadie fusiona sin el OK explícito de la persona dueña para ese pull request
* La sección de facturación de abajo fija las condiciones para cuando el CI no puede correr
* No reemplaza ese OK, salvo que la persona dueña lo delegue por escrito, ver [work-batches.es.md](work-batches.es.md)

## Estado de los checks

* Lee el último resultado de cada check y no el resumen del pull request. `gh pr view N --json statusCheckRollup` lista cada ejecución, y cuenta la última de cada nombre
* `policy` puede fallar en la primera ejecución cuando empieza antes de que GitHub aplique las etiquetas. Las siguientes pasan. Comprueba que la última esté en verde antes de fusionar
* `mergeable` puede decir `UNKNOWN` unos segundos después de que `main` cambia. Pregunta de nuevo
* Agrega etiquetas a un pull request con la API REST: `gh api -X POST repos/OWNER/REPO/issues/N/labels -f 'labels[]=NAME'`. `gh pr edit` falla con un error de GraphQL sobre proyectos clásicos. `gh issue view` puede fallar igual: usa `gh api repos/OWNER/REPO/issues/N`

## Cuando el CI no puede correr por facturación

* Si todos los jobs de GitHub Actions fallan al iniciar con el mensaje de pagos fallidos o del límite de gasto, es un bloqueo de facturación y no un fallo del código
* Los minutos gratuitos del mes pueden agotarse. Se renuevan en la fecha del ciclo de facturación
* Sin el OK de la persona dueña para ese pull request, o una delegación por escrito, el agente espera. Con él, puede fusionar solo si todo lo siguiente se cumple, y si algo falla espera:
  * Lint, typecheck, todas las pruebas y el build pasan en local con el commit exacto de la cabeza del pull request, después de fusionar el último `main` en la rama
  * Una revisión independiente aprobó el pull request y sus puntos bloqueantes están corregidos
  * Las líneas agregadas se revisaron en busca de secretos, datos personales de salud y `Ejemplo referencia/`
  * Los commits y el cuerpo del PR cumplen las reglas de commits y atribución
  * Una migración se ensayó en gym-QAE y se auditó, y luego se aplicó en gym-dev antes de fusionar
* Las pruebas locales son las mismas que corre el CI: `pnpm lint`, `pnpm typecheck`, `pnpm test` y `pnpm build`
* Cuando la facturación se arregle, el CI vuelve a correr y cualquier fallo se corrige en un pull request nuevo
* La fusión y el motivo se anotan en el registro de Notion

## Migraciones

* Un agente nunca aplica una migración a ninguna base real, gym-dev y gym-QAE incluidas
* El ensayo en gym-QAE y la aplicación en gym-dev pertenecen al flujo de la persona responsable
* El procedimiento está en [migrations.md](migrations.md): ensayar en gym-QAE, auditar, respaldar gym-dev, aplicar en gym-dev antes de fusionar, verificar y anotar
* Reversible significa que el encabezado de la migración tiene una nota de marcha atrás en SQL. Ninguna herramienta la ejecuta por ti
* Un respaldo de gym-dev va antes de cada migración. Ver [backups.md](backups.md)

## Repositorio público

* El repositorio es público. Cualquier persona puede leer issues, pull requests, comentarios y reviews
* Un hallazgo real de seguridad nunca va en un issue, un pull request, un comentario ni una review. Se reporta por el canal privado de [SECURITY.es.md](../SECURITY.es.md) y se avisa a la persona dueña
* Un issue de refuerzo dice qué verificar, probar o documentar. No describe un fallo conocido
* Un aviso de un paquete público puede ir en un issue con la etiqueta `type: security`
* Sin nombres, correos, claves ni datos de salud personales en ningún sitio. Los commits usan el correo noreply de GitHub

## Datos reales solo para validar

* Los datos de salud reales y las bases reales (gym-dev, gym-QAE y producción) solo se leen, y solo por el flujo de la persona dueña
* Un agente nunca aplica una migración ni escribe en ellas, ver la sección de migraciones
* Nunca se envían a servicios externos, ni ellas ni sus valores, búsquedas incluidas
* Los exportes van a una carpeta temporal fuera del repositorio y se borran cuando termina la comprobación
* Sin nombres, valores ni identificadores de ellos en el repositorio, los commits, los issues, los pull requests ni los informes. Se informan conteos y coincidencias
* Las pruebas usan datos inventados

## Un árbol de trabajo por agente

* Varios agentes pueden trabajar a la vez. Nunca compartas la carpeta principal: un cambio de rama ahí rompe el trabajo de los demás
* Cada agente que escribe trabaja en su propio `git worktree`, en una carpeta temporal (el scratchpad de la sesión si lo tienes), nunca en la carpeta principal
* Créalo desde `origin/main`: `git fetch origin && git worktree add /tmp/NOMBRE/wt-ISSUE -b TIPO/nombre-corto origin/main`
* Enlaza las dependencias en vez de instalarlas otra vez: `ln -s /ruta/principal/node_modules /tmp/NOMBRE/wt-ISSUE/node_modules`. Repite con el `node_modules` de cada paquete que corras
* Trabaja, confirma y sube solo desde esa carpeta
* Agrega los archivos por nombre, nunca con `git add -A`, y revisa `git status` antes de confirmar, para no confirmar el enlace
* No dejes ediciones temporales sin confirmar, ni en migraciones ni en otro lugar. Si una prueba necesita un cambio, confírmalo o revíertelo
* Quita el árbol al terminar: `git worktree remove --force /tmp/NOMBRE/wt-ISSUE`, luego `git worktree prune`. El enlace se va con él y el `node_modules` real se queda
* Los agentes de solo lectura revisan desde el árbol de la rama del PR (`git worktree add` de esa rama, o `gh api` GET). Nunca cambian de rama en la carpeta principal

## Pruebas locales con poca memoria

* Una corrida completa sin caché puede agotar la memoria de una laptop y cerrar la sesión, como pasó el 2026-11-28
* Corre un paquete a la vez y con pocos workers, por ejemplo `pnpm exec vitest run ARCHIVO --maxWorkers=1`
* `scripts/check-local.sh` corre un paquete a la vez con 2 workers por defecto, que se ajustan con `CHECK_TEST_WORKERS`. Una corrida completa se midió en unos 4,5 minutos y unos 2,7 GB
* Avisa a la persona dueña antes de una corrida completa sin caché. Nunca hagas dos corridas pesadas a la vez, agentes incluidos

## Revisión diaria de seguridad y el registro de Notion

* Cada día se revisan noticias y avisos de seguridad de nuestro stack: Next.js, npm, Supabase, GitHub Actions, autenticación y datos de salud
* Cada revisión se anota en la página de Notion "Boletin de ciberseguridad" con fuentes y acciones concretas
* Las acciones que necesitan código se vuelven issues con la etiqueta `type: security`
* Llama a `security-watch` una vez al día, y también cuando se anuncie un aviso de seguridad para el stack
* Quien lo llama publica el resultado: la entrada en el boletín de Notion y un issue por cada aviso público que necesite acción. El agente nunca escribe en Notion ni abre issues
* Antes de abrir un issue público `type: security` por un aviso grave, quien lo llama revisa [vulnerability-triage.es.md](vulnerability-triage.es.md)
* Un hallazgo real sobre nuestro propio código no se escribe en un issue, un pull request ni el boletín: va por el canal privado de [SECURITY.es.md](../SECURITY.es.md)
* El espacio de Notion es privado. Contiene el registro del proyecto, la página de traspaso y el boletín de ciberseguridad
* Anota en el registro del proyecto lo aprendido o decidido, cada fusión hecha bajo la cláusula de facturación, cada migración y cada respaldo

## Trabajar desde dos computadoras (pc1 y pc2)

* pc1 es la laptop con Linux y pc2 es la computadora con Windows. Las dos usan la misma cuenta de GitHub, así que todo parece venir de la persona dueña
* El estado vive en GitHub: las etiquetas `status:`, `pc1` y `pc2`, la persona asignada y el hito. No vive en la memoria de una sesión
* Cada issue y pull request que toma una computadora lleva `pc1` o `pc2`
* Antes de empezar y después de cada merge, actualiza la copia local con `git fetch --prune` y `git pull --ff-only`, para que no se pierda ningún cambio
* Antes de empujar a una rama, corre `git fetch` y mira quién la tocó por última vez. Si cambió hace poco, pregunta primero
* Una sesión por pull request a la vez. Avísalo en un comentario cuando empiece una ronda de correcciones
* Los commits usan el correo noreply de GitHub, sea cual sea la computadora que los hace

## La computadora de revisión

* La persona dueña elige una computadora para la revisión final. Las otras implementan
* Corre `scripts/check-local.sh` y la revisión final de `reviewer-qa-security` en cada pull request
* La sesión de esa computadora es quien llama al agente revisor, así que publica el informe como comentario
* El veredicto nombra el commit exacto y vale solo para él. Un commit nuevo necesita una revisión nueva
* No aprueba ni fusiona en GitHub. La persona dueña decide cada merge y lo dice para ese pull request
* Antes de fusionar, comprueba que no llegó ningún commit después del veredicto. Fusiona un pull request a la vez y rebasa el siguiente sobre `main`
* El CI de GitHub sigue corriendo. La computadora de revisión se suma a él y no lo reemplaza

## Decisiones solo para la persona dueña

* Los ADR, la licencia, los ajustes de GitHub (rulesets, secretos y protección) y todo merge
* Los agentes las preparan y marcan el issue con `status: needs owner`

## Commits y pull requests

Commits:

* En inglés, con Conventional Commits: `type(scope): subject`
* Tipos: feat, fix, docs, chore, refactor, test, ci, perf y build
* Un cambio lógico por commit, con un asunto de hasta 72 caracteres en modo imperativo
* Activa el hook una vez por clon: `git config core.hooksPath .githooks`

Pull requests:

* Título: `type(scope): English title / título en español`, con una barra y un espacio a cada lado
* Cuerpo: primero `## Resumen`, luego `## Summary`, con la plantilla de `.github/PULL_REQUEST_TEMPLATE.md`
* Las etiquetas y el hito se copian del issue que cierra el pull request
* El workflow Policy revisa el título, las dos secciones, las etiquetas y el hito
* Fusión con squash. El cuerpo del squash sale del cuerpo del PR

Nunca:

* Agregar una línea de coautor, una firma ni una mención a una herramienta de IA en commits, PRs, issues, comentarios o reviews
* Subir la carpeta `Ejemplo referencia/` ni datos personales de salud
* Escribir una contraseña, una llave o una cadena de conexión en un chat, un issue, un PR o un commit

## Palabras que rechaza el hook de commits

* `.githooks/commit-msg` rechaza un mensaje que contenga, en mayúsculas o minúsculas: `co-authored-by`, `claude`, `anthropic`, `generated with` o el emoji de robot
* El workflow Policy revisa las mismas palabras en el título del PR, el cuerpo del PR y cada mensaje de commit
* El hook no bloquea la palabra IA sola, pero la regla de no mencionar una herramienta de IA sigue vigente
* El hook también rechaza una primera línea que no tenga la forma `type(scope): subject`, con un asunto de al menos 3 caracteres
* El scope usa solo letras minúsculas, dígitos y guiones
* En los archivos, los archivos de rol de `.claude/agents` y este documento pueden describir el rol del agente revisor de forma objetiva, con palabras comunes
* En commits y texto de PR nunca escribas la ruta de la carpeta de agentes ni esas palabras, ni para describir el cambio. Di "definiciones de agentes"
