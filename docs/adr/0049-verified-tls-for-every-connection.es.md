# ADR 0049: TLS verificado en toda conexión a la base de datos

English: [0049-verified-tls-for-every-connection.md](0049-verified-tls-for-every-connection.md)

* Estado: aceptado

## Resumen

* Las conexiones salen de una laptop por cualquier red, y Supabase firma sus certificados con una raíz propia. Cifrar sin comprobar el certificado no detiene a quien se pone en medio

## Decisión

* La raíz pública de Supabase vive en `packages/db/certs/`, con su huella fijada en una prueba
* Toda conexión a una base alojada verifica la cadena y el nombre del host (`verify-full`). Solo una base en la misma máquina va sin TLS
* La aplicación web habla con Supabase por `https` y rechaza otra dirección, salvo en la misma máquina
