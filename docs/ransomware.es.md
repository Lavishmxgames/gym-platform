English: [ransomware.md](ransomware.md)

# Preparación ante ransomware

* Issue 46, punto 15 de la lista de amenazas. Software que cifra los datos y pide un rescate
* Lo que protege: copias sanas y separadas, cuentas con pocos permisos y un plan escrito
* Relacionado: [backups.es.md](backups.es.md), [breach-response.es.md](breach-response.es.md), [security.es.md](security.es.md), [secrets-inventory.es.md](secrets-inventory.es.md), [runbooks.es.md](runbooks.es.md), [environments.es.md](environments.es.md), [supply-chain.es.md](supply-chain.es.md)
* Nada de esto se verificó en un panel. Cada valor de cuentas está marcado **sin verificar**, porque ningún agente puede verlo. La persona dueña revisa y anota la fecha

## Resultado de la revisión

| Área | Hoy | Hueco | Acción |
| --- | --- | --- | --- |
| Cifrado | `gpg` AES256, ningún archivo legible en disco, archivos solo del dueño, con pruebas que lo vigilan | Ninguno | Ninguna |
| Lugar | `%USERPROFILE%/Backups/gym` en la máquina de trabajo. Se aconseja un segundo dispositivo, no se exige | Un ransomware en la máquina puede cifrar o borrar todas las copias | Guardar una copia sin conexión, ver "3 2 1" abajo. Dueño |
| Versiones | Los archivos nunca se sobrescriben (el nombre lleva fecha y hora) | Quien controle la máquina aún puede borrarlos | Una copia sin conexión y desconectada, ver abajo. Dueño |
| Frecuencia | Antes de cada migración y al menos cada semana | El ritmo semanal es manual | El dueño lo mantiene. Se aconseja un recordatorio. Dueño |
| Retención | Se borra a mano, se guardan al menos tres | Es fácil borrar la equivocada | Script `db:backup:prune`, simulacro por defecto, guarda las 3 o más más nuevas por destino |
| Frase de paso | Gestor de contraseñas o papel, nunca junto al archivo | La cuenta del gestor también es un objetivo | Una copia en papel en un lugar distinto al del disco de copias. Dueño |
| Prueba de restauración | Existen scripts y pruebas de guarda. Ensayo local hecho, ver "Estado de los ensayos" en [backups.es.md](backups.es.md) | La prueba real en gym-QAE necesita el `DATABASE_URL` del dueño. No hay resultado fechado | Pendiente para el dueño, tabla abajo |
| Copias propias de Supabase | Plan Free, ninguna, ver ADR 0031 | Sin verificar contra los precios y la documentación actuales de Supabase | El dueño revisa, ver abajo |
| Máquina de trabajo | Guarda `packages/db/.env.dev.local` con el `DATABASE_URL` real y herramientas con sesión abierta | Una infección llega a la base de producción | Ver "Qué alcanza la máquina" |

## Dónde viven las copias: 3 2 1 para cinco personas

* 3 copias: la de la máquina de trabajo, una en un disco externo y otra en un lugar distinto
* 2 tipos de medio: el disco de la máquina y un disco externo o un segundo dispositivo
* 1 fuera de casa o del lugar de la máquina: un segundo disco externo en un lugar de confianza, o un segundo equipo en otro sitio
* No añadimos un servicio nuevo para esto. Si la persona dueña ya usa un almacenamiento con historial de versiones y segundo factor, una copia del archivo cifrado puede ir ahí. Es decisión del dueño. Se anota en el ADR 0031 si se elige
* Los archivos están cifrados, así que perder un disco no es una fuga de datos. Aun así son datos de salud, trata cada disco como sensible
* Quien controle la máquina no debe poder sobrescribir ni borrar la copia segura. Por eso el disco externo queda desconectado salvo mientras se copia. Un disco siempre conectado está tan expuesto como la máquina
* Copia con la fecha en el nombre. Nunca copies encima de un archivo antiguo. Compara el sha256 que imprime la copia, ver [backups.es.md](backups.es.md)
* Una copia separada es la regla de solo añadir que podemos cumplir hoy. No se usa almacenamiento de escritura única real

Frecuencia, retención y punto de recuperación:

* Copia antes de cada migración a gym-dev y al menos una vez por semana
* Objetivo de punto de recuperación, RPO: 7 días con la máquina intacta, hasta unos 30 días si se pierde la máquina (queda la copia sin conexión). Lo registrado después de la última copia se pierde y las personas lo vuelven a anotar
* La copia sin conexión se renueva cada vez que se conecta el disco, al menos una vez al mes. Su edad máxima es de unos 30 días. Una copia más nueva en la máquina no cuenta si el problema es la máquina
* Guarda las 3 más nuevas de cada destino en la máquina, y la última copia de cada mes en el disco sin conexión durante 3 meses
* Corre el script de limpieza solo en la carpeta de la máquina. En el disco sin conexión borra a mano: la regla de las 3 más nuevas quitaría las copias mensuales
* Listar y limpiar: `pnpm db:backup:prune -- <carpeta>` muestra lo que borraría y no borra nada. Con `--apply` borra. Guarda las 3 o más más nuevas por destino, toca solo archivos con nombre de copia, ignora nombres con fecha futura y nunca un archivo `.partial`. Cuenta nombres, no validez: corre `db:backup:verify` sobre la más nueva antes de `--apply`
* Tras una restauración, conserva el registro de cuentas borradas mientras exista la copia más antigua, ver [backups.es.md](backups.es.md). El límite de edad de los archivos de respaldo es de 150 días, ver la regla de retención en [backups.es.md](backups.es.md): la regla de conservar los 3 más nuevos no la reemplaza. Ejecuta `pnpm db:erasures:export:dev` después de cada respaldo para que el registro `erasures.log` viaje con las copias, y cópialo al disco sin conexión cifrado con gpg

Frase de paso:

* Guardada aparte de la copia: en el gestor de contraseñas y en papel, en un lugar distinto al del disco
* Nunca en el repositorio, un chat, un correo ni la misma carpeta que el archivo. Los scripts la toman solo de la terminal
* Si se pierde, la copia no se puede abrir. Prueba la copia en papel una vez al año abriendo una copia con `db:backup:verify`
* La cuenta del gestor de contraseñas tiene segundo factor y códigos de recuperación sin conexión, ver la lista abajo

Lo que da Supabase, **sin verificar**:

* Nuestros registros dicen que el plan Free no tiene copias descargables ni recuperación a un punto en el tiempo. No revisamos la página de precios actual de Supabase en este PR
* Por conocimiento general, los planes de pago ofrecen copias diarias con retención corta y recuperación a un punto en el tiempo como complemento. Revisa los términos actuales antes de confiar en ellos
* Aun así, una copia de pago vive en la misma cuenta. Si alguien controla la cuenta de Supabase, nuestra copia sin conexión es la que sobrevive

## Qué alcanza la máquina

Piensa en una infección en la máquina de trabajo del dueño. Corre como el dueño y puede leer lo que él lee.

| Elemento | Riesgo | Reducir |
| --- | --- | --- |
| `packages/db/.env.dev.local` | Contraseña real de la base de gym-dev, nivel administrador | Tenerlo solo mientras corre una migración o copia. O leerlo del gestor de contraseñas a la terminal para un comando. Rotar cada 6 meses, ver [secrets-inventory.es.md](secrets-inventory.es.md) |
| `packages/db/.env.qae.local`, `apps/web/.env.e2e.local` | Solo datos de prueba | Riesgo bajo. Mantén separados los archivos de QAE y dev |
| Token de `gh auth` | Lo guarda la CLI de GitHub. Puede subir código, leer código privado y cambiar ajustes según sus permisos. **Sin verificar**: revisa con `gh auth status` | `gh auth logout` tras usarlo, o un token de grano fino con caducidad corta y solo este repositorio |
| CLI de Vercel y de Supabase | Un token de sesión en la carpeta del usuario. **Sin verificar** si están instaladas o con sesión | No inicies sesión. Usa los paneles. Si hay sesión, ciérrala |
| Token de npm | Un token en `.npmrc` permitiría publicar. Solo instalamos | No crees uno. Revisa que `~/.npmrc` no tenga tokens |
| Claves SSH | Una clave sin frase sirve a quien la copie | Una frase de paso y un agente con tiempo límite, o HTTPS con el gestor de credenciales. Una clave solo para este repositorio, como clave de despliegue si se puede |
| Sesiones del navegador | Una sesión abierta de GitHub, Supabase, Vercel o correo equivale a una contraseña | Un perfil de navegador aparte para paneles de administración, sin contraseñas guardadas, cerrar sesión al terminar, llave de hardware o passkey como segundo factor |
| Copia local de las copias de seguridad | Cifrada, pero un ransomware puede borrarla o bloquearla | La copia sin conexión |

* Sin credenciales de producción en la máquina de trabajo cuando se pueda evitar. La app no necesita ninguna: Vercel guarda los valores públicos y Supabase sus propios secretos, ver [secrets-inventory.es.md](secrets-inventory.es.md)
* Los secretos viven en los paneles de los proveedores y en el gestor de contraseñas, no en archivos
* Vale la pena probar un usuario del sistema operativo aparte con pocos permisos: un usuario para desarrollar y otro dueño de la carpeta de copias y de las credenciales. Un malware que corre en el usuario de desarrollo no puede leer el otro. Una cuenta diaria sin permisos de administrador también limita instalaciones. Es un cambio mayor, por eso es una sugerencia y no una regla
* Solo acceso de vida corta. Un token olvidado caduca solo

## Lista de cuentas para el dueño

Cada fila está **sin verificar**. Anota la fecha y quién revisó.

| Cuenta | Segundo factor | Códigos de recuperación sin conexión | Tokens | Revisado |
| --- | --- | --- | --- | --- |
| GitHub | [ ] app autenticadora o llave de hardware, no solo SMS | [ ] impresos o en un disco sin conexión | [ ] sin tokens personales clásicos. Solo de grano fino, caducidad corta, un repositorio | |
| Supabase | [ ] activo | [ ] guardados | [ ] sin token personal sobrante, sin clave service role, ver [secrets-inventory.es.md](secrets-inventory.es.md) | |
| Vercel | [ ] activo | [ ] guardados | [ ] sin token de acceso de larga vida. Protección de Preview activa | |
| Correo de esas cuentas (y Brevo) | [ ] activo | [ ] guardados | No aplica | |
| Gestor de contraseñas | [ ] activo | [ ] guardados | No aplica | |

Ajustes del repositorio y de los proveedores por confirmar:

* [ ] El ruleset de `main` exige PR, no permite force push y solo el dueño fusiona (dicho en [CONTRIBUTING.es.md](../CONTRIBUTING.es.md), confírmalo)
* [ ] GitHub: revisa las apps OAuth autorizadas y las claves SSH, quita las que no uses. Revisa los tokens de grano fino y su caducidad
* [ ] Vercel: revisa tokens y miembros del equipo, quita los que no uses
* [ ] Supabase: revisa miembros y tokens de acceso, quita los que no uses
* [ ] Las passkeys o llaves de hardware, si se usan, están registradas en dos dispositivos

## Plan de recuperación

Quién decide:

* El dueño decide todo. Declara el incidente, elige el orden y decide qué decir a las personas
* Una delegación solo vale si el dueño la escribió en el registro de Notion, con fecha y alcance, como en [work-batches.es.md](work-batches.es.md). Sin ella, nadie más restaura, paga, borra ni avisa
* Un agente prepara hechos y borradores. Nunca paga, nunca habla con el atacante y nunca decide avisar, ver [breach-response.es.md](breach-response.es.md)
* Los pasos de contención los puede hacer cualquiera con acceso si el dueño no está localizable. Lo demás espera

No pagar:

* No pagues y no respondas al atacante. Pagar no asegura que devuelvan los datos y financia más ataques
* Guarda la nota de rescate como foto tomada con otro dispositivo. No copies archivos de la máquina infectada
* Avisa en este orden: el dueño, luego los proveedores cuya cuenta pudo tocarse (Supabase, Vercel, GitHub), luego las personas del piloto si sus datos pudieron verse afectados, ver [breach-response.es.md](breach-response.es.md)
* Denunciar a la policía o a una unidad de ciberdelitos: lo decide el dueño, y la persona revisora legal dice si hay que avisar a una autoridad. **LEGAL**, aún sin nombrar

Árbol de decisión:

1. ¿Solo está infectada la máquina de trabajo y las cuentas en la nube están intactas?
   * Sí: desconecta la máquina y ve al paso A. La base está intacta, no hace falta restaurar
   * No se sabe: trata las cuentas como tocadas y ve al paso B
2. ¿Desaparecieron, cambiaron o se bloquearon datos en Supabase, o alguien entró a una cuenta?
   * Sí: paso B y paso C
3. ¿Se pide un rescate por una copia de los datos (extorsión)?
   * Sí: no pagues. Sigue [breach-response.es.md](breach-response.es.md) desde "First hours", porque los datos pudieron salir

Orden de trabajo, siempre desde un dispositivo limpio (un teléfono no basta para todos los pasos, usa un equipo limpio):

* A. Contener
  * Desconecta de la red la máquina infectada. No la apagues si quieres evidencia, no la limpies aún
  * Cambia la contraseña y el segundo factor de la cuenta de correo primero, luego GitHub, Supabase, Vercel y el gestor de contraseñas. Cierra todas las sesiones
  * Revoca todos los tokens y claves SSH, ver [secrets-inventory.es.md](secrets-inventory.es.md)
* B. Base de datos
  * Si la base está intacta, haz una copia nueva desde el dispositivo limpio y termina
  * Si no, restaura la copia sana más reciente en un proyecto de Supabase nuevo y vacío, ver [backups.es.md](backups.es.md). Luego borra de nuevo las cuentas borradas después de la copia
  * Activa el interruptor de lanzamiento mientras tanto, ver [release-switch.es.md](release-switch.es.md)
* C. Ajustes de Auth
  * Configura de nuevo proveedores, SMTP, CAPTCHA, URLs de redirección, reglas de contraseña y vida de los tokens, ver [passwords.es.md](passwords.es.md). Una copia no los guarda
* D. Despliegue de la app
  * Apunta las variables de Vercel al proyecto nuevo. Despliega desde un clon limpio de `main`, nunca desde la máquina infectada. Revisa los últimos commits y los pines de Actions
* E. DNS
  * Solo si se usa un dominio propio (no confirmado): revisa que los registros no cambiaron y activa el segundo factor del registrador
* F. Rotar secretos. Nota: hazlo pronto, justo después de A y antes de anunciar D, aunque aparezca al final
  * Rota todos los secretos de [secrets-inventory.es.md](secrets-inventory.es.md), también los del proyecto nuevo. Hazlo antes de anunciar el paso D
* G. Comprobar
  * Entra con una cuenta de prueba, comprueba que una persona no ve a otra y que `anon` no lee tablas
  * Anota en el registro de Notion la fecha, el sha256 de la copia usada y el número de cuentas borradas de nuevo. Nunca los ids

Objetivos, para cinco personas, un dueño y sin guardia:

* Objetivo de tiempo de recuperación, RTO: 48 horas hasta una app funcionando en un proyecto nuevo. La restauración tarda horas, el resto son cuentas, ajustes y comprobaciones
* Objetivo de punto de recuperación, RPO: 7 días (máquina intacta), hasta unos 30 días (máquina perdida), ver arriba
* Son metas, no promesas. El simulacro de abajo las mide

Avisar a las personas del piloto (lo envía el dueño, en español e inglés):

* Con la app caída: "La app está en pausa por mantenimiento. Tus datos están a salvo en una copia cifrada. Te escribiremos cuando vuelva"
* Tras una restauración: "Restauramos la app desde una copia. Pueden faltar registros posteriores a FECHA. Vuelve a anotarlos, por favor. Inicia sesión de nuevo"
* Si los datos pudieron salir: usa las plantillas de [breach-response.es.md](breach-response.es.md). Di "cambia tu contraseña" solo cuando sea cierto

## Prueba de restauración y simulacro

La prueba real de restauración en gym-QAE necesita el `DATABASE_URL` de QAE, que solo tiene el dueño. **Pendiente para el dueño.** No lo pongas en el repositorio. Sigue la lista de [breach-response.es.md](breach-response.es.md).

Simulacro, una vez antes de que crezca el piloto y luego cada 6 meses:

* [ ] Imagina que la máquina de trabajo se perdió. Usa solo el disco sin conexión, la frase en papel y un dispositivo limpio
* [ ] Abre la copia sin conexión más nueva con `db:backup:verify` y anota el sha256
* [ ] Restáurala en un proyecto de prueba vacío e inicia sesión con una cuenta de prueba
* [ ] Anota el tiempo desde el inicio hasta un inicio de sesión que funciona. La meta es menos de 48 horas
* [ ] Comprueba que los códigos de recuperación están donde dice la lista
* [ ] Abre un issue por cada hueco y anota el simulacro en el boletín de Notion

| Fecha | Qué se hizo | Edad de la copia | Tiempo | Resultado | Quién |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

## Puntos abiertos para el dueño

* El lugar de la copia sin conexión y de la copia lejana, y si se usa un servicio de almacenamiento que ya existe
* La prueba de restauración fechada en gym-QAE, luego en gym-dev
* Cada fila de la lista de cuentas
* Copias de Supabase en el plan actual: revisa la página de precios y anota la respuesta aquí
* El usuario del sistema operativo aparte, sí o no
* La persona revisora legal para el aviso a autoridades
* Una decisión en un ADR solo si el dueño cambia dónde viven las copias, como actualización del ADR 0031. En este PR no se tomó ninguna decisión nueva
