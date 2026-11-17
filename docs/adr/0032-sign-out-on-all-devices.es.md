# ADR 0032: Cerrar sesión en todos los dispositivos, y cierre local por defecto

English: [0032-sign-out-on-all-devices.md](0032-sign-out-on-all-devices.md)

* Estado: aceptado, fusionado el 2026-11-16 (PR #233)

## Resumen

* El valor por defecto de `signOut()` en supabase-js 2.118.0 es `global`, así que el botón Cerrar sesión ya cerraba todos los dispositivos sin decirlo

## Decisión

* Mi cuenta tiene un botón que llama `auth.signOut({ scope: "global" })` sin pedir contraseña. El botón del menú usa `scope: "local"` de forma explícita. Un access token ya emitido vale hasta que venza
