English: [passwords.md](passwords.md)

# Contraseñas

* Una política común para contraseñas nuevas se aplica en el servidor en el registro, el cambio y la recuperación (issue 44)
* Los mensajes dicen por qué se rechaza una contraseña y nunca revelan si una cuenta existe
* Un inicio de sesión fallido tiene un tiempo mínimo, y el inicio acepta contraseñas antiguas y cortas
* Los ajustes del panel de Supabase los hace el propietario, están en la lista de abajo
* Relacionado: [auth.md](auth.md), [security.md](security.md), [session-security.md](session-security.md), [ADR 0041](adr/0041-totp-second-factor-for-coach-and-admin.md)

## La política

* Un solo lugar: `packages/shared/src/password-policy.ts`. El registro, el cambio y la recuperación la usan, en el servidor, y las pantallas muestran los mismos números
* Sigue NIST SP 800-63B (revisión 4): longitud antes que reglas de composición, comprobación contra contraseñas comunes y ligadas a la persona, sin cambio periódico y sin recortar
* Mínimo: 15 caracteres (puntos de código Unicode). NIST pide 15 cuando la contraseña es el único factor y 8 cuando forma parte de un segundo factor. El segundo factor de coach y administración es TOTP, ver el ADR 0041 y [mfa.md](mfa.md)
* Máximo: 72 bytes de UTF-8. bcrypt, que usa Supabase, deja de leer a los 72 bytes y el resto se ignoraría. NIST pide aceptar al menos 64 caracteres, y en ASCII cabe. Una letra con acento ocupa 2 bytes y un emoji 4, así que para ellos el límite en caracteres es menor
* Nada se recorta, se corta ni se normaliza. Se permiten espacios y cualquier texto Unicode. El consejo que damos es una frase de varias palabras
* Sin reglas de dígitos, mayúsculas o símbolos, y sin cambio forzado con el tiempo
* Se rechaza, con un mensaje que dice el motivo:
  * `too_short` y `too_long`
  * `repetitive`: de uno a tres caracteres distintos, una unidad corta repetida, o una secuencia como `123456789012345` o `abcdefghijklmnop`
  * `common`: una lista corta de contraseñas y frases muy conocidas, y palabras como `password`, `contrasena`, `qwerty` con poco más alrededor, también con cambios usuales como `p@ssw0rd`. La lista es pequeña y se revisa a mano en `password-policy.ts`, sin dependencias
  * `context`: la parte del correo antes de la `@`, cada palabra del nombre visible (de 4 caracteres o más) y el nombre de la app
* La comprobación de contexto necesita a la persona. El registro conoce el correo. La pantalla de la cuenta también lee el nombre visible propio, con seguridad a nivel de fila, y si la lectura falla solo se omite el nombre
* La contraseña actual no se comprueba contra la política (`currentPasswordSchema`, `signInSchema`): una cuenta creada antes puede tener una más corta y debe poder entrar y cambiarla

## Qué se revisó

| Lugar | Hallazgo | Cambio |
| --- | --- | --- |
| Registro | Solo una longitud de 10, y un rechazo de Supabase salía como un genérico "no se pudo crear la cuenta" | Política en el servidor antes de enviar nada, se muestra el motivo y un rechazo del ajuste del panel se muestra como contraseña débil |
| Inicio de sesión | Usaba la regla de contraseña nueva, así que una contraseña antigua y corta recibía "revisa la contraseña" y nunca podía entrar | Esquema propio, solo que exista y tenga como máximo 72 bytes |
| Cambio de contraseña | Misma regla de longitud, sin contexto | Política más correo y nombre visible, comprobada antes de probar la contraseña actual para que una contraseña nueva débil no gaste un intento |
| Recuperación por correo | Mismo formulario y acción que el cambio | Misma política, una sesión de recuperación no está exenta |
| Petición de recuperación | Misma respuesta para cualquier correo, ya con un tiempo mínimo | Sin cambios |
| Mensajes | Texto con un `10` fijo | Los números salen de la política, un mensaje por motivo, en es y en |
| Constantes de longitud | `PASSWORD_MIN_LENGTH` en `auth.ts` | Pasó a `password-policy.ts`, se sigue exportando desde `@gym/shared` |
| Docs del piloto | "al menos 10 caracteres" | 15 |

## Sin enumeración de cuentas

* Registro: la política se comprueba antes de llamar a Supabase, así que una contraseña débil recibe la misma respuesta para cualquier correo. Con los registros cerrados, Supabase responde el estado cerrado antes de mirar el correo. En un proyecto abierto Supabase responde igual para una dirección que existe. La respuesta de contraseña débil del ajuste del panel no lleva el correo
* Inicio de sesión: un solo mensaje para un correo desconocido y una contraseña incorrecta. Un inicio fallido ahora espera el mismo mínimo que la petición de recuperación (`MIN_RESPONSE_MS`, 2 segundos), así el tiempo no los distingue. Un inicio correcto no se frena. No está verificado si Supabase responde más rápido a un correo desconocido, el mínimo lo vuelve irrelevante mientras Supabase responda en menos de 2 segundos
* Petición de recuperación y cambio de correo: sin cambios, misma respuesta y mismo mínimo
* Sin cubrir: el tiempo de un registro para una dirección que ya tiene cuenta, ver Límites conocidos en [auth.md](auth.md)

## Lista del panel de Supabase para el propietario

* Hazlo en cada proyecto (gym-dev, gym-QAE y producción) y anota en la bitácora de Notion el valor que veas. Aquí no se supone que nada esté configurado hoy
* Dónde: Authentication, Sign In / Providers, Email, y los ajustes de contraseña. Los nombres de los campos pueden cambiar, están como en la última revisión de la documentación y no se verificaron en el panel
  * Minimum password length: pon 15, igual que la app. Un valor mayor a 15 rechazaría contraseñas que la app acepta, con un mensaje genérico. Uno menor no daña, porque la app también comprueba
  * Requisitos de contraseña (dígitos, minúsculas, mayúsculas, símbolos): no actives ninguno. Exigir un tipo de carácter rechaza buenas frases y va contra NIST
  * Prevent use of leaked passwords (HaveIBeenPwned): actívalo si el plan lo tiene. La documentación de Supabase dice que está en el plan Pro o superior, revisado el 2026-12-25. Si el proyecto está en el plan Free el campo no está: déjalo apagado y anótalo en la bitácora. La app no llama a HaveIBeenPwned por su cuenta
  * Secure password change y Require current password: déjalos apagados, la app pide la contraseña actual por sí misma (ver auth.md)
* Después de cambiarlos, prueba en gym-QAE: una contraseña de 14 caracteres se rechaza, una frase de 15 o más se acepta y `Password123456789` se rechaza
* Resultado a anotar: los tres valores y el plan, con la fecha

## Puntos abiertos

* Comprobación de contraseñas filtradas contra HaveIBeenPwned en la app: no construida. Enviaría los primeros 5 caracteres de un hash SHA-1 (k-anonimato), necesita una regla para cuando el servicio caiga (dejar pasar) y una línea en el aviso de privacidad. Solo vale la pena si el plan no tiene el ajuste del panel
* Segundo factor: construido para coach y administración en el issue 130, [ADR 0041](adr/0041-totp-second-factor-for-coach-and-admin.md) y [mfa.md](mfa.md). Opcional para quien entrena
* La lista de contraseñas comunes se mantiene a mano. Una más grande puede llegar con la comprobación de HaveIBeenPwned
* Las cuentas creadas antes de este cambio conservan su contraseña hasta que la cambien. La política no se aplica al iniciar sesión
* El tiempo de un registro para una dirección que ya existe no tiene mínimo
* La contraseña no se normaliza en Unicode (NFC o NFKC). Supabase procesa los bytes que recibe, así que otro teclado o dispositivo puede enviar un acento descompuesto (NFD) y no coincidir. Arreglarlo exige normalizar al iniciar sesión y un plan para las cuentas antiguas
* La comprobación de repetición solo mira si todo el texto es una unidad corta repetida, no una repetición dentro de un texto más largo, a propósito
* El `minLength` y el `maxLength` de HTML de los formularios cuentan unidades UTF-16. El servidor manda
