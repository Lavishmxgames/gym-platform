English: [breach-response.md](breach-response.md)

# Respuesta a una brecha

* Qué hacer cuando datos de salud o datos personales pudieron llegar a alguien que no debe tenerlos
* Alcance: el piloto (cinco personas cercanas), la app web, los proyectos de Supabase, los respaldos, el correo y las cuentas del dueño
* Relacionado: [security.es.md](security.es.md), [secrets-inventory.es.md](secrets-inventory.es.md), [backups.es.md](backups.es.md), [vulnerability-triage.es.md](vulnerability-triage.es.md), [account-export-erasure.es.md](account-export-erasure.es.md), [SECURITY.md](../SECURITY.md)
* Es un procedimiento técnico. No es asesoría legal. Cada punto marcado **LEGAL** necesita a la persona de revisión legal antes de abrir el piloto a gente fuera del círculo cercano (issues #70 y #21)

## Qué cuenta como brecha

* Datos de salud o un identificador de una persona vistos, copiados, cambiados o perdidos por alguien que no tiene derecho
* Ejemplos:
  * una persona usuaria lee filas de otra, o un coach lee datos sin consentimiento
  * se expone una contraseña de base de datos, una clave secreta o la frase de un respaldo
  * un archivo de respaldo se pierde, se copia a una carpeta compartida o se roba
  * aparecen datos en un registro, un correo, una página de error o una exportación que llegó a la persona equivocada
  * se toma una cuenta del dueño (GitHub, Vercel, Supabase, Brevo)
* Ante la duda, trátalo como brecha y empieza en el paso 1. Cerrarlo como falsa alarma cuesta poco

## Quién decide y quién avisa

| Rol | Quién | Hace |
| --- | --- | --- |
| Responsable del incidente y quien decide | El dueño | Declara el incidente, decide avisar, firma cada aviso |
| Contacto técnico | El dueño, con un agente de código solo para análisis | Contiene el problema, rota secretos, reúne hechos |
| Revisión legal | Una persona con formación legal, **sin nombrar todavía. LEGAL** | Dice si aplica la ley, qué plazo corre y a quién hay que avisar |
| Avisos a las personas | El dueño | Escribe y envía, en español claro y en inglés |
| Avisos a autoridades | El dueño, con la revisión legal | Presenta el aviso, si la revisión legal dice que es obligatorio |

* Un agente nunca decide avisar y nunca envía un aviso. Prepara hechos y borradores para el dueño
* Si el dueño no responde, los primeros pasos (contención) los puede hacer quien tenga acceso. Los avisos esperan al dueño

## Primeras horas: contener

1. Anota la hora en que lo supiste. Con ella empiezan todos los plazos de abajo
2. Detén la fuga:
   * secreto expuesto: rótalo con [secrets-inventory.es.md](secrets-inventory.es.md). Primero la contraseña de la base y las claves de Supabase
   * regla de acceso mal puesta: apaga la función (por ejemplo `NUTRITION_ENABLED=false` en Vercel) o revoca el permiso, y conserva la evidencia
   * cuenta tomada: cambia la contraseña, cierra todas las sesiones, activa el segundo factor
   * acceso de un coach involucrado: termina el vínculo del coach con esa persona y sus alcances. Los pasos aún no están documentados, así que defínelos durante el incidente y anótalos aquí después. Para datos del ciclo, el ADR 0037 prevé revocar los permisos del coach con la función `revoke_cycle_access`. Si un coach es otro responsable del tratamiento es una pregunta abierta para la revisión legal. **LEGAL**
   * registro de borrados filtrado (`erasures.log`, o la tabla `erasure_tombstones`): tiene ids opacos y fechas de cuentas borradas, sin correo, sin nombre y sin datos de salud. Solo dice poco. Junto a un respaldo señala a quién hay que volver a borrar. Trátalo como un respaldo: averigua qué copias estaban al alcance e informa a la revisión legal de que los ids son de personas que pidieron el borrado (ADR 0042)
   * respaldo filtrado: el archivo está cifrado, revisa que la frase nunca se guardó junto a él. Si se guardó, trata los datos como expuestos
3. No borres registros ni filas que muestren lo ocurrido. Copia primero los hechos
4. No pegues datos personales en issues, chat, Notion ni en un modelo. Usa solo ids opacos y conteos
5. Abre una nota privada fuera del repositorio con el registro de abajo

## Evaluar

* Qué datos: de salud (medidas corporales, nutrición, entrenamientos, chequeos, notas de dolor o lesión), de cuenta (correo, nombre) o solo técnicos
* A cuántas personas y a cuáles. En el piloto es una lista corta: nómbralas solo en la nota privada
* Cuánto tiempo estuvo abierto y si alguien accedió de verdad
* Si los datos estaban cifrados o ilegibles para quien los obtuvo (por ejemplo un respaldo cifrado sin la frase)
* Si la persona puede sufrir daño: discriminación, vergüenza, dinero, seguridad. Tratamos los datos de salud como de riesgo alto por defecto. Es nuestra interpretación de la guía del EDPB (Directrices 9/2022, párr. 59), por confirmar. **LEGAL**
* Dónde viven las personas. Eso decide qué ley aplica. **LEGAL**

## Plazos, según aplican

Solo está escrito como hecho lo que verificamos. Lo demás está marcado para la revisión legal. No te apoyes en esta tabla sin esa revisión.

| Norma | Qué dice | Estado |
| --- | --- | --- |
| RGPD art. 33 (UE y EEE) | El responsable avisa a la autoridad de control sin dilación indebida y, de ser posible, dentro de 72 horas desde que lo supo, salvo que sea improbable que haya riesgo para las personas. Un aviso tardío explica el motivo | Norma conocida. Que nos aplique depende de dónde viven las personas y de quién es el responsable. **LEGAL** |
| RGPD art. 34 | Avisar a las personas afectadas sin dilación indebida cuando la brecha probablemente entrañe un riesgo alto. Los datos de salud a menudo lo son | Norma conocida. **LEGAL** |
| RGPD art. 33(2) | El encargado (Supabase, Vercel, Brevo) avisa al responsable sin dilación indebida. Pide a cada proveedor su proceso de aviso | Norma conocida. Falta revisar los términos de cada proveedor, ver issue #70. **LEGAL** |
| México, LFPDPPP (ley de 2025), art. 19 | Avisar de inmediato a las personas titulares cuando una vulneración afecta de forma significativa sus derechos patrimoniales o morales. El texto no fija un número de horas y no encontramos en él la obligación de avisar a la autoridad | El Reglamento no está confirmado. No inventes un número. **LEGAL** |
| EE. UU., Health Breach Notification Rule de la FTC | Puede aplicar a apps de salud que no cubre HIPAA, con plazos propios | Aplica solo si hay personas en EE. UU. que usan la app. **LEGAL** |

* Avisa a las personas de inmediato. El aviso a la autoridad, si es obligatorio, corre como máximo 72 horas desde que lo supiste (RGPD art. 33), hasta que la revisión legal diga otra cosa
* Se puede avisar por fases cuando aún no se sabe todo (art. 33(4), de memoria, por confirmar)
* Si aplica el RGPD porque ofrecemos la app a personas en la UE (art. 3(2)), el art. 27 pide un representante en la UE y no hay ventanilla única: puede hacer falta avisar a cada autoridad del lugar donde viven las personas afectadas (Directrices 9/2022 del EDPB, párr. 72 y 73). De memoria, por confirmar. **LEGAL**
* El art. 34(3) lista excepciones a avisar a las personas, por ejemplo cuando los datos estaban cifrados e ilegibles, como en el caso del respaldo filtrado. La revisión legal decide si aplica. No nos apoyamos en ella
* Menores: si una persona afectada es menor de edad, pregunta a la revisión legal a quién se avisa. **LEGAL**
* El piloto son cinco personas cercanas que conocen al dueño. Avisarles directo y rápido es el primer deber, diga lo que diga la ley
* Qué autoridad y qué formulario: **LEGAL**. No se presenta nada hasta que el dueño y la revisión legal estén de acuerdo

## Avisar

Personas afectadas:

* Envía en cuanto los hechos estén claros, no esperes un cuadro perfecto. Primero en español, luego en inglés
* Di: qué pasó, qué datos, cuándo, qué hicimos, qué pueden hacer, cómo contactar al dueño
* No culpes, no minimices, no prometas lo que no podemos comprobar
* Canal: mensaje directo del dueño o correo. Nunca pongas los datos en el aviso
* Si los datos filtrados eran de salud, ofrece borrar la cuenta o exportar sus datos (ver [account-export-erasure.es.md](account-export-erasure.es.md))

Autoridades y proveedores:

* Autoridad: solo cuando la revisión legal diga que es obligatorio. Lo presenta el dueño
* Proveedores: avisa a Supabase, Vercel o Brevo por su contacto de seguridad si la causa está de su lado, y pide sus registros
* Investigadores que lo reportaron: responde con la plantilla de [vulnerability-triage.es.md](vulnerability-triage.es.md)

## Registrar, sin datos personales

* Registra cada incidente, también las falsas alarmas y las brechas que no se notifican (RGPD art. 33(5), de memoria, por confirmar)
* Retención de la nota privada: la fija la revisión legal. Solo el dueño y la revisión legal pueden abrirla

Guarda este registro fuera del repositorio. En Notion escribe solo las líneas seguras.

* Id y nombre corto del incidente
* Fecha y hora de: inicio (si se sabe), conocimiento, contención, avisos enviados
* Tipo de datos, solo categorías (por ejemplo "peso y notas de chequeo")
* Número de personas afectadas. Nunca nombres, correos ni valores de salud
* Ids opacos de usuario, solo en la nota privada, nunca en el repositorio, un issue ni Notion
* Causa y arreglo en una o dos líneas
* Quién decidió qué, y cuándo
* A quién se avisó, qué día y por qué canal
* Acciones abiertas, cada una como issue con `type: security`
* Una lección para [security.es.md](security.es.md) o las notas de amenazas

## Plantillas de contacto

Llena los corchetes. Que sea corto. Revísalo con el dueño antes de enviar. Nunca agregues los datos.

* Las plantillas son solo ejemplos, la revisión legal aprueba la redacción final. **LEGAL**
* Una autoridad de la UE querrá su propio idioma, no solo español o inglés

### A las personas afectadas

```
ES
Hola [nombre]. Te escribo porque el [fecha] detectamos un problema de seguridad en la app: [qué pasó, en una frase].
* Qué datos pudieron verse: [categorías, por ejemplo peso y notas de chequeo]
* Qué hicimos: [medida, por ejemplo cambiamos las claves y cerramos el acceso]
* Qué puedes hacer: [por ejemplo cambiar tu contraseña, exportar o borrar tu cuenta]
* Qué podría pasar por esto: [consecuencias probables]
* Punto de contacto: [nombre, correo o teléfono] para dudas
Lamento lo ocurrido y te cuento cualquier novedad.

EN
Hi [name]. I am writing because on [date] we found a security problem in the app: [what happened, in one sentence].
* What data could have been seen: [categories, for example weight and check in notes]
* What we did: [action, for example we changed the keys and closed the access]
* What you can do: [for example change your password, export or delete your account]
* What could happen because of this: [likely consequences]
* Contact point: [name, email or phone] for questions
I am sorry about this and I will tell you any news.
```

### A la autoridad de control (solo si la revisión legal lo indica)

```
ES
* Responsable y contacto: [dueño, correo]
* Naturaleza de la brecha y categorías de datos y de personas, con cifras aproximadas: [texto]
* Consecuencias probables: [texto]
* Punto de contacto: [nombre, correo, teléfono]
* Si es un primer aviso al que seguirán más (aviso por fases): [texto]
* Medidas tomadas o propuestas: [texto]
* Fecha y hora en que se supo y de este aviso: [texto]
* Motivo del retraso, si pasaron más de 72 horas: [texto]
```

El formulario y el idioma dependen de la autoridad. **LEGAL**

### A un proveedor

```
EN
We think an incident may involve your service in project [id or name]. Time window: [from, to]. Please confirm if you saw anything unusual, share the relevant logs, and tell us your breach process and contact. Do not send personal data by email.
```

## Lista para el simulacro

Hazlo una vez antes de abrir el piloto a más gente y luego cada 6 meses. Usa solo gym-QAE y datos falsos.

* [ ] Elige un escenario, por ejemplo "un archivo de respaldo se copió a una carpeta compartida" o "la contraseña de la base QAE apareció en un registro"
* [ ] El dueño declara el incidente y anota la hora en que lo supo
* [ ] Contener: rota el secreto de [secrets-inventory.es.md](secrets-inventory.es.md) en gym-QAE y comprueba que la app sigue funcionando
* [ ] Llena el registro de arriba con datos falsos, en una nota privada
* [ ] Redacta el aviso a las personas con la plantilla y léelo en voz alta: ¿lo entiende alguien que no es técnico?
* [ ] Encuentra el contacto de seguridad de Supabase, Vercel y Brevo y anota dónde está
* [ ] Mide el tiempo desde que se supo hasta un borrador de aviso. La meta es menos de 24 horas, para que sobre margen dentro de 72
* [ ] Pide a la revisión legal que confirme cada fila **LEGAL** y anota aquí la respuesta
* [ ] Abre un issue por cada hueco y anota el simulacro en el boletín de Notion

## Respaldos: lista de prueba de restauración

Los scripts y sus pruebas existen. La prueba real de restauración necesita el `DATABASE_URL` de gym-QAE, que solo tiene el dueño. **Pendiente para el dueño.** No pongas la URL en el repositorio.

* [ ] `cd packages/db`, luego `pnpm db:backup:qae` y escribe una frase de 12 caracteres o más
* [ ] `pnpm db:backup:verify -- "$HOME/Backups/gym/gym-qae-<fecha>.dump.gpg"` muestra las tablas de `public`
* [ ] `pnpm db:restore:check -- "$HOME/Backups/gym/gym-qae-<fecha>.dump.gpg" --compare` termina con `restore: OK` (necesita Linux, `gpg` y las herramientas de servidor de PostgreSQL 17)
* [ ] Restaura en un proyecto de Supabase vacío con los pasos de [backups.es.md](backups.es.md), entra con una cuenta de prueba y comprueba que una persona no lee los datos de otra
* [ ] Comprueba que la carpeta de respaldos está fuera del repositorio y de una carpeta sincronizada, y que solo el dueño la abre
* [ ] Comprueba que la frase no está guardada junto al archivo
* [ ] Haz lo mismo con gym-dev antes de que crezca el piloto, con el dueño en la terminal
* [ ] Anota la fecha y el sha256 en el registro de Notion. Nunca la frase

Ya verificado en el repositorio, leyendo los scripts y con pruebas (`packages/db/src/backup-posture.test.ts`):

* Cifrado simétrico AES256 con gpg, el volcado pasa por una tubería y no se escribe ningún archivo legible
* La frase llega por la entrada estándar, la contraseña de la base por el entorno de un solo proceso hijo
* El script rechaza una carpeta dentro de un repositorio, y la carpeta y el archivo quedan solo para el dueño en sistemas POSIX
* La salida imprime solo el nombre del archivo, el tamaño y el sha256

## Pendiente para la revisión legal

* Quién es el responsable y qué ley aplica a cada persona del piloto (issue #70, issue #21)
* La autoridad mexicana (Secretaría Anticorrupción y Buen Gobierno, que sustituyó las referencias al INAI) y si hay que avisarle
* El Reglamento de la LFPDPPP y cualquier plazo que contenga
* Los puntos del RGPD escritos de memoria en este documento: art. 3(2), 27, 33(4), 33(5), 34(3) y los párrafos del EDPB
* La retención del registro del incidente y quién puede abrirlo
* A quién se avisa cuando una persona afectada es menor de edad
* Si un coach es otro responsable del tratamiento (ADR 0037)
* Si aplican el RGPD o la regla de la FTC, y desde cuántas personas
* Si el aviso de privacidad debe nombrar el procedimiento de brechas. Hoy el aviso no tiene ninguna línea sobre brechas. Si conviene agregarla es una pregunta para el abogado. No cambies el aviso antes de la revisión
* Los respaldos que sobreviven al borrado de una cuenta, y qué significa eso tras una brecha
* El registro de borrados (ADR 0042): si un id conservado cuenta como dato personal en una brecha, y si hay que avisar a esas personas
* Los términos de brecha de Supabase, Vercel y Brevo, y la región de Brevo (issue #70)
* La redacción de las plantillas de arriba
