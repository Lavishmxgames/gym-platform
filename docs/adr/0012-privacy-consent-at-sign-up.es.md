# ADR 0012: Consentimiento de privacidad guardado con el perfil al registrarse

English: [0012-privacy-consent-at-sign-up.md](0012-privacy-consent-at-sign-up.md)

* Estado: aceptado, fusionado el 2026-11-07 (PR #108). La revisión del aviso por una persona con conocimiento legal sigue abierta, ver `docs/security.md`

## Resumen

* Los datos de salud son una categoría especial y hace falta un aviso publicado y un consentimiento explícito, con marcos de México (LFPDPPP) y la Unión Europea (RGPD)

## Decisión

* El consentimiento se guarda en `profiles.privacy_consent_at` y `profiles.privacy_notice_version`, que solo llena el disparador del registro. La API no puede escribirlas
