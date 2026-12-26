# ADR 0044: Límites de intentos por cuenta y por dirección antes de iniciar sesión

English: [0044-attempt-limits-before-sign-in.md](0044-attempt-limits-before-sign-in.md)

* Estado: propuesto

## Resumen

* El inicio de sesión y la recuperación no tenían un límite propio por cuenta, y el contador existente necesita una sesión

## Decisión

* Un contador en la base de datos (migración 0049) con claves hash (HMAC) hechas por el servidor, sin guardar correos ni direcciones. Inicio de sesión: 10 fallos por cuenta y 30 por dirección en 15 minutos. Recuperación: 5 por cuenta y 15 por dirección en una hora. Respuesta igual para cualquier correo, y cierra en falso si falta el secreto `AUTH_THROTTLE_SECRET`
