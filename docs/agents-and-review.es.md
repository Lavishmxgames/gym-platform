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
  * Abre el pull request con la plantilla y lo mantiene en verde
* `tech-lead`: planea el trabajo, escribe ADR y revisa el diseño de los pull requests
  * Herramientas: Read, Grep, Glob, Bash, WebSearch, WebFetch
  * Convierte metas en issues pequeños con criterios de aceptación, etiquetas e hito
  * Escribe un ADR con al menos dos alternativas para cada decisión costosa de revertir
  * Rechaza pull requests sin pruebas para el comportamiento nuevo y avisa de todo cambio que obligue a un servicio de pago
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
* Todos los roles siguen CONTRIBUTING.es.md, escriben los comentarios primero en español y luego en inglés, y nunca agregan atribución a commits, PRs ni comentarios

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

## Cuando el CI no puede correr por facturación

* Si todos los jobs de GitHub Actions fallan al iniciar con el mensaje de pagos fallidos o del límite de gasto, es un bloqueo de facturación y no un fallo del código
* Los minutos gratuitos del mes pueden agotarse. Se renuevan en la fecha del ciclo de facturación
* El agente decide si fusiona o espera. Puede fusionar solo si todo lo siguiente se cumple, y si algo falla espera:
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

## Revisión diaria de seguridad y el registro de Notion

* Cada día se revisan noticias y avisos de seguridad de nuestro stack: Next.js, npm, Supabase, GitHub Actions, autenticación y datos de salud
* Cada revisión se anota en la página de Notion "Boletin de ciberseguridad" con fuentes y acciones concretas
* Las acciones que necesitan código se vuelven issues con la etiqueta `type: security`
* El espacio de Notion es privado. Contiene el registro del proyecto, la página de traspaso y el boletín de ciberseguridad
* Anota en el registro del proyecto lo aprendido o decidido, cada fusión hecha bajo la cláusula de facturación, cada migración y cada respaldo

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
