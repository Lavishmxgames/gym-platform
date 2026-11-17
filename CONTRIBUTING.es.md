English: [CONTRIBUTING.md](CONTRIBUTING.md)

# Contribuir

* Guía de arranque: [docs/setup.md](docs/setup.md)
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
* El hook revisa el formato y la regla de atribución. El límite de 72 caracteres es por convención

## Ramas

* `feat/nombre-corto`, `fix/nombre-corto`, `chore/nombre-corto`, `docs/nombre-corto`
* Se trabaja a partir de un issue
* `main` está protegida solo por convención: los cambios entran por pull requests y se fusionan con squash
* La protección de ramas de GitHub no está disponible para este repositorio privado en un plan gratuito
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
  * Agrega `risk: health data` cuando el cambio toca datos de salud sensibles y necesita una revisión de seguridad independiente
* Usa `status: needs review` mientras esperas una revisión y `status: blocked` cuando no puede avanzar
* Fusión con squash, el CI debe estar en verde
* Con muchos commits, el cuerpo del squash explica el cambio en viñetas y sale del cuerpo del PR

### Cuando el CI no puede correr por facturación

* Si todos los jobs de GitHub Actions fallan al iniciar con el mensaje de pagos fallidos o del límite de gasto, es un bloqueo de facturación y no un fallo del código
* Los minutos gratuitos del mes pueden agotarse. Se renuevan en la fecha del ciclo de facturación
* El agente decide si fusiona o espera. Puede fusionar solo si todo lo siguiente se cumple, y si algo falla espera:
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
* Las GitHub Actions se fijan a un SHA de commit completo, con la versión en un comentario
* Las versiones nuevas de dependencias esperan 24 horas antes de instalarse, ver `minimumReleaseAge` en `pnpm-workspace.yaml`

## Issues y etiquetas

* Usa las plantillas, una por tipo
* Etiquetas: `type:`, `area:`, `priority:`, `phase:`, y `status:` o `risk:` cuando aplique
* El script `scripts/setup-github.sh` crea las etiquetas del proyecto y los hitos. Las etiquetas por defecto de GitHub y las de Dependabot existen aparte
* Cada issue pertenece a un hito que corresponde a una fase de la hoja de ruta
