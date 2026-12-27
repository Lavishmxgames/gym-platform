English: [README.md](README.md)

# Índice de la documentación

* Cada documento se escribe en inglés, en `NAME.md`
* Su versión en español es `NAME.es.md`, al lado. Las reglas están en [CONTRIBUTING.es.md](../CONTRIBUTING.es.md)
* Los ADR tienen una versión corta en español con el estado, un resumen y la decisión
* Revisa los pares con `node scripts/check-docs-pairs.mjs`

## Estado de los pares

* Hecho: la versión en español existe
* En curso: la versión en español todavía no está escrita
* Exento: son datos o una plantilla, no necesitan versión par

## Guías

* [architecture.md](architecture.md): Visión de la arquitectura. Versión en español: Hecho
* [setup.md](setup.md): Guía de arranque. Versión en español: Hecho
* [environments.md](environments.md): Entornos y variables. Versión en español: Hecho
* [migrations.md](migrations.md): Procedimiento de migraciones. Versión en español: Hecho
* [runbooks.md](runbooks.md): Guías operativas. Versión en español: Hecho
* [security.md](security.md): Base de seguridad. Versión en español: Hecho
* [image-credits.md](image-credits.md): Origen y licencia de las fotos de la página de inicio. Versión en español: Hecho
* [providers.md](providers.md): Proveedores, regiones y garantías, archivo de trabajo para la revisión legal. Versión en español: Hecho
* [emotes.md](emotes.md): Guía, lista de licencia y reglas de uso del conjunto de emotes. Versión en español: Hecho
* [cookie-theft.md](cookie-theft.md): Revisión del robo de cookies, orígenes de terceros y preparación de la CSP. Versión en español: Hecho
* [backend-attacks.md](backend-attacks.md): Inventario de acciones y rutas, ataques directos. Versión en español: Hecho
* [bots-abuse.md](bots-abuse.md): Abuso por bots, límites de intentos, revisión del CAPTCHA, lista del propietario. Versión en español: Hecho
* [write-limits.md](write-limits.md): Límite de frecuencia de las escrituras en la base de datos, grupos y límites, lista del propietario. Versión en español: Hecho
* [session-security.md](session-security.md): Cookies de sesión, duración, alcances de cierre, cambio de contraseña y correo. Versión en español: Hecho
* [auth.md](auth.md): Autenticación. Versión en español: Hecho
* [mfa.md](mfa.md): Segundo factor (TOTP) para coach y administración, qué exige la base de datos, guía para un factor perdido. Versión en español: Hecho
* [passwords.md](passwords.md): Política de contraseñas, revisión y lista del panel de Supabase. Versión en español: Hecho
* [admin-access.md](admin-access.md): Acceso de administración, único camino para asignar roles, guardia de contraseñas por defecto e inventario de paneles. Versión en español: Hecho
* [email-authentication.md](email-authentication.md): Autenticación del correo (SPF, DKIM, DMARC), reglas de enlaces y defensa contra correos falsos. Versión en español: Hecho
* [threat-notes.md](threat-notes.md): Notas de amenazas. Versión en español: Hecho
* [SECURITY.md](../SECURITY.md): Cómo reportar una vulnerabilidad. Versión en español: Hecho
* [vulnerability-triage.md](vulnerability-triage.md): Triaje de vulnerabilidades, plazos y plantilla de aviso. Versión en español: Hecho
* [secrets-inventory.md](secrets-inventory.md): Inventario de secretos, rotación y respuesta ante exposición. Versión en español: Hecho
* [traffic-floods.md](traffic-floods.md): Plan ante inundaciones de tráfico, límites de proveedores, alertas y respuesta. Versión en español: Hecho
* [supply-chain-and-installers.md](supply-chain-and-installers.md): Archivos que recibe la app, scripts e instaladores, medidas de integridad. Versión en español: Hecho
* [supply-chain.md](supply-chain.md): Controles de la cadena de suministro del ADR 0033, cómo se prueba cada uno, acciones permitidas, dependencias a vigilar, lista para el dueño. Versión en español: Hecho
* [backdoors.md](backdoors.md): Auditoría de puertas traseras, roles y funciones con privilegios con dueño y motivo, depuración y accesos ocultos, lista para el dueño. Versión en español: Hecho
* [catalog-audit.md](catalog-audit.md): Auditoría de solo lectura del catálogo real, cómo la ejecuta y la informa la persona dueña. Versión en español: Hecho
* [zero-day-response.md](zero-day-response.md): Respuesta ante día cero, interruptores, superficie mínima y mínimo de Node. Versión en español: Hecho
* [backups.md](backups.md): Respaldos locales cifrados. Versión en español: Hecho
* [breach-response.md](breach-response.md): Respuesta a una brecha, quién decide, a quién se avisa y cuándo. Versión en español: Hecho
* [ransomware.md](ransomware.md): Preparación ante ransomware, copias 3 2 1, lista de cuentas, plan de recuperación y simulacro. Versión en español: Hecho
* [prompt-injection.md](prompt-injection.md): Revisión de inyección de prompts, hallazgos, reglas obligatorias para cualquier función de IA, corpus de pruebas y lista para el dueño. Versión en español: Hecho
* [e2e.md](e2e.md): Pruebas de extremo a extremo. Versión en español: Hecho
* [agents-and-review.md](agents-and-review.md): Agentes, roles y revisión independiente. Versión en español: Hecho
* [work-batches.md](work-batches.md): Trabajo por tandas y la regla para los issues nuevos. Versión en español: Hecho
* [accessibility.md](accessibility.md): Accesibilidad. Versión en español: Hecho
* [pwa.md](pwa.md): App instalable (PWA). Versión en español: Hecho
* [design-tokens.md](design-tokens.md): Tokens de diseño. Versión en español: Hecho
* [i18n.md](i18n.md): Internacionalización. Versión en español: Hecho
* [glossary.md](glossary.md): Glosario. Versión en español: Hecho

## Funciones

* [data-model.md](data-model.md): Modelo de datos y seguridad por fila. Versión en español: Hecho
* [account-export-erasure.md](account-export-erasure.md): Exportar y borrar la cuenta, y auditoría de roles. Versión en español: Hecho
* [pilot-invitations.md](pilot-invitations.md): Invitaciones del piloto y CAPTCHA. Versión en español: Hecho
* [check-in.md](check-in.md): Check-in diario. Versión en español: Hecho
* [exercise-catalog.md](exercise-catalog.md): Catálogo de ejercicios. Versión en español: Hecho
* [exercise-catalog-gaps.md](exercise-catalog-gaps.md): Huecos del catálogo de ejercicios. Versión en español: Hecho
* [exercise-library.md](exercise-library.md): Biblioteca de ejercicios. Versión en español: Hecho
* [exercise-history.md](exercise-history.md): Historial por ejercicio y gráficos de progreso. Versión en español: Hecho
* [one-rep-max.md](one-rep-max.md): Una repetición máxima y cargas en porcentaje. Versión en español: Hecho
* [programs.md](programs.md): Programas de entrenamiento. Versión en español: Hecho
* [workout-log.md](workout-log.md): Registro de entrenamientos. Versión en español: Hecho
* [nutrition.md](nutrition.md): Nutrición. Versión en español: Hecho
* [evidence-photo-food-estimate.md](evidence-photo-food-estimate.md): Evidencia sobre estimar comida a partir de una foto. Versión en español: Hecho
* [training-evidence.md](training-evidence.md): Evidencia de entrenamiento de fuerza y aeróbico. Versión en español: Hecho
* [nutrition-evidence.md](nutrition-evidence.md): Evidencia sobre nutrición alrededor del entrenamiento. Versión en español: Hecho
* [nutrition-copy-review.md](nutrition-copy-review.md): Revisión de textos de nutrición para la persona con conocimiento de salud. Versión en español: Hecho
* [nutrition-design-note.md](nutrition-design-note.md): Nota de diseño de nutrición y auditoría de criterios de las issues 209 y 210. Versión en español: Hecho
* [nutrition-reviewer-brief.md](nutrition-reviewer-brief.md): Guía breve para la persona revisora de salud de nutrición. Versión en español: Hecho
* [release-switch.md](release-switch.md): Interruptor de lanzamiento de la nutrición. Versión en español: Hecho

## Decisiones

* [adr/README.md](adr/README.md): Índice de los ADR 0001 a 0032. Versión en español: En curso
* adr/0001 a adr/0032: Una decisión por archivo, listadas en el índice de ADR. Versión en español: En curso
* [adr/0000-template.md](adr/0000-template.md): Plantilla para ADR nuevos. Versión en español: Exento

## Ejemplos

* [examples/README.md](examples/README.md): Ejemplos de importación de rutinas, programas y nutrición. Versión en español: Exento
* `examples/*.json`, `examples/*.md`: Los archivos de ejemplo. Versión en español: Exento
