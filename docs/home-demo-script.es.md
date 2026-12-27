English: [home-demo-script.md](home-demo-script.md)

# Video de demostración de la página de inicio: guion

Issue 204. Las decisiones están en la adenda del ADR 0014 de 2026-12-27 (video de demostración).

## Objetivo

Unos 40 segundos, sin sonido, en una pantalla de teléfono (390 por 844 píxeles CSS). Muestra tres cosas: cómo se anota una serie, cómo se añade un ejercicio a un entrenamiento abierto y dónde se ve el progreso. No afirma nada que no esté construido.

## Pantallas de las que depende

Si una cambia de forma que una persona lo note, se graba el video de nuevo.

* Hoy con la tarjeta del entrenamiento y el botón "Empezar entrenamiento"
* El entrenamiento abierto, con el formulario de una serie y el botón "Guardar serie de {ejercicio}"
* El enlace "Añadir ejercicio fuera de la rutina" del entrenamiento abierto
* La página de progreso, con la gráfica de un ejercicio y sus valores escritos al lado

## Lista de planos

| Tiempo | Qué se ve | Subtítulo (es) |
| --- | --- | --- |
| 0:00 a 0:05 | Hoy abierto, la tarjeta del entrenamiento del día | Abres Hoy y ves la sesión que toca. |
| 0:05 a 0:09 | Un toque en "Empezar entrenamiento" | Un botón empieza el entrenamiento. |
| 0:09 a 0:21 | Primer ejercicio: se escribe el peso y las repeticiones, se pulsa "Guardar serie", la serie aparece en la lista. Una segunda serie con otro peso | Anotas cada serie tal como la hiciste, aunque sea distinta del plan. |
| 0:21 a 0:30 | "Añadir ejercicio fuera de la rutina", se elige un ejercicio y se guarda una serie | Puedes añadir un ejercicio que no estaba en el plan. Queda aparte de los prescritos. |
| 0:30 a 0:34 | Se termina el entrenamiento y sale el resumen | Terminas el entrenamiento. |
| 0:34 a 0:42 | La página de progreso, la gráfica del ejercicio con los valores al lado | Tu progreso, con los valores escritos junto a la gráfica. |

Ritmo: un toque cada uno o dos segundos como mucho, una pausa de un segundo tras cada cambio de pantalla, sin desplazamientos rápidos ni destellos. No se dibuja el dedo.

## Transcripción (es)

Abres Hoy y ves la sesión que toca. Un botón empieza el entrenamiento. Anotas cada serie tal como la hiciste, aunque sea distinta del plan. Puedes añadir un ejercicio que no estaba en el plan, y queda aparte de los prescritos. Terminas el entrenamiento y abres Progreso: una gráfica por ejercicio, con los valores escritos al lado.

## Datos que hay que preparar

Todo inventado, en el proyecto de pruebas (gym-QAE), nunca en gym-dev. El dueño prepara la cuenta. El agente nunca pide ni guarda una contraseña.

* Una cuenta del proyecto de pruebas con un nombre como "Demo", un correo inventado de un dominio que no existe y sin datos de una persona real
* Un programa con una sesión llamada "Fuerza A" y tres ejercicios: sentadilla trasera, press de banca, remo con barra
* Unas ocho sesiones anteriores de sentadilla trasera en semanas distintas, para que la gráfica tenga una línea con puntos visibles (cargas inventadas de 60 a 82,5 kg)
* Un ejercicio de la biblioteca para añadir como extra, por ejemplo "Plancha"
* Idioma de la interfaz: una grabación en español y otra en inglés, con la misma cuenta cambiando el idioma

## Cómo se graba

* Una ventana de navegador de 390 por 844 píxeles CSS con densidad 2, con un perfil limpio y la cuenta de arriba. Sin barra de herramientas, de direcciones ni notificaciones
* La herramienta de grabación no toca la aplicación: solo filma la ventana
* Se convierte con `ffmpeg` a MP4 (H.264, `yuv420p`, `-movflags +faststart`) y WebM (VP9), 24 cuadros por segundo, `-an -map_metadata -1`. Póster: un cuadro de Hoy en WebP
* Presupuesto: 45 segundos, 1,5 MB por archivo, 3 MB por idioma, póster de 60 KB
* Se revisa cuadro a cuadro por si aparece un correo, un nombre real o un aviso: no debe aparecer ninguno
* Tras grabar: se borra o se reinicia la cuenta de demostración y su historial

## Archivos que se añadirán

* `apps/web/public/videos/home/demo-es.mp4`, `demo-es.webm`, `demo-es.vtt`, `demo-es-poster.webp`
* `apps/web/public/videos/home/demo-en.mp4`, `demo-en.webm`, `demo-en.vtt`, `demo-en-poster.webp`
* Una sección de la página de inicio y los textos en `Home.demo`, en el PR de construcción

## Terminado cuando

* El video se reproduce en un teléfono y en escritorio, solo con un toque o clic, y se puede pausar y poner a pantalla completa con el teclado
* El menú de subtítulos muestra la pista y la transcripción está bajo el video
* Salto de diseño 0 a 320, 390, 768, 1280 y 1440 px, con el video sin reproducir
* El peso de la página con el video sin reproducir solo crece por el póster
* Pasan los tests del presupuesto, de los archivos y de la CSP
