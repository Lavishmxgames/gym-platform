English: [CONTRIBUTING.md](CONTRIBUTING.md)

# Contribuir

* Guía de arranque: [docs/setup.md](docs/setup.md)
* Código de conducta: [CODIGO_DE_CONDUCTA.md](CODIGO_DE_CONDUCTA.md)
* README: [README.es.md](README.es.md)
* Índice de la documentación: [docs/README.es.md](docs/README.es.md)

## Reglas obligatorias

* Nunca agregar una línea de coautor, una firma ni una mención a una herramienta de IA en commits, PRs, issues, comentarios o reviews
* El hook local `.githooks/commit-msg` y el workflow Policy en el CI hacen cumplir esta regla
* Activa el hook una vez por clon: `git config core.hooksPath .githooks`
* Nunca subir la carpeta `Ejemplo referencia/` ni datos personales de salud
* El control de acceso vive en la base de datos con seguridad por fila, nunca solo en el middleware o un proxy

## Idioma de los documentos

* Cada documento se escribe en inglés claro, amable y corto, en `NAME.md`
* Al lado va su versión en español, `NAME.es.md`, con la misma estructura y los mismos títulos
* El texto en español es natural y neutro, con acentos y la letra ñ, no una traducción automática
* Cada archivo lleva una línea de enlace a su versión par dentro de sus primeras 5 líneas. Los ADR la ponen justo debajo del título
  * En el archivo en inglés: `Español: [NAME.es.md](NAME.es.md)`
  * En el archivo en español: `English: [NAME.md](NAME.md)`
* Los ADR son la excepción. La versión en español lleva solo el estado, un resumen corto y la decisión, en 2 a 4 líneas. El texto largo queda solo en inglés
* Los archivos que son datos o plantillas no tienen versión par: `docs/examples` y `docs/adr/0000-template.md`
* La versión en español se actualiza en el mismo PR que el archivo en inglés

### Revisar los pares

* Ejecuta `node scripts/check-docs-pairs.mjs` desde la raíz del repositorio
* Falla cuando un archivo no tiene versión par, o cuando las primeras 5 líneas no la enlazan (`LINK_LINES = 5` en el script)
* Los archivos exentos están en el encabezado del script
* Todavía no forma parte del CI

## Estilo de escritura

* Amable, humano, claro, corto y conciso
* Frases cortas y párrafos cortos, líneas de menos de unos 200 caracteres
* Viñetas con `*`, nunca `-` y nunca párrafos largos
* Sin guiones como puntuación. Un guion está bien dentro de palabras compuestas, nombres de archivo, opciones de comandos y código
* Sin rayas largas ni cortas, sin emojis, sin símbolos decorativos, sin signos de exclamación, sin exageraciones, sin mayúsculas para gritar
* Sin historias del pasado en los documentos de referencia, se dice lo que es cierto hoy
* Los cuerpos de PR y los comentarios de review siguen otro orden: primero español, luego inglés

## Commits

* Idioma: inglés
* Formato: Conventional Commits, por ejemplo `feat(web): add workout log`
* Tipos: feat, fix, docs, chore, refactor, test, ci, perf, build
* Un cambio lógico por commit
* Asunto corto, hasta 72 caracteres, en modo imperativo
* El hook revisa el formato y la regla de atribución. El mensaje automático de un merge, como `Merge branch 'main' into ...`, queda exento de la revisión del formato
* El límite de 72 caracteres es por convención

## Ramas

* `feat/nombre-corto`, `fix/nombre-corto`, `chore/nombre-corto`, `docs/nombre-corto`
* Vercel nunca despliega una rama `docs/`, así que úsala solo para documentos
* Se trabaja a partir de un issue
* `main` está protegida por un ruleset de GitHub: solo la persona dueña fusiona en ella. Los cambios van por pull requests y se fusionan con squash
* `.github/CODEOWNERS` indica la persona responsable de cada ruta

## Pull requests

* Formato del título: `type(scope): English title / título en español`
  * Una barra con un espacio a cada lado separa los dos idiomas
  * Ejemplo: `docs(root): language convention / convención de idioma`
  * El workflow Policy revisa este formato
* No hace falta número en el título, GitHub agrega `(#N)` al final al hacer squash
* El cuerpo es bilingüe: primero `## Resumen`, luego `## Summary`. Usa la plantilla de `.github/PULL_REQUEST_TEMPLATE.md`
* Enlaza el issue con `Closes #n`
* Las etiquetas y el hito se copian del issue que cierra el PR
  * El workflow Policy exige una etiqueta `type:`, una `area:`, una `phase:` y un hito
  * Agrega `risk: health data` solo en los casos de la sección de uso de las etiquetas, más abajo
* Usa `status: needs review` mientras esperas una revisión y `status: blocked` cuando no puede avanzar
* Fusión con squash, el CI debe estar en verde
* Con muchos commits, el cuerpo del squash explica el cambio en viñetas y sale del cuerpo del PR

### Cuando el CI no puede correr por facturación

* Si todos los jobs de GitHub Actions fallan al iniciar con el mensaje de pagos fallidos o del límite de gasto, es un bloqueo de facturación y no un fallo del código
* Los minutos gratuitos del mes pueden agotarse. Se renuevan en la fecha del ciclo de facturación
* Sin el OK de la persona dueña para ese pull request, o una delegación por escrito, el agente espera. Con él, puede fusionar solo si todo lo siguiente se cumple, y si algo falla espera:
  * lint, typecheck, todas las pruebas y el build pasan en local con el commit exacto de la cabeza del PR, después de fusionar el último `main` en la rama
  * una revisión independiente aprobó el PR y sus puntos bloqueantes están corregidos
  * las líneas agregadas se revisaron en busca de secretos, datos personales de salud y `Ejemplo referencia/`, y los commits y el cuerpo del PR cumplen las reglas de commits y atribución
  * una migración se ensayó en gym-QAE y se auditó, y luego se aplicó en gym-dev antes de fusionar
* Cuando la facturación se arregle, el CI vuelve a correr y cualquier fallo se corrige en un PR nuevo
* La fusión y el motivo se anotan en el registro de Notion

## Reviews y comentarios

* Cada comentario de review se escribe primero en español y luego en inglés
* Una revisión independiente la hace un agente revisor aparte, y una persona cuando hay una disponible
* Ejemplo:

```
ES
* Gracias por el cambio. ¿Podrías validar este campo antes de guardarlo?

EN
* Thanks for the change. Could you validate this field before saving it?
```

## Rutina de seguridad

* Cada día se revisan noticias y avisos de seguridad de nuestro stack: Next.js, npm, Supabase, GitHub Actions, autenticación y datos de salud
* Cada revisión se anota en la página de Notion "Boletin de ciberseguridad" con fuentes y acciones concretas
* El espacio de Notion es privado
* Las acciones que necesitan código se vuelven issues con la etiqueta `type: security`
* Los reportes se reciben, priorizan y corrigen como dice [docs/vulnerability-triage.es.md](docs/vulnerability-triage.es.md)
* Toda corrección de seguridad llega con una prueba de regresión que falla sin ella, en el mismo pull request
  * El flujo Policy hace fallar un pull request `type: security` o `fix(security)` que cambia código y ninguna prueba
  * Una corrección hecha en un fork privado temporal se comprueba a mano, porque ahí no corre ningún flujo
  * Una corrección que no se puede probar explica por qué en el cuerpo, en una línea que empieza con `Sin prueba de regresión:` o `No regression test:`
* Las GitHub Actions se fijan a un SHA de commit completo, con la versión en un comentario
* Las versiones nuevas de dependencias esperan 24 horas antes de instalarse, ver `minimumReleaseAge` en `pnpm-workspace.yaml`

## Regla de acceso a la base de datos

* Sin concatenar SQL, solo parámetros. Quien revisa rechaza un cambio que une texto en una consulta
* La app habla con PostgreSQL por el cliente de Supabase (`from`, `rpc`, con los valores como argumentos) y los scripts usan plantillas etiquetadas de postgres.js. Ambos envían cada valor como parámetro
* No se permite: `unsafe`, `sql.raw`, cadenas de `.or()` o `.filter()` con texto de una persona, un nombre de tabla o de función tomado de la entrada, una cadena SQL armada con `${}` o `+`
* En las funciones SQL, nunca ejecutes un texto armado con un argumento. Si de verdad hace falta SQL dinámico, usa `format` con `%I` para nombres y `%L` para valores, y explica el motivo en el PR
* Toda función `SECURITY DEFINER` fija `search_path = ''`
* Un patrón LIKE que viene de una persona escapa antes `\`, `%` y `_`
* `packages/db/src/sql-guard.test.ts` falla con estas formas. Una excepción va en su lista permitida con una razón escrita
* Una acción del servidor nueva que guarda texto libre añade su caso a `apps/web/src/app/actions/sql-injection.test.ts`. Una tabla o función nueva que recibe texto libre añade su caso a `packages/db/src/sql-injection.test.ts`
* Detalle: [docs/security.es.md](docs/security.es.md)

## Issues y etiquetas

* Usa las plantillas, una por tipo
* Etiquetas: `type:`, `area:`, `priority:`, `phase:`, y `status:` o `risk:` cuando aplique
* El script `scripts/setup-github.sh` crea las etiquetas del proyecto y los hitos. Las etiquetas por defecto de GitHub no se usan. Los pull requests de Dependabot reciben `type: chore` y `area: infra`
* Cada issue pertenece a un hito que corresponde a una fase de la hoja de ruta

### Uso de las etiquetas

* Las etiquetas que empiezan con `type:`, `area:`, `priority:` y `phase:` son el esquema del proyecto. Las etiquetas por defecto de GitHub, como `bug` y `enhancement`, no se usan
* `status: needs review` es solo para pull requests. Quítala cuando la revisión se apruebe o el pull request se fusione
* `status: blocked` es para issues y pull requests que no pueden avanzar
* `status: needs owner` es para issues que esperan a la persona dueña: credenciales, el panel de Supabase, una decisión o una aprobación de diseño
* `tanda: NOMBRE` pone un issue en una tanda de trabajo. Una por issue. Ver [docs/work-batches.es.md](docs/work-batches.es.md)
* `risk: health data` significa que el cambio necesita la revisión de seguridad independiente. Ponla primero en el issue y luego cópiala al pull request
* Aplica `risk: health data` solo cuando el cambio haga alguna de estas cosas:
  * agrega, cambia o elimina una tabla o columna con datos de salud: métricas corporales, registros de nutrición, entrenamientos realizados, objetivos, notas de dolor o lesión
  * cambia políticas de seguridad por fila, permisos o roles de esa tabla
  * cambia cómo se leen, exportan, borran o comparten esos datos con un entrenador, o cómo se envían a un tercero o a la IA
  * agrega o cambia código que lee o escribe esos datos, incluidas las rutas que usan la clave de service role o una función security definer
  * cambia el acceso o el consentimiento del entrenador, el consentimiento de registro o la asignación de roles
  * cambia el registro, la analítica o el reporte de errores de forma que pueda capturar esos datos
* No la apliques a textos de la interfaz, estilos, traducciones, documentos, actualizaciones de dependencias, ni a pruebas que no toquen una ruta de datos real
* Ante la duda, agrégala. Quien revisa también puede agregarla a un pull request que la olvidó
