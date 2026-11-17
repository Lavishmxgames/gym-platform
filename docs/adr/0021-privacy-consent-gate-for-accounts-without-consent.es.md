# ADR 0021: Puerta de consentimiento para cuentas sin consentimiento

English: [0021-privacy-consent-gate-for-accounts-without-consent.md](0021-privacy-consent-gate-for-accounts-without-consent.md)

* Estado: aceptado, fusionado el 2026-11-12 (PR #180)

## Resumen

* Las cuentas creadas desde el panel no pasan por el disparador del registro y quedan sin consentimiento

## Decisión

* Quien tiene sesión y no tiene consentimiento va a `/app/consent`. La función `public.record_privacy_consent` solo actúa sobre `auth.uid()` y solo donde el consentimiento es NULL. La redirección es experiencia, la seguridad la da la base
