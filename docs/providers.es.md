English: [providers.md](providers.md)

# Proveedores, regiones y garantías

* Issue 70. Primera pasada de investigación leída el 2026-12-26
* Nada de esto está aprobado por una persona abogada. Todo lo marcado LEGAL espera a una persona abogada
* Nada de esto es asesoría legal. Es un archivo de trabajo para preparar la revisión legal
* Vercel, Supabase y Cloudflare se leyeron con un lector web que devuelve resúmenes. Es un resumen de herramienta, no una cita literal. Brevo se leyó del texto oficial de su página
* No se pudo abrir EUR-Lex. No se revisaron los paneles, los contratos ni los planes reales
* Cómo leerlo: una afirmación es un hecho leído en la fuente indicada, salvo que la línea diga Interpretación. Las fuentes de Vercel, Supabase y Cloudflare son resúmenes de herramienta
* Los números de artículos del RGPD los debe confirmar la persona revisora legal, porque no se abrió EUR-Lex
* Relacionado: [security.md](security.md), [breach-response.md](breach-response.md), [environments.md](environments.md)

## Vercel

* Entidad: Vercel Inc., sociedad de Delaware, Covina, California
* Tratamiento: las funciones corren en `fra1` (Fráncfort), fijado en `apps/web/vercel.json`. La CDN tiene 126 puntos de presencia en 51 países
* En una caída regional, el tráfico se redirige a la región más cercana de una lista que incluye otras regiones (`fra1` pasa a `bru1`, `cdg1`, `lhr1` y siguientes, hasta `iad1`). El failover automático de funciones es solo Enterprise
* DPA (hecho, resumen de herramienta): Vercel Data Processing Addendum, última actualización declarada 2026-03-17. Forma parte de los Términos por referencia (sección 11.1) y se acepta al aceptar el acuerdo. No se firma aparte
* Hecho, resumen de herramienta: el DPA dice que aplica a clientes Enterprise y Pro y no menciona Hobby. Los Términos limitan Hobby a uso personal o no comercial (sección 4). El plan del equipo no está registrado en el repo ([traffic-floods.md](traffic-floods.md))
* Interpretación, LEGAL: la gravedad es alta si el plan es Hobby
* Herramienta de transferencia (hecho, resumen de herramienta): cláusulas contractuales tipo (SCC) 2021/914, módulos 1, 2 o 3 según el rol, ley irlandesa, más el anexo del Reino Unido. El DPA no menciona el Marco de Privacidad de Datos UE-EE. UU. (DPF). El trust center lista el DPF, el DPF Suiza-EE. UU. y la extensión del Reino Unido como cumplimiento. No se leyó la certificación
* Subencargados: lista en el trust center. Nombres leídos: Honeycomb, Datadog, Microsoft, Google, AWS. No se leyeron ubicaciones
* Cómo recibir avisos: escribir a privacy@vercel.com para suscribirse. El plazo para objetar es de 5 días naturales y el único remedio es terminar el contrato
* Aviso de brecha (DPA 8.3): sin demora indebida tras confirmar el incidente. Sin límite en horas
* Fuentes, leídas el 2026-12-26:
  * https://vercel.com/legal/dpa
  * https://vercel.com/legal/terms
  * https://vercel.com/docs/regions
  * https://security.vercel.com/

## Supabase

* Entidad: por defecto Supabase Pte. Ltd., Singapur. Por AWS Marketplace, Supabase, Inc. (Delaware). Ley aplicable California, arbitraje ICC
* LEGAL: no se verificó una decisión de adecuación de la UE para Singapur
* Tratamiento: el DPA dice que la base principal y sus respaldos se guardan en la región que elige el cliente (6.1). Los registros, la telemetría y los datos de soporte pueden tratarse en otro lugar
* Región: Fráncfort, declarada por la persona dueña el 2026-12-24 ([environments.md](environments.md))
* DPA (hecho, resumen de herramienta): se acepta al aceptar el acuerdo, sin firma aparte. La aceptación tiene el mismo efecto que firmar las SCC
* El plan es Free ([environments.md](environments.md)). No se verificó que el DPA aplique a todos los planes. LEGAL, y la persona dueña lo revisa en el panel
* Contexto: el texto del DPA leído no tenía un límite por plan, solo condiciones de funciones. Eso no prueba que el plan Free esté cubierto
* Herramienta de transferencia (hecho, resumen de herramienta): SCC 2021/914 módulo 2 y módulo 3, ley y tribunales de Irlanda, más anexos del Reino Unido y Suiza. No se menciona el DPF
* Subencargados: lista pública con formulario de suscripción por correo. 30 días de aviso, 5 días para objetar. Los nombres están en un PDF que no se pudo leer
* Aviso de brecha (DPA 10.1): sin demora indebida y, si es factible, dentro de 48 horas tras confirmar el incidente. Contacto de privacidad en el DPA: privacy@supabase.io
* Fuentes, leídas el 2026-12-26:
  * https://supabase.com/terms
  * https://supabase.com/legal/customer-resources/data-processing-addendum
  * https://supabase.com/legal/customer-resources/subprocessor-list

## Cloudflare (Turnstile)

* Entidad: Cloudflare, Inc., San Francisco, EE. UU.
* Tratamiento: no se publica una región para Turnstile. No verificado
* Roles: encargado cuando protege el sitio del cliente, responsable cuando mejora la detección de bots, por interés legítimo. Señales: IP, huella TLS, User-Agent, sitekey, origen. No indica plazo de conservación ni transferencias. La página no muestra versión ni fecha
* DPA (hecho, resumen de herramienta): DPA de cliente v6.4, vigente desde 2026-04-03 según lo leído. Se acepta con el acuerdo principal. No se verificó que cubra el uso gratuito de Turnstile. LEGAL
* Herramienta de transferencia (hecho, resumen de herramienta): SCC (módulos 2 y 3, más anexos del Reino Unido y Suiza) para transferencias restringidas. Las transferencias bajo el DPF no son restringidas, y si la certificación caduca se aplican las SCC. Certificado en el sistema Global CBPR/PRP
* Subencargados: página pública. El DPA exige añadirlos con 30 días de antelación, con 10 días para objetar. No se encontró un método de suscripción
* Aviso de brecha: sin demora indebida. Sin límite en horas
* Fuentes, leídas el 2026-12-26:
  * https://www.cloudflare.com/cloudflare-customer-dpa/
  * https://www.cloudflare.com/turnstile-privacy-policy/
  * https://www.cloudflare.com/gdpr/subprocessors/

## Brevo (correo)

* Entidad: SAS francesa, registro mercantil de París 498 019 298, rue Salneuve 75017 París (Términos, cláusula 1.1)
* La entidad que firma depende del país de la cuenta. EE. UU., Canadá y México firman con Brevo Inc. (Delaware, oficina de Austin). Alemania, Suiza y Austria firman con Brevo GmbH (Berlín). Indicado en la investigación, no reverificado (la página necesita JavaScript)
* LEGAL: si la cuenta de la persona dueña está en México, el contrato puede ser con Brevo Inc. Confirmar en los datos de facturación y legales de la cuenta
* Tratamiento (DPA Anexo 2): OVH (Francia, servidores en Francia) y Google Cloud (Francia, servidores en Bélgica). Cloudflare como CDN y WAF (EE. UU. y UE). Soporte con Zendesk (EE. UU. y UE). Afiliadas con acceso de soporte: Brevo Inc. (EE. UU.), Brevo CRM Solutions Limited (India), Yodel GmbH (Austria)
* No hay selector de región ni lista publicada de IP de envío con países. Desde dónde salen físicamente los correos transaccionales: no verificado. Revisar el panel y preguntar a soporte
* DPA: Apéndice 3 de los Términos, aceptado en línea con los Términos, sin firma aparte. No se encontró un PDF separado. Brevo es el encargado y nosotros somos el responsable. La persona dueña guarda una copia con fecha
* Herramienta de transferencia (DPA cláusula 9 y Anexo 2): SCC y medidas suplementarias. Puede apoyarse en el DPF mientras sea válido. La política de privacidad (https://www.brevo.com/legal/privacypolicy/) dice que Brevo Inc. está certificada en el DPF. No se encontró un anexo de SCC firmable ni detalle de módulos
* LEGAL: ¿es suficiente como garantía del artículo 46 del RGPD (número de artículo por confirmar por la persona revisora legal)?
* Subencargados: lista en el Anexo 2 del DPA, sin página aparte. Antes de autorizar uno nuevo, Brevo avisa por correo o en la cuenta. Hay 30 días para objetar y terminar (DPA 7.3). No se vio RSS
* Aviso de brecha (DPA 5.7): sin demora indebida, al correo registrado o en la cuenta, con el contenido mínimo del artículo 33(3) (por confirmar por la persona revisora legal). Sin límite en horas
* DPA 4.4: el cliente se compromete a no subir listas con datos sensibles del artículo 9 (por confirmar por la persona revisora legal)
* Nuestros correos de Supabase Auth llevan una dirección y un enlace, sin datos de salud ([security.md](security.md), [auth.md](auth.md)). Las plantillas viven en el panel de Supabase, no en el repo. No verificado en el panel
* LEGAL: una dirección de correo ligada a una app de salud podría ser una inferencia sensible. ¿Choca con la 4.4?
* Brevo también actúa como responsable para sus propios fines, según su política de privacidad (https://www.brevo.com/legal/privacypolicy/). El seguimiento anónimo de clics ya está en el aviso (`share3`)
* Fuentes, leídas el 2026-12-26:
  * https://www.brevo.com/legal/termsofuse/ (versión de los términos 1 oct 2025)
  * https://www.brevo.com/legal/privacypolicy/

## Marco de Privacidad de Datos UE-EE. UU. (DPF)

* Decisión de adecuación de la Comisión del 10 de julio de 2023, Decisión de Ejecución (UE) 2023/1795
* Fuente, leída el 2026-12-26: https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/eu-us-data-transfers_en. No se abrió la decisión en EUR-Lex
* Solo resumen de búsqueda: el Tribunal General desestimó Latombe (T-553/23) el 3 de septiembre de 2025
* Solo resumen de búsqueda: un recurso ante el Tribunal de Justicia, C-703/25 P, se publicó en DO C/2025/6610 el 22 de diciembre de 2025. No se encontró sentencia. Confirmar en curia.europa.eu

## Flujo de datos por proveedor

* Basado solo en lo que ya dicen los documentos del repositorio. No revisado en los paneles

| Proveedor | Qué trata |
| --- | --- |
| Supabase | Guarda todos los datos de la app, incluidos los de salud, y gestiona el acceso |
| Vercel | Procesa las peticiones en tránsito, en las funciones y la CDN |
| Brevo | Solo la dirección de correo y el enlace de los correos de Supabase Auth, sin datos de salud |
| Cloudflare Turnstile | Señales técnicas: dirección IP, datos del navegador y sistema, datos de la conexión, dirección del sitio |

## Qué dice el aviso hoy

* `share1`: lista los proveedores que hacen funcionar el servicio: Vercel para el alojamiento, Supabase para base de datos y acceso, el proveedor de correo (un marcador, hoy Brevo) y Cloudflare para la verificación contra programas automáticos
* `share2`: los proveedores tratan los datos por encargo nuestro, salvo Cloudflare. Base de datos en Fráncfort, Alemania, y funciones de Vercel en Fráncfort, Alemania
* `share3`: el proveedor de correo registra los clics en enlaces y puede registrar aperturas, con su opción de seguimiento anónimo
* `share4` y `share5`: Cloudflare Turnstile recibe datos técnicos. Los usa por encargo nuestro y también por su cuenta para mejorar la verificación
* `outside2` y `outside4`: los correos ya enviados quedan en el proveedor de correo con su retención. Cloudflare conserva lo que recibe según sus propias reglas
* `mx6`: transferencias solo a los proveedores nombrados, que actúan por encargo nuestro, salvo Cloudflare
* `eu7`: Vercel, Supabase y Cloudflare tienen sede fuera de la Unión Europea. Base de datos y funciones están en Alemania. La CDN puede responder desde otros países. La región del proveedor de correo y las garantías de cada proveedor siguen en revisión legal

## Brechas de redacción en el aviso

* Este documento no cambia el texto del aviso (`eu7` y los demás) ni `PRIVACY_NOTICE_VERSION`. La redacción es LEGAL y subir la versión tiene consecuencias de reconsentimiento
* Son cambios propuestos que esperan a la persona abogada. El issue 70 sigue abierto
* Claves implicadas: `eu7`, `share1` a `share5`, `outside2`, `outside4`, `mx6`. Versión del aviso en el código: 2026-12-26 (`packages/shared/src/privacy.ts`)

Cambios propuestos:

* `eu7` deja al proveedor de correo fuera de la lista de empresas fuera de la Unión Europea. Brevo SAS es francesa, pero sus subencargados y afiliadas incluyen EE. UU. e India. La región del correo podría describirse como infraestructura en Francia y Bélgica, con transferencias a EE. UU. e India por soporte y subservicios. LEGAL, y la persona dueña confirma en el panel
* `eu7` dice que las garantías están en revisión. Se pueden nombrar: SCC en los cuatro proveedores, más el DPF para Brevo y Cloudflare. Los DPA de Vercel y Supabase no lo mencionan. La redacción final es LEGAL
* Matiz de Fráncfort: `share2` dice que las funciones corren en Fráncfort, Alemania, y `eu7` dice Alemania. `eu7` ya dice que la CDN puede responder desde otros países. No dice que en una caída regional el tráfico puede ir a otra región
* `share2` y `mx6` dicen que los proveedores tratan datos por nuestra cuenta, con Cloudflare como excepción. Si el plan de Vercel es Hobby, según su texto no aplica ningún DPA. Si el DPA de Supabase no cubre Free, igual. Interpretación: gravedad alta hasta que la persona dueña revise los planes
* El aviso no dice que Brevo también actúa como responsable para sus propios fines. Cloudflare está cubierta (`share4` y `share5`). Brevo solo en el seguimiento anónimo de clics (`share3`)
* `eu7` nombra a Vercel, Supabase y Cloudflare como empresas con sede fuera de la Unión Europea y no nombra al proveedor de correo
* Si `eu7` cambia, `PRIVACY_NOTICE_VERSION` debe subir y la persona abogada decide si las cinco personas piloto confirman de nuevo. No se sabe si se les informó de la versión actual

## Pasos de la persona dueña por panel

Brevo:

* [ ] Ver la entidad contratante y el país de la cuenta
* [ ] Guardar una copia con fecha de los Términos y del DPA (Apéndice 3)
* [ ] Suscribirse a los avisos de subencargados si se ofrece
* [ ] Encontrar el contacto de seguridad ([breach-response.md](breach-response.md))
* [ ] Revisar los registros de envío para ver desde dónde salen los correos

Vercel:

* [ ] Anotar el plan del equipo (Hobby, Pro o Enterprise)
* [ ] Guardar una copia con fecha del DPA
* [ ] Escribir a privacy@vercel.com para suscribirse a los subencargados
* [ ] Confirmar `fra1` en el proyecto
* [ ] Anotar si aplica el failover

Supabase:

* [ ] Aceptar o descargar el DPA desde el panel si se ofrece
* [ ] Guardar una copia con fecha
* [ ] Suscribirse a la lista de subencargados
* [ ] Confirmar que el plan Free está cubierto
* [ ] Confirmar la región `eu-central-1` (declarada el 2026-12-24)

Cloudflare:

* [ ] Confirmar qué contrato cubre Turnstile (plan y términos)
* [ ] Guardar copias con fecha del DPA v6.4 y de la política de Turnstile
* [ ] Suscribirse a los subencargados

## Preguntas para la persona abogada, por riesgo

* ¿Vercel Hobby y Supabase Free están cubiertos por un DPA válido del artículo 28 del RGPD (número por confirmar por la persona revisora legal) para esta app, y aplica la regla de uso no comercial de Hobby?
* ¿La aceptación en línea de los términos cuenta como DPA y como SCC firmadas, o hay que firmar o adjuntar algo?
* ¿Nos apoyamos en el DPF para Brevo y Cloudflare? Con C-703/25 P pendiente, ¿el aviso debe decir primero SCC y el DPF como apoyo?
* Cláusula 4.4 de Brevo sobre datos sensibles: ¿afecta a los correos de una app de salud?
* ¿Qué entidad firma con Brevo según el país de la cuenta, y cambia si la persona dueña está en México?
* ¿Hace falta una evaluación de impacto de la transferencia para Singapur, EE. UU. e India entre los subencargados?
* Cómo redactar `eu7`, el rol de responsable propio de Cloudflare y de Brevo. ¿Pedimos reconfirmación al subir la versión?
* ¿Los plazos de brecha de los proveedores (48 horas en Supabase, sin demora indebida en los otros tres) permiten cumplir las 72 horas del artículo 33 del RGPD (por confirmar por la persona revisora legal) en nuestro plan?
* México (LFPDPPP): qué garantías aplican a las transferencias a encargados y a EE. UU. No investigado

## No verificado

* Paneles y contratos de los proveedores, copias firmadas y los planes reales
* Notion, políticas RLS y código de IA
* EUR-Lex y la decisión 2023/1795 completa
* El sitio del Tribunal de Justicia
* La página de ubicación de Turnstile
* El PDF de subencargados de Supabase
* La lista oficial del DPF
* Si las personas piloto fueron informadas de la versión actual del aviso
* El proveedor de IA queda fuera del alcance de este documento
* Retención y borrado en cada proveedor, incluidos los respaldos y el fin del contrato
* Evidencia de aceptación: fecha y quién aceptó cada DPA
* El acceso remoto desde Singapur como posible transferencia
* La EIPD del artículo 35 y el artículo 9 (números por confirmar por la persona revisora legal)
* Los registros de actividades de tratamiento
* La base de la LFPDPPP de México
* Las plantillas de correo de Supabase Auth en el panel
* Desde dónde salen físicamente los correos transaccionales de Brevo

## Registro de revisión

* Nada está aprobado por una persona abogada. La tabla queda vacía hasta que haya una revisión

| Revisor | Fecha | Decisión |
| --- | --- | --- |
|  |  |  |
