English: [supply-chain.md](supply-chain.md)

# Controles de la cadena de suministro

* Revisión de la defensa contra un paquete de npm o una acción de GitHub infectados. Issue 50, punto 19 de la lista de amenazas
* Comprueba cada control del [ADR 0033](adr/0033-dependency-policy.md) contra el repositorio y dice cómo se prueba cada uno
* Revisado el 2026-12-26. El estado de los ajustes de GitHub se leyó con la API ese día
* Relacionado: [security.es.md](security.es.md), [supply-chain-and-installers.es.md](supply-chain-and-installers.es.md) (archivos e instaladores), [vulnerability-triage.es.md](vulnerability-triage.es.md), [zero-day-response.es.md](zero-day-response.es.md), [secrets-inventory.es.md](secrets-inventory.es.md)

## 1. Qué se verificó

* Las pruebas guarda son `packages/db/src/supply-chain-controls.test.ts` y `packages/db/src/supply-chain.test.ts`. Solo leen archivos y corren en Windows y en Linux
* "Hueco corregido" significa que esta revisión cambió algo. Todo lo demás ya se cumplía

| Control | Dónde | Resultado | Guarda |
| --- | --- | --- | --- |
| Scripts de instalación denegados | `allowBuilds` en `pnpm-workspace.yaml`: `esbuild`, `@parcel/watcher` y `@swc/core` están en `false`, cada uno con su razón | Se cumple. El árbol instalado tiene exactamente esos paquetes con script de instalación y `pnpm ignored-builds` los lista | Ninguna entrada puede ser `true`, cada una lleva comentario, sin `onlyBuiltDependencies` ni `dangerouslyAllowAllBuilds`, y todo paquete instalado con script de instalación debe estar en la lista |
| Espera de 24 horas | `minimumReleaseAge: 1440` | Se cumple | Al menos 1440, sin `minimumReleaseAgeExclude` |
| Versiones exactas | `next-intl`, `@playwright/test` y `jsdom` en `apps/web/package.json`, `pnpm` en `packageManager` | Se cumple | `x.y.z` exacto en cada uno |
| Lockfile congelado | `pnpm install --frozen-lockfile` en `ci.yml` y `security.yml` | Se cumple | Todo `pnpm install` de un workflow lleva la bandera, sin `npm install` ni `yarn install` |
| Auditoría semanal | `security.yml`, cron los lunes a las 06:00 UTC, y en cada pull request y push a main | Se cumple. `pnpm audit --audit-level high` no reporta vulnerabilidades conocidas | Deben existir el horario y el paso de auditoría |
| Firmas del registro | `pnpm audit signatures` | Hueco corregido: no se ejecutaba. Verifica la firma ECDSA de cada paquete instalado, 386 verificados hoy. Tarda unos 8 segundos. Se añadió a `security.yml` y a `scripts/check-local.sh` | Debe existir el paso |
| Dependabot | `.github/dependabot.yml`: npm y github-actions, semanal, `cooldown` de 1 día, menores y parches agrupados, mayores solos, versiones exactas y clientes de auth y datos fuera del grupo | Se cumple | Ambos ecosistemas, semanal, cooldown, grupos y los nombres excluidos |
| CODEOWNERS | `.github/CODEOWNERS`: `*`, `/.github/`, `/scripts/`, `/pnpm-workspace.yaml` | Hueco corregido: el lockfile y los manifiestos solo estaban cubiertos por la línea general. Ahora tienen su propia línea | Las rutas listadas deben estar en el archivo |
| Permisos de los workflows | `permissions: contents: read` al inicio de cada workflow, más `pull-requests: read` en `policy.yml` y `security.yml` | Se cumple. El token por defecto del repositorio es de solo lectura | Cada job tiene permisos, sin `write-all`, sin `read-all`, sin permisos de escritura |
| Seguridad con forks | Los workflows corren con `pull_request` y `push`. Policy toma el título y el cuerpo por `env`, nunca en línea | Se cumple. Sin `pull_request_target` ni `workflow_run`. El único secreto es el `GITHUB_TOKEN` automático | Sin `pull_request_target`, sin `workflow_run`, sin secretos distintos de `GITHUB_TOKEN` |
| Checkout sin el token | `persist-credentials: false` en cada `actions/checkout` | Hueco corregido: el token quedaba en `.git/config` durante el job, así que un paso posterior o un paquete podía leerlo. Ningún job hace push | Cada paso de checkout necesita el ajuste |
| Fijación por SHA | Cada `uses:` es un SHA completo de 40 caracteres con la versión en un comentario | Se cumple | SHA y un comentario que empieza con `v` y un número |
| Acciones permitidas | Ver la sección 2 | Se cumple, sin diferencias | Toda acción debe ser `actions/*`, `github/*`, `gitleaks/gitleaks-action` o `pnpm/action-setup` |
| Nuestros propios scripts | Sin `preinstall`, `install`, `postinstall`, `prepare` ni `prepack` en ningún `package.json` | Se cumple | Falla si aparece uno |
| Origen de las dependencias | Sin dependencias git, URL, file ni link, solo versiones del registro y `workspace:*` | Se cumple | Falla con cualquier otra especificación |
| Ajuste del registro | Sin `.npmrc`, sin `registry` en `pnpm-workspace.yaml`, el valor por defecto es `https://registry.npmjs.org/` | Se cumple | Falla con otro registro |
| Integridad del lockfile | 420 paquetes bloqueados, cada uno resuelto solo por un hash `integrity`. Sin URL de tarball, sin commit de git, sin directorio | Se cumple | Falla con cualquier otra forma de `resolution` y con cualquier URL fuera de un mensaje `deprecated` |
| Dependencias nuevas recientes | Los paquetes añadidos por las subidas de seguridad de diciembre (`@eloqnt/*` y `@next/safe-image-optimization`) se revisaron a mano en el ADR 0033 | Se cumple. Sin script de instalación | La guarda de scripts de instalación |

## 2. Acciones permitidas

* Leído con `gh api repos/Lavishmxgames/gym-platform/actions/permissions` y `.../actions/permissions/selected-actions` el 2026-12-26
* Ajuste: las acciones permitidas son "selected", las acciones de GitHub están permitidas, los creadores verificados no, y el repositorio exige fijar por SHA completo (`sha_pinning_required: true`)
* Patrones permitidos: `gitleaks/gitleaks-action@*` y `pnpm/action-setup@*`

| Acción usada | Permitida por | Versión en los workflows |
| --- | --- | --- |
| `actions/checkout` | De GitHub | v7 |
| `actions/setup-node` | De GitHub | v7 |
| `pnpm/action-setup` | Patrón | v6.1.1 |
| `gitleaks/gitleaks-action` | Patrón | v3.0.0 |

* Sin diferencias: toda acción usada está permitida y todo patrón permitido se usa
* Otros ajustes leídos el mismo día: el token por defecto es `read`, los workflows no pueden aprobar pull requests, los workflows de cualquier colaborador externo esperan aprobación, las alertas y actualizaciones de seguridad de Dependabot están activas, el escaneo de secretos y la protección en push están activos
* La prueba guarda una copia de la lista permitida. Si el ajuste cambia, cambia la prueba en el mismo PR

## 3. Dependencias directas y dónde vigilarlas

* Cada dependencia directa de los tres `package.json` y del raíz. Una prueba falla si falta una en esta tabla
* Avisos de GitHub de un repositorio: `https://github.com/OWNER/REPO/security/advisories`. Versiones: `https://github.com/OWNER/REPO/releases`
* OSV por paquete: `https://osv.dev/list?q=PACKAGE&ecosystem=npm`
* La versión en línea de comandos que usa el agente de vigilancia: `gh api "/advisories?ecosystem=npm&affects=PACKAGE"`
* También es automático: las alertas de Dependabot del repositorio y `pnpm audit` cada semana

| Paquete | Usado en | Repositorio (OWNER/REPO) | Versión |
| --- | --- | --- | --- |
| `next` | web | vercel/next.js | caret |
| `next-intl` | web | amannn/next-intl | exacta |
| `react` y `react-dom` | web | facebook/react | caret |
| `@supabase/supabase-js` | web | supabase/supabase-js | caret, 7 días |
| `@supabase/ssr` | web | supabase/ssr | caret, 7 días |
| `zod` | web, shared | colinhacks/zod | caret |
| `tailwindcss` y `@tailwindcss/postcss` | web | tailwindlabs/tailwindcss | caret |
| `postcss` | web | postcss/postcss | caret |
| `@playwright/test` | web | microsoft/playwright | exacta |
| `jsdom` | web | jsdom/jsdom | exacta |
| `@types/node`, `@types/react` y `@types/react-dom` | web | DefinitelyTyped/DefinitelyTyped | caret |
| `vitest` | raíz, web, db | vitest-dev/vitest | caret |
| `drizzle-orm` | db | drizzle-team/drizzle-orm | caret, 7 días |
| `drizzle-kit` | db | drizzle-team/drizzle-orm | caret |
| `postgres` | db | porsager/postgres | caret, 7 días |
| `@electric-sql/pglite` | db | electric-sql/pglite | caret, menores y mayores a mano |
| `eslint` y `@eslint/js` | raíz | eslint/eslint | caret |
| `typescript-eslint` | raíz | typescript-eslint/typescript-eslint | caret |
| `typescript` | raíz | microsoft/TypeScript | caret |
| `turbo` | raíz | vercel/turborepo | caret |

* Herramientas fuera de npm que ejecutan código en nuestras máquinas o en el CI: Node.js (`nodejs/node`, avisos en nodejs.org), pnpm (`pnpm/pnpm`), gitleaks (`gitleaks/gitleaks`) y las cuatro acciones de la sección 2
* La revisión diaria es de solo lectura. El agente `.claude/agents/security-watch.md` (issue 68) prepara la entrada y el dueño o el coordinador la publica, ver [agents-and-review.es.md](agents-and-review.es.md)
* Un aviso que aplica se vuelve un issue con `type: security`, ver [vulnerability-triage.es.md](vulnerability-triage.es.md)

## 4. Primera entrada del boletín

Lista para pegar en la página de Notion "Boletin de ciberseguridad":

```
2026-12-26 Revisión de la cadena de suministro (issue 50)
* Revisado: scripts de instalación denegados (3 paquetes en la lista, todos en false), espera de 24 horas, versiones exactas, lockfile congelado en CI, auditoría semanal, Dependabot, CODEOWNERS, permisos de workflows, fijación por SHA, acciones permitidas
* Resultado: todos los controles se cumplen. pnpm audit en nivel alto: sin vulnerabilidades conocidas. 386 paquetes con firmas del registro verificadas. 420 paquetes bloqueados, todos del registro de npm por hash de integridad
* Corregido: la verificación de firmas del registro se añadió a la auditoría semanal, el checkout ya no guarda el token, el lockfile y los manifiestos tienen su propia línea en CODEOWNERS, pruebas guarda nuevas para cada control
* Acciones permitidas: el ajuste del repositorio coincide con las cuatro acciones en uso, el repositorio exige la fijación por SHA
* Revisión diaria: la tabla de dependencias directas con el repositorio a vigilar está en docs/supply-chain.md, sección 3
* Pendiente para el dueño: ver la lista en docs/supply-chain.md
```

## 5. Lista para el dueño

* Solo el dueño puede leer o cambiar esto. El repositorio no lo muestra
* [ ] Settings, Actions, General: confirmar que la lista permitida sigue igual a la sección 2 tras cualquier acción nueva
* [ ] Settings, Rules: el ruleset "Only the owner merges into main" solo restringe las actualizaciones. Decidir si se exige la revisión del code owner para `.github`, el lockfile y los manifiestos. Pide un segundo revisor, así que espera a un segundo mantenedor
* [ ] Autenticación de dos factores con llave de seguridad o app en la cuenta de GitHub, y en la de npm si algún día se crea
* [ ] Las alertas de Dependabot llegan por correo o notificaciones al dueño
* [ ] En cada máquina de trabajo: Node.js, pnpm, gitleaks, el cliente de PostgreSQL y gpg vienen de la fuente oficial, ver [supply-chain-and-installers.es.md](supply-chain-and-installers.es.md)
* [ ] Cada día: pegar en Notion la entrada del agente de vigilancia

## 6. Puntos abiertos

* La revisión diaria aún no tiene automatización propia. El agente del issue 68 prepara la entrada y una persona la publica
* `pnpm audit --audit-level high` oculta los avisos moderados y bajos. El agente de vigilancia lo dice en la entrada
* La regla de dos semanas de los docs de e2e se revisa a mano, pnpm solo exige las 24 horas
* La auditoría y la verificación de firmas necesitan red. Si el registro cae, el job del CI falla y se vuelve a correr
* Un paquete infectado puede pasar la espera de 24 horas. Las firmas prueban quién lo publicó, no que el código sea bueno. Denegar los scripts de instalación limita el daño, pero un paquete hostil que solo corre al importarse no lo frenan estos controles
