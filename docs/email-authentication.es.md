English: [email-authentication.md](email-authentication.md)

# Autenticación del correo y defensa contra correos falsos

* Issue 33, revisado el 2026-12-26. Resultado: ningún fallo en el repositorio. SPF, DKIM, DMARC y la duración del enlace están en los paneles de DNS, Brevo y Supabase, así que son comprobaciones de la persona dueña
* Relacionado: [auth.es.md](auth.es.md), [pilot-invitations.es.md](pilot-invitations.es.md), [secrets-inventory.es.md](secrets-inventory.es.md), [vulnerability-triage.es.md](vulnerability-triage.es.md), issue 19 (correos de recuperación lentos y enlace de poca vida)
* Nunca escribas un dominio, dirección, valor de DNS o clave reales en el repositorio, un issue o un PR. Esta página usa `<sending-domain>` y `<app-domain>`

## Para qué sirve cada comprobación

* SPF: un registro DNS que lista quién puede enviar correo de `<sending-domain>`. Quien recibe puede rechazar a un remitente que no está en la lista
* DKIM: el remitente firma cada correo y publica la clave pública en el DNS. Prueba que el correo no cambió y que viene de quien tiene la clave
* DMARC: un registro DNS que dice qué hacer cuando SPF y DKIM no coinciden con el dominio visible del remitente, y adónde mandar informes
* Juntos dificultan enviar un correo falso que parezca de la app, y ayudan a que los correos reales no caigan en spam (la lentitud del issue 19)

## Cómo se envían los correos

* Supabase Auth envía los correos de confirmación, recuperación y cambio de correo por un SMTP propio de Brevo, ver [environments.es.md](environments.es.md)
* Hoy el remitente es un único remitente verificado, sin dominio propio. Los correos enviados en nombre de una dirección de un proveedor gratuito (Gmail, Outlook) pueden caer en spam o ser rechazados, porque el SPF, DKIM y DMARC de ese proveedor no autorizan a Brevo, ver [pilot-invitations.es.md](pilot-invitations.es.md)
* La solución de fondo es un `<sending-domain>` propio. Elegirlo o comprarlo es una decisión de la persona dueña

## Lista para la persona dueña: configurar

* [ ] Brevo, Senders, Domains and IPs: añade `<sending-domain>` y copia los registros que muestra Brevo. Brevo muestra los valores exactos, cópialos de ahí y de ningún otro sitio
* [ ] DNS de `<sending-domain>`: añade el registro de código de Brevo, el o los registros DKIM y el registro SPF. Un dominio tiene un solo registro SPF, así que si ya existe, añade Brevo a ese
* [ ] Brevo: pulsa el botón de autenticar y espera a que muestre el dominio como autenticado
* [ ] DNS: añade un registro DMARC en `_dmarc.<sending-domain>`, al principio en la etapa `none` con un buzón de informes que la persona dueña lea (ver la propuesta abajo)
* [ ] Supabase, Authentication, Emails, SMTP Settings: pon la dirección del remitente en `<sending-domain>` y un nombre que la gente reconozca. Envía un correo de prueba
* [ ] Supabase, Authentication, URL Configuration: la Site URL y las Redirect URLs usan `https://<app-domain>`, ver [auth.es.md](auth.es.md)
* [ ] No rotes nada ahora. Si la clave SMTP se mostró a otra persona, sigue [secrets-inventory.es.md](secrets-inventory.es.md)

## Lista para la persona dueña: comprobar

* [ ] Brevo muestra el dominio como autenticado (DKIM y el registro de código)
* [ ] Desde una terminal, con los marcadores cambiados por la persona dueña. Resultado esperado entre corchetes
  * `dig +short TXT <sending-domain>` [una línea que empieza por `v=spf1`, incluye el include de Brevo que muestra el panel y termina en `~all` o `-all`]
  * `dig +short TXT <dkim-selector>._domainkey.<sending-domain>` o `dig +short CNAME <dkim-selector>._domainkey.<sending-domain>` [la clave o el destino de Brevo que muestra el panel. El nombre del selector está en el panel]
  * `dig +short TXT _dmarc.<sending-domain>` [una línea que empieza por `v=DMARC1` y la `p=` elegida]
* [ ] Envía un correo de recuperación real a un buzón que controle la persona dueña. Abre "mostrar original" o "ver código fuente" en el correo. Esperado: `spf=pass`, `dkim=pass`, `dmarc=pass`, y al menos uno de SPF o DKIM pasa con un dominio que coincide con el del remitente (o es un subdominio de él). A eso DMARC lo llama alineación
* [ ] Repite con un buzón de Outlook o Hotmail, el caso más difícil del piloto, y anota el tiempo de entrega
* [ ] Puede usarse un comprobador público de SPF, DKIM y DMARC en lugar de `dig`. Escribe solo el dominio, nunca una dirección privada
* [ ] Anota el resultado en el boletín de ciberseguridad (Notion) y, si hubo una decisión, en un ADR. Ahí van la fecha y la etapa de DMARC

## Etapas de DMARC (propuesta para la persona dueña, no una decisión)

* Etapa 1, `p=none`: recoge informes unas dos a cuatro semanas y arregla cualquier remitente real que falle. No se bloquea ningún correo
* Etapa 2, `p=quarantine`, con `pct` subiendo por pasos si se quiere: los correos que fallan van a spam. Solo cuando la etapa 1 muestre que todo remitente real pasa
* Etapa 3, `p=reject`: los correos que fallan se rechazan. Solo tras un periodo tranquilo en la etapa 2
* Vuelve una etapa atrás si un correo real deja de llegar. La persona dueña decide cada paso y anota la fecha
* Si la persona dueña lo decide como regla, pasa a un ADR. Hasta entonces es solo una propuesta

## Documentación de los proveedores

* Supabase, SMTP propio: https://supabase.com/docs/guides/auth/auth-smtp, revisado el 2026-12-26. Indica configurar DKIM, DMARC y SPF con el servicio de correo, y avisa de que el remitente por defecto es solo para pruebas
* Supabase, plantillas de correo: https://supabase.com/docs/guides/auth/auth-email-templates, revisado el 2026-12-26. Lista las variables de plantilla y avisa de que algunos escáneres de correo abren el enlace y lo gastan
* Brevo, autenticar un dominio: no se consultó. Las páginas de ayuda de Brevo rechazaron una petición automática el 2026-12-26. Comprobar en el panel (Senders, Domains and IPs), que muestra los registros que hay que publicar
* El valor por defecto y el máximo exactos de la caducidad del código del correo: sin verificar. Comprobar en el panel

## Qué dicen los correos y reglas del enlace

* El repositorio no tiene plantillas de correo. Supabase envía sus plantillas por defecto, o las que la persona dueña editó en el panel (Authentication, Emails, Templates). Una búsqueda en el repositorio el 2026-12-26 no halló archivos de plantilla ni texto de correo que pida una contraseña
* Qué envía la app en cada caso
  * Invitación: no hay correo de invitación. La persona dueña crea las cuentas con Auto Confirm y entrega una contraseña temporal por otro canal, ver [pilot-invitations.es.md](pilot-invitations.es.md)
  * Confirmación, recuperación y cambio de correo: Supabase envía un enlace construido con el `redirectTo` de la app. La app lo arma con el origen verificado de la petición, `trustedOrigin()` en `apps/web/src/lib/origin.ts`, que solo acepta `https` (`http` solo en la máquina local)
  * El callback `src/app/auth/callback/route.ts` canjea el código de un solo uso y solo sigue rutas de este sitio
* Las plantillas por defecto de Supabase llevan, en general, un enlace o botón y ningún campo para escribir una contraseña. Comprobación de la persona dueña: abrir cada plantilla en el panel una vez y confirmar que sigue sin pedir una contraseña y que sus enlaces usan `{{ .ConfirmationURL }}`
* La contraseña se escribe solo en la app, en las páginas de `<app-domain>`. El enlace de recuperación abre Mi cuenta, que solo no pide la contraseña actual en una sesión de recuperación verificada, ver [auth.es.md](auth.es.md)

## Caducidad del enlace y un solo uso: comprobaciones de la persona dueña

* Un solo uso: el enlace lleva un código de un solo uso. Tras el primer uso, o tras abrirlo un escáner de correo, falla con `otp_expired` y la app lo explica con calma, ver [auth.es.md](auth.es.md)
* Caducidad: Supabase, Authentication, Sign In / Providers, Email, "Email OTP Expiration" (el nombre puede variar). Anota el valor actual en [pilot-invitations.es.md](pilot-invitations.es.md), que es el criterio 1 del issue 19
* Equilibrio: una vida corta limita un enlace robado, una larga ayuda con la entrega lenta. El issue 19 decide si se alarga. Esta página no repite esa decisión
* Comprobaciones de la persona dueña
  * [ ] La caducidad tiene el valor decidido en el issue 19 y no supera el máximo que permite Supabase. Comprobar en el panel
  * [ ] Un enlace ya usado no funciona una segunda vez (probarlo una vez con una cuenta de prueba)
  * [ ] La sesión de recuperación dura como máximo una hora en la app (`RECOVERY_WINDOW_SECONDS`)

## Comprobación automática

* `apps/web/src/email-authentication.test.ts` vigila dos cosas
  * El repositorio no tiene archivos de plantilla de correo (cualquier `.html` o `.htm` bajo una carpeta `supabase/`, o una carpeta con nombre de plantillas de correo) ni un `config.toml` de Supabase con secciones de plantillas de correo o SMTP. Así nadie añade una plantilla que pida una contraseña sin revisión
  * Todo archivo de código que da a Supabase un enlace para un correo lo construye con `trustedOrigin()`. La prueba solo lee ese texto. La regla de que solo pasan direcciones `https`, fuera de la máquina local, la cubre `apps/web/src/lib/origin.test.ts`
* No ve el panel. SPF, DKIM, DMARC, las plantillas del panel y la caducidad siguen siendo manuales

## Sin verificar

* SPF, DKIM, DMARC, el estado del dominio en Brevo y el valor real de la caducidad, porque están en paneles que el agente no ve
* La documentación de Brevo, ver arriba
