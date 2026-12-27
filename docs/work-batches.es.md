English: [work-batches.md](work-batches.md)

# Trabajo por tandas

* Terminamos los issues por tandas y no todos a la vez
* La pertenencia a una tanda vive en el label `tanda: NOMBRE` de cada issue, así una sola consulta la lista: `gh issue list --label "tanda: piloto-seguro"`
* El calendario y los motivos viven en la página de la bitácora del proyecto en Notion, no aquí

## Las tandas

* `tanda: piloto-seguro`: quedar listos para invitar a las cinco personas del piloto. Respaldos, CAPTCHA, solo por invitación, cerrar el registro abierto, el bucle del consentimiento
* `tanda: dependencias`: subidas de dependencias con fecha y limpiezas pequeñas que los agentes pueden terminar solos, como los documentos
* `tanda: nutricion`: encender nutrición para el piloto. Necesita una persona revisora de salud y la aprobación del diseño por la persona dueña
* `tanda: entrenamiento`: cerrar lo que queda de entrenamiento
* `tanda: seguridad-datos`: seguridad de los datos. Seguridad a nivel de fila, fugas, buckets públicos, inyección SQL y puertas traseras
* `tanda: seguridad-sesion`: seguridad de las sesiones. Cookies, secuestro de sesión, contraseñas fuertes, acceso de administración, suplantación, phishing y bots
* `tanda: seguridad-infra`: seguridad de claves, cadena de suministro, transporte, DDoS, ransomware, días cero, ataques al backend e inyección de prompts
* `tanda: agentes`: definiciones de los agentes, reglas compartidas y el proceso del proyecto
* `tanda: ciclo`: seguimiento opcional del ciclo menstrual, apagado tras `CYCLE_ENABLED`. Necesita una persona revisora de salud y una legal antes de abrirse
* `tanda: evidencia`: datos abiertos y evidencia sobre entrenamiento y nutrición. La evidencia es referencia y no da recomendaciones personales
* `tanda: backlog`: ideas y diseños que esperan aprobación. Nada de aquí empieza sin ella
* La tanda manda sobre la prioridad: un issue con `priority: high` en `tanda: backlog` espera su aprobación, diga lo que diga su prioridad

## Orden y criterios de salida

| Orden | Tanda | Criterios de salida |
|---|---|---|
| 1 | `tanda: piloto-seguro` | Se puede invitar a las cinco personas del piloto: CAPTCHA y solo por invitación activos, correos de recuperación de vida corta y el aviso de privacidad indica los respaldos y la región de los datos |
| 1 | `tanda: seguridad-datos` | La seguridad a nivel de fila está auditada y probada para cada tabla y rol, y las fugas, los buckets y la inyección SQL están revisados y documentados |
| 2 | `tanda: seguridad-sesion` | Cookies, sesiones, contraseñas, acceso de administración, suplantación, phishing y bots están revisados y documentados |
| 2 | `tanda: seguridad-infra` | Claves, cadena de suministro, transporte, inundación de tráfico, respaldos contra ransomware y el proceso de triaje están revisados y documentados |
| 3 | `tanda: agentes` | Primero las reglas compartidas, luego el agente de QA, los huecos de los otros agentes y el agente de avisos diarios |
| 3 | `tanda: nutricion` | Se pasa la puerta del piloto de nutrición con una persona revisora de salud y la aprobación del diseño por la persona dueña |
| Sin fijar | `tanda: ciclo` | Se pasa la puerta del piloto con una persona revisora de salud y una legal antes de activar `CYCLE_ENABLED` |
| Sin fijar | `tanda: evidencia` | Están decididas las fuentes y licencias, escritos los paquetes de evidencia y revisados por una persona profesional de la salud |
| Semanal | `tanda: dependencias` | Los pull requests de Dependabot se atienden en un solo espacio, el martes |
| Al final | `tanda: entrenamiento` | Se cierra lo que queda de entrenamiento |
| Al final | `tanda: backlog` | Empieza solo con la aprobación de la persona dueña |

* El orden es una propuesta de la persona dueña y puede cambiar. Decisión: [ADR 0038](adr/0038-phases-batches-and-lanes.md)
* Una tanda de seguridad no espera la aprobación como `tanda: backlog`. Sigue las reglas de la sección de seguridad de abajo

## Carriles

* Persona dueña: una tarea a la vez, de los issues con `status: needs owner`
* Agentes: los issues sin `status: needs owner`, con los límites de la sección de trabajo en curso
* Computadoras: cada issue y pull request que toma una computadora lleva `pc1` o `pc2`, así se ve qué computadora trabaja en qué. Las dos usan la misma cuenta de GitHub, así que el estado vive en los labels, la persona asignada y el hito, y no en la memoria de una sesión

## Trabajo en curso

* Agentes: como máximo 3 issues en curso, y como máximo 2 pull requests esperando al revisor a la vez
* Persona dueña: una tarea a la vez, tomada de los issues con `status: needs owner`
* Una tanda se cierra antes de que sus criterios de salida se mezclen con los de la siguiente. El espacio de dependencias corre por fecha y es la excepción
* El carril de agentes es lo que los agentes pueden hacer solos hoy: un issue está en el carril solo cuando no tiene `status: needs owner`

## Definición de listo

* Un issue está listo solo cuando todo esto es cierto:
  * tiene los labels `type:`, `area:`, `phase:` y `priority:`, y un hito
  * tiene criterios de aceptación, con una prueba para el comportamiento nuevo
  * su bloqueo está en una línea: ninguno, credenciales de la persona dueña, aprobación de diseño, persona revisora de salud o legal, o espera a un issue o a una fecha
  * su tamaño es S (menos de medio día, un pull request), M (uno a dos días) o L. Un issue L se divide antes de estar listo
  * un issue de diseño enlaza el lienzo aprobado antes de cualquier código
* Agrega `risk: health data` solo según las reglas de [CONTRIBUTING.es.md](../CONTRIBUTING.es.md)

## Issues nuevos

* Un issue nuevo se etiqueta en un día hábil y se coloca en una tanda
* Entra a la tanda actual solo cuando el límite de trabajo en curso lo permite. Si no, espera al inicio de la siguiente tanda
* Sin la línea de bloqueo no está listo, y se queda en `tanda: backlog`
* `status: needs owner` marca lo que espera a la persona dueña: credenciales, el panel de Supabase, una decisión o una aprobación de diseño
* `status: needs owner` es para una acción de la persona dueña, y `status: blocked` es para cualquier otra dependencia. Un issue puede llevar los dos

## Seguridad y dependencias

* Un issue con `type: security` y `priority: high` pasa delante de todo y puede superar el límite de 3
* Aplica solo a un issue de seguridad que los agentes pueden hacer solos. Uno con `status: needs owner` va al inicio de la cola de la persona dueña
* Es pequeño por regla, y se vuelve el único elemento del carril de agentes cuando toca datos del piloto, un secreto vigente o un aviso explotado
* La revisión diaria de seguridad crea su issue el mismo día. Una severidad menor no cambia el orden de las tandas
* Los pull requests de dependencias se atienden en un espacio semanal, los martes
* Se fusionan los que ya cumplieron su espera y se revisan los que tienen fecha, ver el [ADR 0033](adr/0033-dependency-policy.es.md)
* Un aviso sobre una dependencia es un asunto de seguridad y no espera al espacio semanal
* Las subidas mayores y las de motores, como PGlite, no se fusionan por defecto. Reciben un issue con una nota

## Fusionar con el CI bloqueado

* La persona dueña decide cuándo se fusiona un pull request. Puede delegarlo por un tiempo en el tech lead y en los agentes revisores, y la delegación se escribe en el registro de Notion
* Mientras GitHub Actions no tenga minutos, cada fusión sigue todas las condiciones de la sección de facturación de [CONTRIBUTING.es.md](../CONTRIBUTING.es.md)
* Las principales: `scripts/check-local.sh` en verde sobre el commit exacto y la aprobación de la persona revisora independiente
* También un escaneo de las líneas agregadas y una entrada en el registro de Notion
* Eso pesa más por cada fusión, y es una razón más para mantener el trabajo en curso en 3
