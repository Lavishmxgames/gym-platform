# ADR 0040: Aviso de dispositivo nuevo, propuesta y por qué aún no se construye

English: [0040-new-device-notice.md](0040-new-device-notice.md)

* Estado: aceptado por la persona dueña el 2026-12-26. Se aprueba la opción B. La mitad de la base de datos está construida en la migración 0053 (issue 123), a la espera de que la persona dueña la ensaye y la aplique. La mitad del correo espera la decisión del remitente (issue 142)

## Resumen

* Supabase guarda agente de usuario e IP por sesión, pero la app no tiene clave secreta ni envío de correo propio, y no existe tabla de dispositivos

## Decisión

* Propuesta: tabla `known_devices` con un hash con sal de la familia del navegador, función `security definer` y un correo limitado a uno por hora, sin IP, sin lugar y sin datos de salud. Se construye en un issue aparte porque necesita una clave nueva, una migración revisada por el propietario y una plantilla
