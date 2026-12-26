English: [pilot-invitations.md](pilot-invitations.md)

# Invitaciones del piloto y CAPTCHA

* Decisión: ADR 0020

## Resumen

* El piloto es solo por invitación. El dueño apaga el registro abierto en el panel de Supabase y crea ahí las cinco cuentas
* El código ya está listo
  * Un registro cerrado muestra un mensaje tranquilo que es igual para cualquier correo
  * El CAPTCHA Cloudflare Turnstile es opcional y solo se activa cuando existe `NEXT_PUBLIC_TURNSTILE_SITE_KEY`
* El dueño hace todo a mano en los paneles de Supabase, Cloudflare y Vercel, en el orden de este documento. No hay migración ni cambios en la base de datos
* Nunca escribas un correo real, una contraseña ni una llave en el repositorio, en un issue o en un PR

## Estado actual

* Comprobado el 2026-11-16 con el dueño
* Actualizado el 2026-12-01 con el dueño: el CAPTCHA está encendido. La llave pública está en Vercel solo en Production y la protección está activa en Supabase gym-dev
* El dueño comprobó el inicio de sesión en dos navegadores y el cambio de contraseña. El correo de recuperación también llega: Brevo marcó el correo como enviado a las 06:40 (CET) y llegó a la bandeja de entrada a las 06:54
* El correo puede tardar varios minutos y llega en inglés
* Actualizado el 2026-12-06 con el dueño
  * Se probó el enlace del correo de recuperación. Abre Mi cuenta en modo recuperación y no pide la contraseña actual
  * La revisión a 320 px se hizo el 2026-12-01, en inicio de sesión y en recuperar contraseña
  * El seguimiento anónimo de Brevo está activo. La cuenta gratuita no puede desactivar el seguimiento. El enlace sigue pasando por un dominio de seguimiento de Brevo y el clic se registra con el destinatario anonimizado
  * La entrega a una dirección de Hotmail tardó de unos segundos a cerca de 5 horas en las pruebas. El enlace de un correo tardío ya caducó
  * La política en modo reporte señala `unsafe-eval` en `/es/login`. Viene de Zod y hoy es inofensivo
  * En la consola del navegador, el script de Turnstile también incumplió `script-src`. No se pudo reproducir y no requiere cambios de código, ver la adenda del ADR 0020. `CSP_ENFORCE` sigue apagado hasta que pasen las dos pruebas de la persona dueña del issue 18 (clave de prueba en Preview y luego la clave real), ver `docs/security.es.md`. Hoy no es seguro activarla
  * Cookies de `challenges.cloudflare.com`, las dos seguras, contadas desde el 2026-12-06: `__cf_logged_in` dura unos 26 días y `CF_VERIFIED_DEVICE_...` unos 6 meses y es HttpOnly
  * El almacenamiento local de `challenges.cloudflare.com` tiene una clave, `cf.turnstile.u`. El almacenamiento de sesión está vacío
* Antes de activar el CAPTCHA en otro entorno, prueba el widget en un navegador real
* Supabase usa un SMTP propio con Brevo
* El registro abierto se apagó el 2026-11-27, ver el issue 83. Aquí no se registra si las cinco cuentas existen. Usa la lista de control de la parte 1

## Orden recomendado

* 1. Despliega con `NEXT_PUBLIC_TURNSTILE_SITE_KEY` sin definir. Nada cambia
* 2. Apaga el registro abierto y crea las cuentas (partes 1.1 a 1.4)
* 3. Comprueba el registro cerrado con una dirección nueva real y con una dirección existente real (parte 1.5)
* 4. Comprueba que el correo funciona (parte 2)
* 5. Crea el widget de Turnstile solo para producción y pon la llave en Vercel solo en Production (parte 3, pasos 1 a 3)
* 6. Vuelve a desplegar, revisa el widget a 320 px y revisa el reporte de la política de contenido (parte 3, pasos 4 y 5)
* 7. Solo entonces pega la llave secreta en Supabase (parte 3, paso 6)

## Parte 1. Cuentas del piloto

### 1.1 Apagar el registro abierto

* Supabase, proyecto del piloto, Authentication, Sign In / Providers
* En User Signups, apaga "Allow new users to sign up" y guarda
* Revisa que "Allow anonymous sign-ins" esté apagado y que ningún proveedor OAuth esté activado. Cualquiera de los dos permitiría crear usuarios aunque el registro esté cerrado
* Efecto: cualquier registro nuevo recibe "Signups not allowed for this instance"
  * La app lo muestra como "El registro es solo por invitación. Si tienes una, entra con tu cuenta"
  * El mensaje es igual para cualquier correo, así que no revela quién tiene cuenta
* Entrar con una cuenta que ya existe sigue funcionando

### 1.2 Crear las cuentas

* Supabase, Authentication, Users, Add user, Create new user
* Escribe el correo de la persona y una contraseña temporal larga y al azar. Usa al menos 15 caracteres, la regla de la app, de preferencia generada por un gestor de contraseñas
* Marca "Auto Confirm User", así la cuenta no necesita correo de confirmación
* Crea el usuario y repite para cada persona
* Estas cuentas no tienen consentimiento de privacidad guardado. La puerta de consentimiento se lo pide a cada persona en el primer inicio de sesión, ver el ADR 0021

### 1.3 Entregar la contraseña temporal

* Usa un canal aparte del correo y distinto del que usaste para avisar de la cuenta
  * En persona, un mensaje cifrado de extremo a extremo, o el uso compartido de un gestor de contraseñas
* Nunca por un grupo de chat, nunca junto con el correo en el mismo mensaje, nunca en un issue, un PR ni el repositorio
* Pide que borren el mensaje después de leerlo

### 1.4 Cambiar la contraseña en Mi cuenta

* Cada persona entra, abre el menú de la cuenta, Mi cuenta, Seguridad, y cambia la contraseña temporal por una propia (al menos 15 caracteres)
* Pídeles que la guarden en un gestor de contraseñas
* Comprueba con cada persona que la contraseña temporal ya no entra

### 1.5 Comprobar que el registro está cerrado

* En una ventana privada abre `/es/signup`, escribe un correo real nuevo que no uses y una contraseña de 15 caracteres o más, marca el consentimiento y envía
* Debe salir "El registro es solo por invitación. Si tienes una, entra con tu cuenta"
  * No debe llegar ningún correo ni aparecer ningún usuario nuevo en Authentication, Users
* Repite con el correo de una cuenta que sí existe. Debe salir exactamente el mismo mensaje

### 1.6 Quitar las direcciones de localhost

* Supabase, Authentication, URL Configuration, Redirect URLs
* Cuando el piloto ya corra en producción, quita `http://localhost:3000/**`. Deja solo la dirección de producción con `/**`. La Site URL es la de producción
* Consecuencias:
  * El desarrollo local ya no podrá usar los enlaces de correo de ese proyecto. Usa otro proyecto para eso, ver [setup.md](setup.es.md)
  * Los despliegues Preview no están en la lista, así que sus enlaces de correo caen en la Site URL, o sea en producción
* Los despliegues Preview apuntan al proyecto gym-QAE y nunca a la base del piloto

### 1.7 Lista de control de las cinco cuentas

* [ ] "Allow new users to sign up" apagado y guardado
* [ ] "Allow anonymous sign-ins" apagado y sin proveedores OAuth activos
* [ ] Persona 1: cuenta creada con Auto Confirm, contraseña temporal entregada, contraseña cambiada en Mi cuenta, la temporal ya no entra
* [ ] Persona 2: igual
* [ ] Persona 3: igual
* [ ] Persona 4: igual
* [ ] Persona 5: igual
* [ ] Un registro nuevo real desde `/es/signup` es rechazado con el mensaje de invitación
* [ ] Un registro con el correo real de una cuenta existente da el mismo mensaje
* [ ] Redirect URLs sin `localhost`, y Preview apunta a gym-QAE
* [ ] Ningún correo real, contraseña ni llave quedó en el repositorio, en un issue ni en un PR

## Parte 2. Correo de recuperación

* Supabase usa un SMTP propio con Brevo para sus correos
* El servicio de correo por defecto de Supabase solo envía a las direcciones de los miembros del equipo del proyecto y tiene un límite muy bajo por hora
  * Sin un SMTP propio, las personas del piloto que no sean del equipo no recibirían ni el correo de "olvidé mi contraseña" ni el enlace de confirmación de un cambio de correo
  * El cambio nunca se completaría y nadie lo notaría
* No agregues a las personas del piloto como miembros del equipo de Supabase para que les llegue el correo. Les darías acceso al panel
* Configuración del SMTP, en Supabase, Authentication, Emails, SMTP Settings
  * Con un único remitente verificado en Brevo, los correos enviados a nombre de una dirección de un proveedor gratuito (Gmail, Outlook) pueden caer en spam o ser rechazados
  * La causa es que no hay un dominio propio con SPF, DKIM y DMARC
  * Eso es aceptable para cinco personas y no para abrir al público
* Prueba con una persona del piloto que no sea del equipo: olvidé mi contraseña y un cambio de correo
* Brevo registra los clics en los enlaces de sus correos y la cuenta gratuita no puede desactivarlo
  * El seguimiento anónimo está activo desde el 2026-12-06 (Brevo, Settings, Transactional emails, Tracking). El registro de clics muestra el destinatario como anonimizado
  * El enlace sigue pasando por un dominio de seguimiento de Brevo antes de llegar a la app
* La entrega puede ser lenta. Pide a las personas que soliciten el correo una sola vez, esperen y abran el enlace enseguida en el mismo navegador
  * El enlace caduca en poco tiempo. Cuánto no se registra aquí: revisa la caducidad del código del correo en los ajustes de correo de Supabase
* Cuando exista un dominio propio, configura el SMTP con ese dominio y prueba de nuevo. Es la parte de remitente propio del issue 45
* Si una persona olvida la contraseña y el correo no llega
  * El dueño puede fijar una contraseña temporal nueva con la Admin API de Supabase desde un script local que nunca se sube al repositorio
  * Nunca borres y vuelvas a crear una cuenta. Destruye todos sus datos

## Parte 3. CAPTCHA

### Orden obligatorio

* Antes del paso 1, el aviso de privacidad debe nombrar a Cloudflare y mostrar su versión nueva en producción, ver ADR 0012
* No actives el CAPTCHA en Supabase antes de que la llave pública esté desplegada en Vercel
* Si Supabase exige el CAPTCHA y la app aún no envía el token, fallan todas las llamadas de acceso
  * Es decir, iniciar sesión, registro, olvidé mi contraseña y la comprobación de la contraseña actual en Mi cuenta
  * En Mi cuenta son cambiar contraseña, cambiar correo, exportar y eliminar
* Los pasos 1 a 5 van primero y el paso 6 al final

### Pasos

* Paso 1: Cloudflare, Turnstile, Add widget para producción
  * Pon un nombre, agrega solo el dominio de producción de Vercel (sin `localhost`) y elige el modo Managed
  * Copia la Site Key y la Secret Key. Las dos son valores reales: no las pegues en el repositorio, un issue ni un chat
* Paso 1 bis: para desarrollo local crea un widget aparte con `localhost`, o usa las llaves de prueba de Cloudflare solo para desarrollo y gym-QAE
  * Nunca pongas una llave secreta de prueba de Cloudflare (las que empiezan con `1x`, `2x` o `3x`) en el proyecto de Supabase del piloto. El CAPTCHA pasaría siempre y no protegería nada
* Paso 2: Vercel, proyecto, Settings, Environment Variables
  * Crea `NEXT_PUBLIC_TURNSTILE_SITE_KEY` con la Site Key, solo para Production. Preview no debe tenerla
  * La Site Key es pública por diseño. La Secret Key no va en Vercel
* Paso 3: Despliega de nuevo (Redeploy sin caché). Una variable `NEXT_PUBLIC_` se lee al construir, así que un despliegue anterior no la tiene
* Paso 4: Comprueba el sitio de producción
  * `/es/login` y `/es/forgot-password` muestran la verificación de seguridad, y el inicio de sesión sigue funcionando
  * A 320 px de ancho el widget no se sale de la pantalla. La app elige el tamaño compacto cuando hay poco espacio
  * Con Supabase aún sin CAPTCHA la app ya envía el token y Supabase lo ignora
* Paso 5: Revisa el reporte de la política de contenido (`/api/csp-report`, en los registros de Vercel) después de usar el widget. No debe haber violaciones nuevas
  * En la misma revisión, mira en el navegador las cookies y el almacenamiento de `challenges.cloudflare.com` y anótalos para la revisión legal del aviso. Deja apagado pre-clearance
  * El widget puede poner estilos en línea, y la política de estilos solo permite los que llevan nonce
  * Esto es un requisito antes de definir `CSP_ENFORCE=true` (ADR 0008). Con el bloqueo activo, una violación rompería el widget
* Paso 6: Solo entonces, en Supabase, Authentication, Attack Protection, Enable CAPTCHA protection
  * Elige Turnstile, pega la Secret Key del widget de producción y guarda
* Paso 7: Prueba iniciar sesión, olvidé mi contraseña, y en Mi cuenta cambiar la contraseña, que usa la contraseña actual

### Si algo falla

* Apaga "Enable CAPTCHA protection" en Supabase. Todo vuelve a funcionar al instante, aunque el sitio muestre la verificación
* Si la verificación no carga (bloqueador de contenido, red), la app lo dice y ofrece reintentar
* Si Supabase exige el CAPTCHA y el sitio no tiene la llave, la app responde "el servicio no está disponible en este momento"
* Para quitar la verificación de la app, borra la variable en Vercel y vuelve a desplegar, y solo después de haber apagado el CAPTCHA en Supabase
* Si el CAPTCHA se quita del todo, el aviso de privacidad vuelve atrás con una versión nueva

### Lista de control del CAPTCHA

* [ ] El aviso de privacidad que nombra a Cloudflare está en producción con su versión nueva
* [ ] Widget de producción creado en Cloudflare solo con el dominio de producción, sin `localhost`
* [ ] Ninguna llave secreta de prueba de Cloudflare en el proyecto de Supabase del piloto
* [ ] `NEXT_PUBLIC_TURNSTILE_SITE_KEY` en Vercel solo en Production
* [ ] Despliegue nuevo hecho y la verificación se ve en login, registro y olvidé mi contraseña
* [ ] Revisado a 320 px de ancho
* [ ] Reporte de la política de contenido revisado sin violaciones nuevas
* [ ] Secret Key pegada en Supabase solo después de todo lo anterior
* [ ] Iniciar sesión probado, recuperar contraseña probado, cambiar contraseña en Mi cuenta probado
* [ ] La Secret Key no está en el repositorio ni en Vercel

## Reconocer un correo falso

* Texto para las personas del piloto. La persona dueña rellena los marcadores antes de enviarlo: `<sender-name>` y `<app-domain>`
* Cómo distinguir un correo real de uno falso
  * Estos correos solo llegan después de que los pidas, por ejemplo "olvidé mi contraseña". Si no lo pediste, no uses el enlace
  * El nombre de remitente `<sender-name>` por sí solo no prueba nada, porque cualquiera puede escribir un nombre
  * Un correo real nunca te pide escribir tu contraseña en el correo ni enviarla respondiendo o por mensaje. La contraseña solo se escribe en la página de la app
  * La página que se abre está en `<app-domain>`. Si es otra dirección, ciérrala
* Si tienes dudas
  * No pulses el enlace ni respondas al correo
  * Escribe a la persona dueña por el canal de siempre. Cuéntanos qué decía o envía una captura de pantalla
  * Si ya escribiste tu contraseña en una página que te pareció rara, avisa enseguida y cámbiala. Si usas esa contraseña en otro sitio, cámbiala también allí
* Revisión más larga, SPF, DKIM, DMARC y reglas de los enlaces: [email-authentication.es.md](email-authentication.es.md)

## Qué queda manual

* Todo lo de las partes 1, 2 y 3: los paneles de Supabase, Cloudflare y Vercel
* Un dominio propio para enviar el correo, si se quiere (issue 45, remitente propio)
* Pasar la política de seguridad de contenido a modo bloqueo (`CSP_ENFORCE=true`) es una decisión aparte, ver el ADR 0008
