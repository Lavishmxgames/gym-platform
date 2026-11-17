# ADR 0020: Piloto por invitación y CAPTCHA Turnstile opcional

English: [0020-invite-only-pilot-and-optional-turnstile-captcha.md](0020-invite-only-pilot-and-optional-turnstile-captcha.md)

* Estado: aceptado, fusionado el 2026-11-12 (PR #174). Enmienda el ADR 0008. Los pasos manuales están en `docs/pilot-invitations.md` y el repositorio no muestra si ya se hicieron

## Resumen

* El piloto es de cinco personas y no debe permitir registros abiertos

## Decisión

* El registro se cierra en Supabase y el dueño crea las cuentas desde el panel. Turnstile solo aparece con `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, y primero se despliega la llave pública y después se activa el CAPTCHA en Supabase
