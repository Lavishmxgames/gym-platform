# ADR 0006: Supabase Auth y modelo de roles

English: [0006-supabase-auth-and-role-model.md](0006-supabase-auth-and-role-model.md)

* Estado: aceptado, fusionado el 2026-11-03 (PR #22)

## Resumen

* Los datos de salud son sensibles y deben ser privados por defecto

## Decisión

* Supabase Auth con `@supabase/ssr`. El rol (user, coach, admin) se guarda en `profiles.role` y el acceso se aplica con seguridad por fila. Un entrenador solo ve lo que la persona le concede, por ámbito y de forma revocable, y el admin no lee datos de salud
