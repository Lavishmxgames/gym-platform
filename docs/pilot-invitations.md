# Pilot invitations and CAPTCHA

Issues: [#45](https://github.com/Lavishmxgames/gimnasio-rutina-alimentacion/issues/45) and [#83](https://github.com/Lavishmxgames/gimnasio-rutina-alimentacion/issues/83). Decisions: ADR 0020.

## Resumen

* El piloto es solo por invitación: el registro abierto se apaga en el panel de Supabase y las cinco cuentas las crea el dueño desde el panel
* El código ya está listo: un registro cerrado muestra un mensaje tranquilo, y el CAPTCHA de Cloudflare Turnstile es opcional y solo se activa si existe la variable `NEXT_PUBLIC_TURNSTILE_SITE_KEY`
* Todo lo que está en el panel de Supabase, Cloudflare y Vercel lo hace el dueño a mano, en el orden de este documento. No hay migración ni cambios de base de datos
* Nunca se escribe en el repositorio un correo real, una contraseña ni una llave

## Orden recomendado de todo el proceso (en español)

* 1. Fusionar y desplegar este PR con la variable `NEXT_PUBLIC_TURNSTILE_SITE_KEY` SIN poner: nada cambia
* 2. Publicar la puerta de consentimiento para las cuentas creadas desde el panel (otro PR)
* 3. Apagar el registro abierto y crear las cuentas (partes 1.1 a 1.4)
* 4. Comprobar el registro cerrado con una dirección nueva real y con una dirección existente real (parte 1.5)
* 5. Configurar un SMTP propio (parte 2)
* 6. Crear el widget de Turnstile solo para producción y poner la llave en Vercel SOLO en Production (parte 3, pasos 1 a 3)
* 7. Volver a desplegar, comprobar el widget a 320 px y revisar el reporte de la política de contenido (parte 3, pasos 4 y 5)
* 8. SOLO ENTONCES pegar la llave secreta en Supabase (parte 3, paso 6)

## Parte 1. Cuentas del piloto (en español)

### 1.1 Apagar el registro abierto

* Supabase, proyecto del piloto, Authentication, Sign In / Providers
* En User Signups, apaga "Allow new users to sign up" y guarda
* Revisa que "Allow anonymous sign-ins" esté apagado y que ningún proveedor OAuth esté activado: cualquiera de los dos permitiría crear usuarios aunque el registro esté cerrado
* Efecto: cualquier registro nuevo recibe "Signups not allowed for this instance". La app lo muestra como "El registro es solo por invitación. Si tienes una, entra con tu cuenta", igual para cualquier correo, así que no revela quién tiene cuenta
* Entrar con una cuenta que ya existe sigue funcionando

### 1.2 Crear las cuentas

* Supabase, Authentication, Users, Add user, Create new user
* Escribe el correo de la persona y una contraseña temporal larga y al azar (mínimo 10 caracteres, que es la regla de la app), de preferencia generada por un gestor de contraseñas
* Marca "Auto Confirm User", así la cuenta no necesita ningún correo de confirmación
* Crea el usuario y repite para cada persona
* Esas cuentas no tienen consentimiento de privacidad guardado: la puerta de consentimiento (otro PR) se lo pide a cada persona al entrar por primera vez, ver ADR 0012

### 1.3 Entregar la contraseña temporal

* Entrégala por un canal aparte del correo y distinto del que usaste para avisar de la cuenta: en persona, o un mensaje cifrado de extremo a extremo, o el uso compartido de un gestor de contraseñas
* Nunca por un grupo de chat, nunca junto con el correo en el mismo mensaje, nunca en un issue, un PR ni el repositorio
* Pide que se borre el mensaje después de leerlo

### 1.4 Cambiar la contraseña en Mi cuenta

* Cada persona entra, abre el menú del avatar, Mi cuenta, Seguridad, y cambia la contraseña temporal por una propia (mínimo 10 caracteres)
* Pídeles que la guarden en un gestor de contraseñas
* Comprueba con cada persona que la contraseña temporal ya no entra

### 1.5 Comprobar que el registro está cerrado

* En una ventana privada abre `/es/signup`, escribe un correo real nuevo que no uses y una contraseña de 10 caracteres, marca el consentimiento y envía
* Debe salir "El registro es solo por invitación. Si tienes una, entra con tu cuenta" y no debe llegar ningún correo ni aparecer ningún usuario nuevo en Authentication, Users
* Repite con el correo de una cuenta que sí existe: debe salir exactamente el mismo mensaje

### 1.6 Quitar las direcciones de localhost

* Supabase, Authentication, URL Configuration, Redirect URLs
* Cuando el piloto ya corre en producción, quita `http://localhost:3000/**`. Deja solo la dirección de producción con `/**`. La Site URL es la de producción
* Consecuencias: el desarrollo local ya no podrá usar los enlaces de correo de ese proyecto, usa otro proyecto para eso (ver `docs/setup.md`). Y los despliegues Preview ya no están en la lista, así que sus enlaces de correo caen en la Site URL, o sea en producción
* Recomendación: apunta los despliegues Preview al proyecto gym-QAE y nunca a la base del piloto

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
* [ ] Redirect URLs sin `localhost`, y los Preview apuntan a gym-QAE
* [ ] Ningún correo real, contraseña ni llave quedó en el repositorio, en un issue ni en un PR

## Parte 2. Correo de recuperación (en español)

* El servicio de correo por defecto de Supabase solo envía a las direcciones de los miembros del equipo del proyecto y tiene un límite muy bajo por hora
* Por eso, mientras no haya un SMTP propio, no llegarán a las personas del piloto que no sean del equipo: el correo de "olvidé mi contraseña" y tampoco el enlace de confirmación de un cambio de correo (el cambio se queda sin completar y nadie lo nota)
* El aviso "si el correo tiene una cuenta, te enviamos un enlace" no es cierto para esas personas hasta que exista un SMTP: el formulario lo dice aunque no llegue nada
* NO agregues a las personas del piloto como miembros del equipo de Supabase para que les llegue el correo: les darías acceso al panel
* Una contraseña olvidada no se puede recuperar sola mientras tanto. Pide que la guarden en un gestor de contraseñas. Si pasa, el dueño puede fijar una contraseña temporal nueva con la Admin API de Supabase desde un script local que nunca se sube al repositorio. NUNCA borres y vuelvas a crear una cuenta: destruye todos sus datos
* Opciones de SMTP sin dominio propio:
  * Brevo con un único remitente verificado: crea una cuenta, verifica una dirección de correo como remitente y usa su SMTP en Supabase, Authentication, Emails, SMTP Settings. Aviso de entrega: sin un dominio propio con SPF, DKIM y DMARC, los correos que salen a nombre de una dirección de un proveedor gratuito (Gmail, Outlook) pueden caer en spam o ser rechazados. Es aceptable para cinco personas, no para abrir al público
  * Resend necesita un dominio verificado, así que no sirve hasta tener uno
* Cuando exista un dominio propio, configura SMTP con ese dominio y vuelve a probar la recuperación y el cambio de correo. Esto es la parte "remitente propio" del issue 45 y sigue abierta

## Parte 3. CAPTCHA (en español)

### ORDEN OBLIGATORIO

* NO ACTIVES EL CAPTCHA EN SUPABASE ANTES DE QUE LA LLAVE PÚBLICA ESTÉ DESPLEGADA EN VERCEL
* SI SUPABASE EXIGE EL CAPTCHA Y LA APP AÚN NO ENVÍA EL TOKEN, FALLAN TODAS LAS LLAMADAS DE ACCESO: INICIAR SESIÓN, REGISTRO, RECUPERAR CONTRASEÑA Y LA COMPROBACIÓN DE LA CONTRASEÑA ACTUAL EN MI CUENTA (CAMBIAR CONTRASEÑA, CAMBIAR CORREO, EXPORTAR Y ELIMINAR)
* LOS PASOS 1 A 5 VAN PRIMERO Y EL PASO 6 AL FINAL

### Pasos

* Paso 1: Cloudflare, Turnstile, Add widget para producción. Pon un nombre, agrega SOLO el dominio de producción de Vercel (sin `localhost`) y elige el modo Managed. Copia la Site Key y la Secret Key. Las dos son valores reales: no las pegues en el repositorio, un issue ni un chat
* Paso 1 bis: para desarrollo local crea OTRO widget aparte con `localhost`, o usa las llaves de prueba de Cloudflare solo para desarrollo y gym-QAE. NUNCA pongas una llave secreta de prueba de Cloudflare (las que empiezan con `1x`, `2x` o `3x`) en el proyecto de Supabase del piloto: el CAPTCHA pasaría siempre y no protegería nada
* Paso 2: Vercel, proyecto, Settings, Environment Variables: crea `NEXT_PUBLIC_TURNSTILE_SITE_KEY` con la Site Key, SOLO para Production. Los Preview NO deben tenerla. La Site Key es pública por diseño, la Secret Key no va en Vercel
* Paso 3: Despliega de nuevo (Redeploy sin caché). La variable `NEXT_PUBLIC_` se lee al construir, un despliegue anterior no la tiene
* Paso 4: Comprueba en el sitio de producción: `/es/login` y `/es/forgot-password` muestran la verificación de seguridad, el inicio de sesión sigue funcionando, y a 320 px de ancho el widget no se sale de la pantalla (usa el modo compacto). Con Supabase aún sin CAPTCHA la app ya envía el token y Supabase lo ignora
* Paso 5: Revisa el reporte de la política de contenido (`/api/csp-report`, en los registros de Vercel) después de usar el widget: no debe haber violaciones nuevas. El widget puede poner estilos en línea, y la política de estilos solo permite los que llevan nonce. Esto es un requisito antes de poner `CSP_ENFORCE=true` (ADR 0008): con el bloqueo activo, una violación rompería el widget
* Paso 6: SOLO ENTONCES: Supabase, Authentication, Attack Protection, Enable CAPTCHA protection, elige Turnstile, pega la Secret Key del widget de producción y guarda
* Paso 7: Prueba: iniciar sesión, olvidé mi contraseña (si ya hay SMTP), y en Mi cuenta cambiar la contraseña, que usa la contraseña actual

### Si algo falla

* Apaga "Enable CAPTCHA protection" en Supabase. Con eso todo vuelve a funcionar al instante, aunque el sitio muestre la verificación
* Si la verificación no carga (bloqueador de contenido, red), la app lo dice y ofrece reintentar
* Si Supabase exige el CAPTCHA y el sitio no tiene la llave, la app responde "el servicio no está disponible en este momento"
* Para quitar la verificación de la app, borra la variable en Vercel y vuelve a desplegar, y solo después de haber apagado el CAPTCHA en Supabase

### Lista de control del CAPTCHA

* [ ] Widget de producción creado en Cloudflare solo con el dominio de producción, sin `localhost`
* [ ] Ninguna llave secreta de prueba de Cloudflare en el proyecto de Supabase del piloto
* [ ] `NEXT_PUBLIC_TURNSTILE_SITE_KEY` en Vercel solo en Production
* [ ] Despliegue nuevo hecho y la verificación se ve en login, registro y olvidé mi contraseña
* [ ] Revisado a 320 px de ancho
* [ ] Reporte de la política de contenido revisado sin violaciones nuevas
* [ ] Secret Key pegada en Supabase solo después de lo anterior
* [ ] Iniciar sesión probado, recuperar contraseña probado, cambiar contraseña en Mi cuenta probado
* [ ] La Secret Key no está en el repositorio ni en Vercel

## Qué queda manual

* Todo lo de las partes 1, 2 y 3: panel de Supabase, Cloudflare y Vercel
* Un SMTP propio y un dominio propio (issue 45, remitente propio)
* Aplicar la política de contenido en modo bloqueo (`CSP_ENFORCE=true`) sigue siendo una decisión aparte, ver ADR 0008

---

## Recommended order of the whole process (in English)

* 1. Merge and deploy this PR with `NEXT_PUBLIC_TURNSTILE_SITE_KEY` NOT set: nothing changes
* 2. Ship the consent gate for accounts created from the dashboard (another PR)
* 3. Turn off open sign ups and create the accounts (parts 1.1 to 1.4)
* 4. Check the closed sign up with a real new address and a real existing address (part 1.5)
* 5. Set up a custom SMTP (part 2)
* 6. Create the Turnstile widget for production only and put the key in Vercel for PRODUCTION ONLY (part 3, steps 1 to 3)
* 7. Redeploy, check the widget at 320 px and check the content policy report (part 3, steps 4 and 5)
* 8. ONLY THEN paste the secret key in Supabase (part 3, step 6)

## Part 1. Pilot accounts (in English)

### 1.1 Turn off open sign ups

* Supabase, pilot project, Authentication, Sign In / Providers
* Under User Signups, turn off "Allow new users to sign up" and save
* Check that "Allow anonymous sign-ins" is off and that no OAuth provider is enabled: either one would let users be created even with sign up closed
* Effect: any new sign up gets "Signups not allowed for this instance". The app shows it as "Sign up is by invitation only. If you have one, sign in with your account", the same for any email, so it does not reveal who has an account
* Signing in with an account that already exists keeps working

### 1.2 Create the accounts

* Supabase, Authentication, Users, Add user, Create new user
* Type the person's email and a long random temporary password (at least 10 characters, the rule of the app), ideally made by a password manager
* Tick "Auto Confirm User" so the account needs no confirmation email
* Create the user and repeat for each person
* These accounts have no stored privacy consent: the consent gate (another PR) asks each person on first sign in, see ADR 0012

### 1.3 Hand over the temporary password

* Hand it over on a channel apart from the email, and different from the one you used to announce the account: in person, an end to end encrypted message, or the sharing feature of a password manager
* Never in a group chat, never in the same message as the email, never in an issue, a PR or the repository
* Ask the person to delete the message after reading it

### 1.4 Change the password in My account

* Each person signs in, opens the avatar menu, My account, Security, and replaces the temporary password with their own (at least 10 characters)
* Ask them to keep it in a password manager
* Check with each person that the temporary password no longer works

### 1.5 Check that sign up is closed

* In a private window open `/en/signup`, type a real new email you do not use and a 10 character password, tick the consent and submit
* It must say "Sign up is by invitation only. If you have one, sign in with your account", no email must arrive and no new user must appear in Authentication, Users
* Repeat with the email of an account that does exist: it must show exactly the same message

### 1.6 Remove the localhost addresses

* Supabase, Authentication, URL Configuration, Redirect URLs
* Once the pilot runs in production, remove `http://localhost:3000/**`. Keep only the production address with `/**`. The Site URL is the production one
* Consequences: local development can no longer use the email links of that project, use another project for that (see `docs/setup.md`). And Preview deployments are not in the list, so their email links fall back to the Site URL, that is production
* Recommendation: point Preview deployments to the gym-QAE project, never to the pilot database

### 1.7 Checklist for the five accounts

* [ ] "Allow new users to sign up" off and saved
* [ ] "Allow anonymous sign-ins" off and no OAuth provider enabled
* [ ] Person 1: account created with Auto Confirm, temporary password handed over, password changed in My account, the temporary one no longer works
* [ ] Person 2: same
* [ ] Person 3: same
* [ ] Person 4: same
* [ ] Person 5: same
* [ ] A real new sign up from `/en/signup` is refused with the invitation message
* [ ] A sign up with the real email of an existing account gives the same message
* [ ] Redirect URLs without `localhost`, and Preview points to gym-QAE
* [ ] No real email, password or key was left in the repository, an issue or a PR

## Part 2. Recovery email (in English)

* The default Supabase email service only sends to the addresses of the project team members and has a very low hourly limit
* So, until there is a custom SMTP, pilot people who are not on the team receive neither the "forgot password" email nor the confirmation link of an email change (the change silently never completes)
* The notice "if the email has an account, we sent a link" is untrue for those people until an SMTP exists: the form says it even if nothing arrives
* Do NOT add pilot people as Supabase team members to make email reach them: it would give them access to the dashboard
* Until then, a forgotten password cannot be recovered by the person. Ask them to keep it in a password manager. If it happens, the owner can set a new temporary password with the Supabase Admin API from a local script that is never committed. NEVER delete and recreate an account: it destroys all its data
* SMTP options without an own domain:
  * Brevo with one verified single sender: create an account, verify an email address as the sender and use its SMTP in Supabase, Authentication, Emails, SMTP Settings. Deliverability caveat: without an own domain with SPF, DKIM and DMARC, emails sent in the name of an address at a free provider (Gmail, Outlook) can land in spam or be rejected. It is fine for five people, not for opening to the public
  * Resend needs a verified domain, so it is not an option until there is one
* When an own domain exists, set up SMTP with that domain and test recovery and email change again. This is the "custom sender" part of issue 45 and it stays open

## Part 3. CAPTCHA (in English)

### MANDATORY ORDER

* DO NOT ENABLE CAPTCHA IN SUPABASE BEFORE THE PUBLIC SITE KEY IS DEPLOYED IN VERCEL
* IF SUPABASE REQUIRES THE CAPTCHA AND THE APP DOES NOT SEND THE TOKEN YET, EVERY AUTH CALL FAILS: SIGN IN, SIGN UP, FORGOT PASSWORD AND THE CHECK OF THE CURRENT PASSWORD IN MY ACCOUNT (CHANGE PASSWORD, CHANGE EMAIL, EXPORT AND DELETE)
* STEPS 1 TO 5 COME FIRST AND STEP 6 COMES LAST

### Steps

* Step 1: Cloudflare, Turnstile, Add widget for production. Give it a name, add ONLY the Vercel production hostname (no `localhost`) and pick the Managed mode. Copy the Site Key and the Secret Key. Both are real values: do not paste them in the repository, an issue or a chat
* Step 1 bis: for local development create a SEPARATE widget with `localhost`, or use the Cloudflare test keys for development and gym-QAE only. NEVER put a Cloudflare test secret key (the ones starting with `1x`, `2x` or `3x`) in the pilot Supabase project: the CAPTCHA would always pass and protect nothing
* Step 2: Vercel, project, Settings, Environment Variables: create `NEXT_PUBLIC_TURNSTILE_SITE_KEY` with the Site Key, for Production ONLY. Preview must NOT have it. The Site Key is public by design, the Secret Key does not go in Vercel
* Step 3: Deploy again (Redeploy without cache). A `NEXT_PUBLIC_` variable is read at build time, an earlier deployment does not have it
* Step 4: Check the production site: `/en/login` and `/en/forgot-password` show the security check, sign in still works, and at 320 px wide the widget does not overflow the screen (it uses the compact mode). With Supabase still without CAPTCHA the app already sends the token and Supabase ignores it
* Step 5: Check the content policy report (`/api/csp-report`, in the Vercel logs) after using the widget: there must be no new violations. The widget may set inline styles, and the style policy only allows those with a nonce. This is required before setting `CSP_ENFORCE=true` (ADR 0008): with blocking on, a violation would break the widget
* Step 6: ONLY THEN: Supabase, Authentication, Attack Protection, Enable CAPTCHA protection, choose Turnstile, paste the Secret Key of the production widget and save
* Step 7: Test: sign in, forgot password (if SMTP exists), and in My account change the password, which uses the current password

### If something fails

* Turn off "Enable CAPTCHA protection" in Supabase. Everything works again at once, even if the site still shows the check
* If the check does not load (content blocker, network), the app says so and offers a retry
* If Supabase requires the CAPTCHA and the site has no key, the app answers "the service is not available right now"
* To remove the check from the app, delete the variable in Vercel and deploy again, and only after turning CAPTCHA off in Supabase

### CAPTCHA checklist

* [ ] Production widget created in Cloudflare with the production hostname only, no `localhost`
* [ ] No Cloudflare test secret key in the pilot Supabase project
* [ ] `NEXT_PUBLIC_TURNSTILE_SITE_KEY` in Vercel for Production only
* [ ] New deployment done and the check shows on sign in, sign up and forgot password
* [ ] Checked at 320 px wide
* [ ] Content policy report reviewed with no new violations
* [ ] Secret Key pasted in Supabase only after all of the above
* [ ] Sign in tested, password recovery tested, password change in My account tested
* [ ] The Secret Key is not in the repository and not in Vercel

## What stays manual

* Everything in parts 1, 2 and 3: the Supabase, Cloudflare and Vercel dashboards
* A custom SMTP and an own domain (issue 45, custom sender)
* Switching the content security policy to blocking (`CSP_ENFORCE=true`) is a separate decision, see ADR 0008
