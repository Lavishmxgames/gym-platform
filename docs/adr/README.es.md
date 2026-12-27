# Registros de decisiones de arquitectura

English: [README.md](README.md)

## Reglas

* Un archivo por decisión, numerado, nunca se borra
* Para empezar uno nuevo, copia `0000-template.md`
* Valores de estado en el archivo en inglés: `proposed`, `accepted`, `superseded by ADR NNNN`
* En el archivo en español se usan `propuesto`, `aceptado` y `sustituido por ADR NNNN`
* Un ADR nuevo empieza como `proposed`. Al fusionar su PR, el estado pasa a `accepted` con la fecha de la fusión
* Un ADR sustituido se queda en su lugar. Su estado pasa a `superseded by ADR NNNN` y se agrega una línea `Superseded by`. El ADR nuevo agrega una línea `Supersedes`
* Si una decisión cambia solo una parte, no se sustituye. El ADR viejo agrega `Amended by` y el nuevo agrega `Amends`
* Si un ADR cambia una decisión suya con una adenda en el mismo archivo, como el ADR 0029, queda `accepted`, lleva `Amended by` con el nombre de la adenda y no se sustituye
* Las revisiones humanas pendientes, como la de un texto, van en la línea de estado mientras sigan abiertas. Hoy están anotadas en los ADR 0010, 0011, 0012, 0013, 0019, 0020 y 0029
* El archivo en inglés `NNNN-name.md` es la fuente. El archivo `NNNN-name.es.md` lleva solo el estado, un resumen corto y la decisión
* Cada archivo lleva una línea de enlace a su versión en el otro idioma, justo debajo del título
* El estilo sigue `CONTRIBUTING.md`

## Índice

| No. | Título | Estado | English | Español |
|---|---|---|---|---|
| 0001 | Monorepo en lugar de dos repositorios | aceptado | [EN](0001-monorepo.md) | [ES](0001-monorepo.es.md) |
| 0002 | Web primero, móvil después | aceptado | [EN](0002-web-first-mobile-later.md) | [ES](0002-web-first-mobile-later.es.md) |
| 0003 | Fijar next-intl en 4.4.x | sustituido por 0033 | [EN](0003-pin-next-intl-4-4.md) | [ES](0003-pin-next-intl-4-4.es.md) |
| 0004 | Supabase como proveedor de base de datos | aceptado | [EN](0004-supabase-as-database-provider.md) | [ES](0004-supabase-as-database-provider.es.md) |
| 0005 | Drizzle como ORM | aceptado | [EN](0005-drizzle-as-orm.md) | [ES](0005-drizzle-as-orm.es.md) |
| 0006 | Supabase Auth y modelo de roles | aceptado | [EN](0006-supabase-auth-and-role-model.md) | [ES](0006-supabase-auth-and-role-model.es.md) |
| 0007 | Acceso a datos en nombre de una persona con supabase-js | aceptado | [EN](0007-data-access-through-supabase-js.md) | [ES](0007-data-access-through-supabase-js.es.md) |
| 0008 | Content Security Policy con un nonce por petición | aceptado | [EN](0008-content-security-policy-with-nonces.md) | [ES](0008-content-security-policy-with-nonces.es.md) |
| 0009 | Alcance de training y límites en la base de datos | aceptado | [EN](0009-training-scope-and-database-limits.md) | [ES](0009-training-scope-and-database-limits.es.md) |
| 0010 | Los check-ins diarios solo los lee su dueño | aceptado | [EN](0010-daily-check-in-access.md) | [ES](0010-daily-check-in-access.es.md) |
| 0011 | Exportar y borrar la cuenta sin llave de servicio | aceptado | [EN](0011-account-export-and-erasure-without-a-service-key.md) | [ES](0011-account-export-and-erasure-without-a-service-key.es.md) |
| 0012 | Consentimiento de privacidad guardado con el perfil al registrarse | aceptado | [EN](0012-privacy-consent-at-sign-up.md) | [ES](0012-privacy-consent-at-sign-up.es.md) |
| 0013 | Tolerancia digestiva, peso semanal y ventana de días del check-in | aceptado | [EN](0013-checkin-digestive-tolerance-weight-and-day-window.md) | [ES](0013-checkin-digestive-tolerance-weight-and-day-window.es.md) |
| 0014 | Dirección de diseño Piedra y azul rey | aceptado | [EN](0014-design-direction-stone-and-royal-blue.md) | [ES](0014-design-direction-stone-and-royal-blue.es.md) |
| 0015 | Un programa activo por persona | aceptado | [EN](0015-one-active-program-per-person.md) | [ES](0015-one-active-program-per-person.es.md) |
| 0016 | Formato JSON canónico para importar una rutina | aceptado | [EN](0016-canonical-routine-import-format.md) | [ES](0016-canonical-routine-import-format.es.md) |
| 0017 | Preferencia para ocultar el peso y texto libre en la copia del entrenamiento terminado | aceptado | [EN](0017-hide-weight-preference-and-finished-workout-text.md) | [ES](0017-hide-weight-preference-and-finished-workout-text.es.md) |
| 0018 | Formato markdown para importar una rutina | aceptado | [EN](0018-markdown-routine-format.md) | [ES](0018-markdown-routine-format.es.md) |
| 0019 | Menú de avatar en la barra superior y una sola página Mi cuenta | aceptado | [EN](0019-account-menu-and-one-account-page.md) | [ES](0019-account-menu-and-one-account-page.es.md) |
| 0020 | Piloto por invitación y CAPTCHA Turnstile opcional | aceptado | [EN](0020-invite-only-pilot-and-optional-turnstile-captcha.md) | [ES](0020-invite-only-pilot-and-optional-turnstile-captcha.es.md) |
| 0021 | Puerta de consentimiento para cuentas sin consentimiento | aceptado | [EN](0021-privacy-consent-gate-for-accounts-without-consent.md) | [ES](0021-privacy-consent-gate-for-accounts-without-consent.es.md) |
| 0022 | Grupos de ejercicios hechos seguidos (biseries) | aceptado | [EN](0022-exercise-groups-supersets.md) | [ES](0022-exercise-groups-supersets.es.md) |
| 0023 | Borrado y unión atómicos de un ejercicio propio | aceptado | [EN](0023-atomic-delete-and-merge-of-own-exercises.md) | [ES](0023-atomic-delete-and-merge-of-own-exercises.es.md) |
| 0024 | Entrenamientos terminados de solo lectura en la base, y la copia guarda el resto | aceptado | [EN](0024-finished-workouts-read-only-in-the-database.md) | [ES](0024-finished-workouts-read-only-in-the-database.es.md) |
| 0025 | Zonas horarias del perfil validadas en la base y una sola función para la ventana del check-in | aceptado | [EN](0025-profile-time-zones-and-check-in-window-in-the-database.md) | [ES](0025-profile-time-zones-and-check-in-window-in-the-database.es.md) |
| 0026 | Selector de barra: total en la barra o solo discos | aceptado | [EN](0026-bar-selector-total-or-plates-only.md) | [ES](0026-bar-selector-total-or-plates-only.es.md) |
| 0027 | Pruebas de extremo a extremo contra el proyecto compartido QAE, solo en local | aceptado | [EN](0027-e2e-tests-against-shared-qae-local-only.md) | [ES](0027-e2e-tests-against-shared-qae-local-only.es.md) |
| 0028 | Medida y regla de carga por defecto de cada ejercicio | aceptado | [EN](0028-exercise-default-measure-and-load-rule.md) | [ES](0028-exercise-default-measure-and-load-rule.es.md) |
| 0029 | Reglas de seguridad y de lenguaje de la nutrición | aceptado | [EN](0029-nutrition-safety-and-language-rules.md) | [ES](0029-nutrition-safety-and-language-rules.es.md) |
| 0030 | Forma de los datos de nutrición, unidades y formato de importación | aceptado | [EN](0030-nutrition-data-shape.md) | [ES](0030-nutrition-data-shape.es.md) |
| 0031 | Respaldos locales cifrados en lugar del plan Pro | aceptado | [EN](0031-local-encrypted-backups-instead-of-pro-plan.md) | [ES](0031-local-encrypted-backups-instead-of-pro-plan.es.md) |
| 0032 | Cerrar sesión en todos los dispositivos, y cierre local por defecto | aceptado | [EN](0032-sign-out-on-all-devices.md) | [ES](0032-sign-out-on-all-devices.es.md) |
| 0033 | Política de dependencias | aceptado | [EN](0033-dependency-policy.md) | [ES](0033-dependency-policy.es.md) |
| 0034 | Un programa puede empezar más atrás mientras hoy siga dentro de él | aceptado | [EN](0034-program-start-window-follows-weeks.md) | [ES](0034-program-start-window-follows-weeks.es.md) |
| 0035 | Una sesión pasada se registra con su fecha, con límites en la base de datos | aceptado | [EN](0035-log-a-past-session-with-its-date.md) | [ES](0035-log-a-past-session-with-its-date.es.md) |
| 0036 | El estado y las fechas de un programa solo cambian por funciones | aceptado | [EN](0036-program-status-only-through-functions.md) | [ES](0036-program-status-only-through-functions.es.md) |
| 0037 | Seguimiento opcional del ciclo con datos solo de la persona y permisos al entrenador por campo | aceptado | [EN](0037-cycle-tracking.md) | [ES](0037-cycle-tracking.es.md) |
| 0038 | Fases, tandas y carriles | aceptado | [EN](0038-phases-batches-and-lanes.md) | [ES](0038-phases-batches-and-lanes.es.md) |
| 0039 | Los buckets de almacenamiento son privados por defecto | aceptado | [EN](0039-storage-buckets-private-by-default.md) | [ES](0039-storage-buckets-private-by-default.es.md) |
| 0040 | Aviso de dispositivo nuevo, propuesta y por qué aún no se construye | aceptado | [EN](0040-new-device-notice.md) | [ES](0040-new-device-notice.es.md) |
| 0041 | Segundo factor TOTP para coach y administración, obligatorio para los dos roles y opcional para quien entrena | aceptado | [EN](0041-totp-second-factor-for-coach-and-admin.md) | [ES](0041-totp-second-factor-for-coach-and-admin.es.md) |
| 0042 | Registro de borrados para restauraciones, qué conservamos tras un borrado | propuesto | [EN](0042-erasure-log-for-restores.md) | [ES](0042-erasure-log-for-restores.es.md) |
| 0043 | Reglas para funciones de IA y para texto no confiable, propuesta | propuesto | [EN](0043-rules-for-ai-features-and-untrusted-text.md) | [ES](0043-rules-for-ai-features-and-untrusted-text.es.md) |
| 0044 | Límites de intentos por cuenta y por dirección antes de iniciar sesión | propuesto | [EN](0044-attempt-limits-before-sign-in.md) | [ES](0044-attempt-limits-before-sign-in.es.md) |
| 0045 | No forzar la seguridad por filas en las tablas | aceptado | [EN](0045-do-not-force-row-level-security.md) | [ES](0045-do-not-force-row-level-security.es.md) |
| 0046 | Límite de frecuencia de las escrituras, aplicado en la base de datos | propuesto | [EN](0046-write-rate-limit-in-the-database.md) | [ES](0046-write-rate-limit-in-the-database.es.md) |
| 0047 | Frecuencia de rotación de claves y sin claves secretas de API en Supabase | aceptado | [EN](0047-key-rotation-and-no-secret-api-keys.md) | [ES](0047-key-rotation-and-no-secret-api-keys.es.md) |
| 0048 | Triaje de vulnerabilidades, plazos objetivo y pruebas de regresión | aceptado | [EN](0048-vulnerability-triage-and-regression-tests.md) | [ES](0048-vulnerability-triage-and-regression-tests.es.md) |
| 0049 | TLS verificado en toda conexión a la base de datos | aceptado | [EN](0049-verified-tls-for-every-connection.md) | [ES](0049-verified-tls-for-every-connection.es.md) |
| 0050 | Series aeróbicas largas, distancia y tiempo | propuesto | [EN](0050-long-aerobic-sets.md) | [ES](0050-long-aerobic-sets.es.md) |
