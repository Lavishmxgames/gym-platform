English: [zero-day-response.md](zero-day-response.md)

# Respuesta ante día cero

* Plan para una falla en Next.js, Node, PostgreSQL, Supabase o una dependencia que aún no tiene corrección, o cuya corrección todavía no sale. Issue 54, punto 23 de la lista de amenazas
* No se puede evitar. El objetivo es reaccionar rápido y mantener el daño pequeño
* Es una revisión y un plan. Describe controles y pasos, y no dice nada sobre el estado real de ningún panel
* Relacionados: [vulnerability-triage.es.md](vulnerability-triage.es.md), [runbooks.es.md](runbooks.es.md), [release-switch.es.md](release-switch.es.md), [traffic-floods.es.md](traffic-floods.es.md)
* Relacionados: [secrets-inventory.es.md](secrets-inventory.es.md), [environments.es.md](environments.es.md), [security.es.md](security.es.md)
* Relacionados: [supply-chain-and-installers.es.md](supply-chain-and-installers.es.md)

## 1. Quién decide

* Decide el dueño. Nada cambia en producción sin el dueño
* Severidad y tiempos objetivo: [vulnerability-triage.es.md](vulnerability-triage.es.md). Ante la duda, toma la severidad más alta
* La regla de respaldo es la del documento de triaje: en un reporte crítico el dueño nombra a una persona de respaldo, o los objetivos se pausan durante ausencias anunciadas
* Un agente prepara el cambio, el análisis y el borrador del aviso. El dueño pulsa cada botón de los paneles y fusiona
* Las variables de Vercel, los ajustes de Supabase y los de Cloudflare son pasos del dueño, ver [environments.es.md](environments.es.md)
* Nunca escribas los detalles de una falla abierta en un issue, un commit o un PR públicos. Usa primero el reporte privado, ver [vulnerability-triage.es.md](vulnerability-triage.es.md)

## 2. Del aviso a la acción

* Los pasos del dueño están marcados con "Dueño". El resto lo puede preparar un agente

### Paso 1. Confirma que lo usamos

* Lee el aviso: paquete afectado, versiones afectadas y si existe una corrección
* Busca la versión instalada: `pnpm why <paquete>` y `pnpm-lock.yaml`. Para Node, `node --version` y el ajuste de Node en Vercel
* Comprueba que nuestro código llega a la parte afectada.
  * Una herramienta solo de desarrollo no es un riesgo de producción, ver "Responder a una alerta de Dependabot o de auditoría" en [runbooks.es.md](runbooks.es.md)
* Si no la usamos, anota el hallazgo en el boletín y termina

### Paso 2. Decide una mitigación temporal

* Decide el dueño. Elige el paso más pequeño que cierre la entrada, ver la sección 3
  * Apaga la función afectada con un interruptor, si existe
  * Refuerza lo que está delante: Attack Mode de Vercel o una regla del firewall, ver [traffic-floods.es.md](traffic-floods.es.md)
  * Si nada más sirve, vuelve al despliegue anterior en Vercel, si ese no tiene la falla. Comprueba en el panel que la función existe en el plan
* El registro cerrado, el CAPTCHA y la seguridad a nivel de fila se mantienen siempre. No son parte de la respuesta, son la base

### Paso 3. Actualiza o fija la versión

* Si existe una versión corregida, actualízala en una rama `chore/` o `fix/`, como en [runbooks.es.md](runbooks.es.md)
* Si no hay corrección, fija la última versión sin la falla, o agrega un override en `pnpm-workspace.yaml` con el aviso nombrado en un comentario. Es el patrón que ya se usa ahí
* La espera de 24 horas para versiones nuevas (`minimumReleaseAge`) es un control de la cadena de suministro.
  * Esperar es lo normal. Saltarla para una corrección crítica es decisión del dueño, escrita en el PR
* `@supabase/*`, `postgres` y `drizzle-orm` esperan 7 días, salvo que la subida corrija un aviso de seguridad, ver ADR 0033
* En las GitHub Actions conserva el SHA completo del commit y la versión en un comentario
* Una corrección de seguridad lleva una prueba de regresión, ver [vulnerability-triage.es.md](vulnerability-triage.es.md)
* Ejecuta `pnpm lint`, `pnpm typecheck`, `pnpm test` y `pnpm build`

### Paso 4. Vuelve a desplegar. Dueño

* El dueño fusiona el PR. Production sigue a `main`, así que Vercel lo construye
* Cambiar una variable de Vercel también exige un despliegue nuevo
* Una corrección de Node puede exigir que el ajuste de Node en Vercel sea la línea corregida. Compruébalo en el panel y luego sube el mínimo del CI, ver la sección 5

### Paso 5. Verifica

* Abre el sitio en producción, inicia sesión con una cuenta de prueba y abre Hoy, el registro y Mi cuenta
* Confirma que la versión corregida es la que corre: el lockfile del commit fusionado y el despliegue de ese commit en Vercel
* Revisa el reporte de la política de contenido y los registros de Vercel por errores nuevos
* Quita la mitigación temporal solo si la corrección ya la hace innecesaria. Anota la fecha

### Paso 6. Avisa. Dueño

* Avisa a las personas del piloto solo si sus datos o su uso pueden verse afectados, con la plantilla de [vulnerability-triage.es.md](vulnerability-triage.es.md)
* Primero en español, luego en inglés. Palabras simples, sin detalles técnicos que ayuden a un atacante
* Escribe "cambia tu contraseña" solo cuando sea verdad
* Tiempos objetivo: ver la tabla del documento de triaje

### Paso 7. Registra

* Anota el resultado en la página de Notion "Boletin de ciberseguridad", con fuentes y acciones. Dueño
* Abre un issue con la etiqueta `type: security` para cada seguimiento. Una decisión real va en un ADR

## 3. Interruptores que existen hoy

* Leídos del código el 2026-12-26. Solo una función tiene interruptor en el código. Cualquier otro cambio en la app es un cambio de código por PR
* Una variable de Vercel necesita un despliegue nuevo para aplicarse. Los ajustes del panel de Supabase se aplican al guardar

| Interruptor | Qué apaga | Dónde se cambia | Redespliegue | Quién |
| --- | --- | --- | --- | --- |
| `NUTRITION_ENABLED` | Toda la función de nutrición. No se borra ningún dato | Vercel, variable de Production, solo servidor. Quítala | Sí | Dueño |
| Registro cerrado | Las cuentas nuevas. Las existentes siguen funcionando | Supabase, Authentication, Sign In / Providers | No | Dueño |
| `CYCLE_ENABLED` | La función de seguimiento del ciclo, ADR 0037 | No está en el código hoy, la función no está construida | Sí | Dueño |

* `NUTRITION_ENABLED` apaga las pantallas, las acciones, la entrada de navegación, el bloque de Mi cuenta y el bloque de menú en Hoy. Cualquier valor distinto del texto exacto `true` es apagado
* `NUTRITION_ENABLED` está documentado como `true` en Production, ver [environments.es.md](environments.es.md)
* Para apagarlo, quítala o ponle cualquier valor distinto de `true`, y vuelve a desplegar
* Las banderas de pruebas y CI, como `PRIVACY_NOTICE_FINAL`, no son interruptores. Solo cambian cómo corren las pruebas
* `NUTRITION_ENABLED`: código en `apps/web/src/lib/nutrition-switch.ts`, detalle en [release-switch.es.md](release-switch.es.md)
* Registro cerrado: el ajuste es "Allow new users to sign up". Se espera que esté apagado, confírmalo en el panel, y mantenlo así. Mantén apagados también los accesos anónimos y OAuth
* `CYCLE_ENABLED`: cuando la función se construya, el interruptor seguirá el patrón de `nutrition-switch.ts` y se agregará a esta tabla
* Registro cerrado: detalle en [pilot-invitations.es.md](pilot-invitations.es.md), parte 1
* Palancas por persona, que no son interruptores: cada persona puede usar "Cerrar sesión en todos los dispositivos", ver [runbooks.es.md](runbooks.es.md)
* Las cuentas las crea y las quita el dueño en Supabase

### Ajustes que no son interruptores de emergencia

* Endurecen o protegen. No los apagues para reaccionar a una falla, salvo donde se indica
* `NEXT_PUBLIC_TURNSTILE_SITE_KEY` con la protección CAPTCHA de Supabase: protege el inicio de sesión, el registro y la recuperación
  * Si rompe el inicio de sesión, apaga primero la protección en Supabase, ver "Activar el CAPTCHA" en [runbooks.es.md](runbooks.es.md)
* `CSP_ENFORCE`: con el texto exacto `true` la política de contenido bloquea las violaciones, y si no, solo las reporta. No está definida en ningún entorno de Vercel. Solo endurece, ver ADR 0008
* El anclaje de región de Vercel y las llaves de Supabase y Vercel no son interruptores, ver [environments.es.md](environments.es.md)

### Lo que no tiene interruptor

* El inicio de sesión, los programas, el registro de entrenamientos, el check in, las importaciones y la exportación de la cuenta no tienen interruptor
* Para detener una, la respuesta es un cambio de código por PR, o volver al despliegue anterior
* Si una falla exige un interruptor nuevo, agrégalo en el PR de la corrección, con una prueba, y anótalo en la tabla de arriba

## 4. Superficie más pequeña

* Auditoría hecha el 2026-12-26, solo lectura
* Cada dependencia de los cuatro `package.json` (raíz, `apps/web`, `packages/db`, `packages/shared`) se comparó con los imports y los archivos de configuración
* Las herramientas de desarrollo de la raíz (`eslint`, `typescript`, `turbo`, `vitest` y los paquetes de ESLint) se compararon con `eslint.config.mjs`, `turbo.json` y las configuraciones de vitest
* Cada ruta y acción de servidor se comparó con sus referencias
* La auditoría no cambió ningún archivo, paquete ni ajuste, salvo lo que diga el PR

### Dependencias

* Cada dependencia de ejecución se importa: `next`, `react`, `react-dom`, `next-intl`, `zod`, `@supabase/ssr`, `@supabase/supabase-js`, `@gym/shared`, `drizzle-orm`, `postgres`
* Cada dependencia de desarrollo tiene un uso: pruebas, lint, tipos, compilación o un script
  * `drizzle-kit`: los scripts `db:` y `drizzle.config.ts`. `@electric-sql/pglite`: las pruebas de la base
  * `jsdom`: las pruebas de componentes. `@playwright/test`: la suite de extremo a extremo
* `@tailwindcss/postcss` lo lee `apps/web/postcss.config.mjs` y `tailwindcss` lo lee `globals.css`
* Una para revisar después, sin quitar: `postcss` es dependencia de desarrollo de `apps/web` y ningún archivo la importa
  * `@tailwindcss/postcss` trae su propia copia
  * Quitarla probablemente es seguro, pero cambia el lockfile y pide una compilación completa, así que es un seguimiento
* Los scripts de instalación están denegados por defecto en `pnpm-workspace.yaml`

### Rutas y acciones

* Cada `page.tsx` y `route.ts` se alcanza por un enlace, una redirección, el framework o una prueba
  * `/app/settings` es una redirección a Mi cuenta, conservada a propósito para marcadores antiguos
  * `/account-deleted` es el destino de la redirección de la acción de borrado
  * `/api/csp-report`, `/auth/callback`, `/app/account/export` y el manifiesto los usa el navegador o un formulario
* Cada función exportada en `apps/web/src/app/actions` tiene referencias fuera de su archivo y de sus pruebas
* Mantenlo así: quita una ruta o una acción en el mismo PR que quita su último uso

### Repetir la auditoría

* Antes de cada fase del piloto y después de un cambio grande de dependencias
* Una dependencia nueva necesita una razón en su PR. Prefiere la plataforma y las librerías que ya usamos

## 5. Revisión diaria y mínimo de Node

* La revisión diaria de avisos está en [CONTRIBUTING.es.md](../CONTRIBUTING.es.md), sección Rutina de seguridad. El resultado va al boletín. Es una tarea del dueño en Notion
* El mínimo de Node es `MIN_NODE` en `scripts/check-node-version.mjs`, hoy 24.24.0. El CI y el trabajo semanal de seguridad ejecutan el script y fallan por debajo

### Lista para mantener el mínimo al día

* Dónde subirlo
  * `MIN_NODE` y el comentario que nombra la versión, en `scripts/check-node-version.mjs`
  * "hoy X" en [setup.es.md](setup.es.md) y [setup.md](setup.md)
  * La línea `engines` sigue en `24.x` en la raíz y en `apps/web/package.json`
  * Una línea mayor nueva es un cambio aparte. También mueve los dos `node-version`, el ajuste de Node en Vercel y `@types/node`
* Qué comprobar
  * Ejecuta `node scripts/check-node-version.mjs` y `node --test scripts/check-node-version.test.mjs`. La prueba compara el mínimo con los engines, los dos workflows y los documentos de instalación
  * Ambos workflows usan `check-latest: true`, así que el runner recibe la versión 24 más reciente
  * El ajuste de Node en Vercel se espera que sea 24.x. Dueño: confirma en el panel que el despliegue corre al menos el mínimo
  * Avisa a las personas que actualicen su Node local
* Pasos completos: "Subir el mínimo de Node" en [runbooks.es.md](runbooks.es.md)

## Comprobaciones del dueño

* Son hechos que solo el dueño puede leer o hacer. Nada aquí afirma su estado
* [ ] Nombrar a una persona de respaldo para reportes críticos, o confirmar la regla de ausencia, ver [vulnerability-triage.es.md](vulnerability-triage.es.md)
* [ ] Vercel: confirmar que volver a un despliegue anterior existe en el plan
* [ ] Vercel: confirmar que el ajuste de Node se espera 24.x y que la versión en ejecución es al menos el mínimo
* [ ] Anotar el resultado de esta revisión en el boletín "Boletin de ciberseguridad"
