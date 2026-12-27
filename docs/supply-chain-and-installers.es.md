English: [supply-chain-and-installers.md](supply-chain-and-installers.md)

# Archivos e instaladores

* Revisión del riesgo de un archivo o programa que parece legítimo pero ejecuta código dañino. Issue 34, punto 3 de la lista de amenazas
* Cubre los archivos que recibe la app, y lo que se instala en las máquinas de trabajo y de dónde viene
* Lista controles. No afirma nada sobre el estado real de ninguna máquina ni de ningún panel
* Relacionado: [security.es.md](security.es.md), [secrets-inventory.es.md](secrets-inventory.es.md), [backups.es.md](backups.es.md), [setup.es.md](setup.es.md)

## 1. Archivos que recibe la app

* La app no tiene subida a almacenamiento. Las migraciones no crean ningún bucket, véase `packages/db/src/storage-buckets.test.ts`
* Ninguna ruta recibe un archivo. La única ruta de API que acepta un cuerpo del público es el endpoint de reportes CSP
* La exportación de la cuenta recibe un POST de un formulario sin archivo. El callback de autenticación y la ruta del manifiesto son GET y no reciben archivos
* Cada archivo se lee en el navegador como texto y se envía a una server action como cadena. El servidor lo lee de nuevo y nunca guarda el archivo en sí

| Entrada | Dónde | Tipo | Tamaño | Contenido |
| --- | --- | --- | --- | --- |
| Importación de rutina | `components/program-import.tsx`, `actions/program-import.ts`, `program-import-parse.ts` | El selector acepta `.json`, `.md`, `.markdown` y texto plano. Es solo una pista, el servidor juzga el texto | 200.000 bytes, comprobado antes de leer en el navegador y otra vez en el servidor. Máximo 3.000 líneas | Se cuenta la profundidad antes de analizar. Se rechaza `__proto__`. Esquema zod estricto con topes. Se rechazan los caracteres inseguros. Nada se evalúa ni se descarga. La función de la base de datos revisa de nuevo el plan guardado |
| Importación de nutrición | `components/nutrition/import-form.tsx`, `actions/nutrition-import.ts`, `nutrition-import-parse.ts` | Mismo selector y misma regla | 100.000 bytes, máximo 10.000 líneas, 4.000 caracteres por línea, comprobado en el navegador y en el servidor | Profundidad máxima 8. Se rechazan claves reservadas y duplicadas. Un solo esquema zod para JSON y markdown. Los errores son códigos y líneas, nunca texto del archivo. El archivo no se guarda ni se registra |
| Decisiones de la importación | `actions/program-import.ts` | Una cadena JSON en un campo oculto | 100.000 caracteres, máximo 400 entradas | Se analiza dentro de zod, y cada entrada es un uuid o una acción fija |
| Reporte CSP | `app/api/csp-report/route.ts` | JSON público | 8 KiB, se lee como flujo y se corta | Solo se guardan campos conocidos, se quitan las query strings, se enmascaran los ids y se limitan las líneas de log por minuto |
| Restauración de copia cifrada | `packages/db/scripts/verify.mjs`, `restore-check.mjs` | Un archivo local, solo de la persona dueña, no accesible desde la web. El nombre debe cumplir `gym-dev-<fecha>.dump.gpg` o `gym-qae-<fecha>.dump.gpg` | Sin límite, es el archivo propio de la persona dueña | gpg debe terminar con código 0, lo que prueba que el archivo está íntegro. Los datos descifrados van a una tubería, nunca a un archivo |

### Refuerzos planificados, neutrales

* Fijar `serverActions.bodySizeLimit` de forma explícita en `apps/web/next.config` con un valor acorde a la importación más grande. Hoy se aplica el valor por defecto del framework y los límites de zod ya acotan cada campo
* Añadir una prueba que exija un tope de tamaño en el esquema de toda server action que lea un campo `file`
* Ambos puntos se siguen en el [issue 227](https://github.com/Lavishmxgames/gym-platform/issues/227). No se encontró ninguna brecha que pidiera una corrección urgente

## 2. Scripts que descargan o ejecutan código

* Ningún script, hook, workflow ni documento de configuración descarga y ejecuta código en un solo paso
* `packages/db/src/supply-chain.test.ts` revisa los scripts de la raíz y de los paquetes, `.githooks`, los workflows, los documentos y cada `package.json`
* Falla ante una descarga enviada a un intérprete o shell, ante `npx`, `pnpm dlx` o `npm exec` de un paquete sin versión exacta, y ante una GitHub Action sin fijar a un SHA de commit completo
* Solo lee texto. Un comando escrito a mano en una máquina queda fuera de su alcance
* También revisa documentos y comentarios, así que un documento no puede mostrar un mal ejemplo, ni siquiera dentro de un bloque de código

## 3. Qué se instala en las máquinas de trabajo

| Herramienta | De dónde viene | Cómo se fija |
| --- | --- | --- |
| Node.js 24 | El canal oficial de versiones que elija cada persona. El repositorio no lo instala | `engines` en `package.json` y el mínimo `MIN_NODE` en `scripts/check-node-version.mjs`. CI falla por debajo del mínimo. No hay `.nvmrc` |
| pnpm | `pnpm/action-setup` en CI. En una máquina lo instala la persona dueña | `packageManager` en `package.json` es `pnpm@11.29.0` |
| Dependencias | El registro de npm, con `pnpm install` | `pnpm-lock.yaml`, `pnpm install --frozen-lockfile` en CI, `minimumReleaseAge` de 24 horas, scripts de instalación denegados por defecto con `allowBuilds` |
| Chromium para las pruebas de extremo a extremo | `pnpm --filter @gym/web e2e:browsers`, que ejecuta `playwright install chromium` | La versión de Playwright es una versión exacta, `@playwright/test` 1.65.1 |
| gitleaks | CI usa `gitleaks/gitleaks-action` fijada a un SHA. En una máquina, la página oficial de releases, véase [setup.es.md](setup.es.md) | `scripts/check-local.sh` falla si falta, salvo que se defina `ALLOW_SKIP_GITLEAKS=1` |
| Herramientas cliente de PostgreSQL 17 o superior | Los paquetes de PostgreSQL del sistema o el instalador oficial | Los scripts de `packages/db/scripts` buscan `pg_dump` y `pg_restore` en carpetas fijas si no están en el PATH. Véase [backups.es.md](backups.es.md) |
| gpg | El sistema operativo, o Git para Windows | Se llama con opciones fijas y la contraseña va solo por la entrada estándar, véase [backups.es.md](backups.es.md) |
| Hooks de Git | La carpeta `.githooks`, activada con `git config core.hooksPath .githooks` | Se revisa como código. El hook no usa la red |

## 4. Medidas de integridad que existen

* Lockfile en el repositorio, instalado con `--frozen-lockfile` en CI
* El certificado raíz de Supabase en `packages/db/certs` se descargó de la dirección que publica Supabase y se comparó con la cadena que sirve su pooler. `packages/db/src/tls.test.ts` fija su huella, ver el [ADR 0049](adr/0049-verified-tls-for-every-connection.md)
* `minimumReleaseAge` de 1.440 minutos en `pnpm-workspace.yaml`, y un `cooldown` de 1 día en Dependabot
* Scripts de instalación denegados por defecto, cada excepción tiene un motivo escrito
* Overrides para avisos conocidos, con el motivo en comentarios
* Cada GitHub Action fijada a un SHA de commit completo con la versión en un comentario, actualizada por Dependabot con espera
* Workflows con tokens de mínimo privilegio, véase [security.es.md](security.es.md)
* `pnpm audit --audit-level high` y gitleaks en pull requests, pushes a main y cada semana
* CODEOWNERS cubre los workflows y los archivos de configuración de herramientas

## 5. Comprobaciones de la persona dueña

* El repositorio no puede mostrar esto. Solo la persona dueña puede leerlo
* Qué versiones de Node.js, pnpm, gitleaks, cliente de PostgreSQL y gpg hay instaladas en cada máquina de trabajo, y que vienen de la fuente oficial
* Que el binario de gitleaks se comprobó con las sumas de verificación de su página de release al descargarlo
* El ajuste del repositorio en Settings, Actions, General, que limita qué acciones pueden ejecutarse, y el permiso por defecto del token del workflow
* Que las alertas de Dependabot y las actualizaciones de seguridad están activas
* Ejecutar de vez en cuando `node scripts/check-node-version.mjs` y `gitleaks version` en cada máquina
