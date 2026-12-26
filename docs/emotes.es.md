English: [emotes.md](emotes.md)

# Conjunto de emotes deportivos

* Guía para la persona artista, lista de licencia, reglas de uso y plan técnico del conjunto de emotes del issue 9
* No hay ninguna imagen en el repositorio ni se usa en la app. El estado de la licencia no está resuelto
* La carpeta local con los ejemplos actuales está excluida de git y nunca se sube ni se copia
* Relacionado: el avatar ilustrado y personalizable del issue 85

## Guía para la persona artista

* Estilo: chibi, contorno grueso, colores planos con degradados suaves, cercano a los ejemplos actuales
* Diez emotes, todos con vestuario deportivo original:
  * Nuevo récord personal, con una medalla que dice GG
  * Sesión completada
  * Levantando con barra
  * Cansancio y sudor
  * Hidratarse
  * Día de descanso y sueño
  * Correr
  * Movilidad y estiramiento
  * Comida y batido
  * Cuidado de una molestia
* El emote de cuidado de una molestia tiene un tono tranquilo: rostro relajado, postura suave, sin enojo y sin lágrimas
* Evitar vestuarios que se parezcan a personajes de juegos o películas de otras empresas:
  * Sin sombreros, máscaras, gafas ni combinaciones de color que identifiquen a otro personaje
  * Usar ropa deportiva sencilla: camisetas sin mangas, shorts, cintas, zapatillas, muñequeras
* Formato de entrega:
  * Archivos fuente con capas o vectoriales, para adaptar los vestuarios más adelante
  * SVG de cada emote, más WebP optimizado en varios tamaños
  * Fondo transparente, mismo tamaño de lienzo y mismo grosor de contorno en todo el conjunto
* La persona artista puede proponer cambios pequeños a la lista si las poses se leen mejor

## Lista de licencia

* Esto no es asesoría legal. Una persona abogada revisa el texto final antes de subir cualquier imagen
* La persona dueña del proyecto obtiene todo esto por escrito de la persona artista:
  * Uso comercial dentro de la app
  * Derecho a modificar, recortar, recolorear y animar
  * Distribución dentro de una app usada por otras personas
  * Crédito: si es obligatorio y cómo se muestra
  * Duración: perpetua o limitada, y qué pasa al terminar
  * Exclusividad: si la persona artista puede vender los mismos diseños a otros
  * Derecho a adaptar el estilo para el avatar personalizable del issue 85
  * Derechos sobre los archivos fuente y las obras derivadas
  * Si la licencia se puede transferir cuando el proyecto cambie de manos
* El documento firmado se guarda en privado, nunca en este repositorio
* Mientras no exista: ninguna imagen, copia ni captura en un commit, PR o issue

## Reglas de uso en la app

* Dónde aparecen:
  * Estados vacíos
  * Logros
  * Celebraciones
  * Recordatorios
* Dónde nunca aparecen:
  * Como reproche por no entrenar
  * En pantallas de dolor con un gesto de enojo o de llanto
* Movimiento: se respeta la preferencia de movimiento reducido, la imagen queda estática en ese caso
* Texto alternativo en español e inglés para cada emote
* Si el uso es decorativo, la imagen se oculta a los lectores de pantalla
* Las imágenes nunca bloquean el pintado: tamaños definidos y carga diferida si están fuera de la vista inicial

## Plan técnico para más adelante

* Carpeta de recursos: `apps/web/public/emotes/`, una carpeta por emote con el SVG y los tamaños WebP
* Tamaños de exportación: 64, 128, 256 y 512 píxeles de ancho en WebP, SVG como fuente principal
* Claves de texto alternativo en next-intl, en `es` y `en`, por ejemplo `emotes.recordMedal.alt`
* Componente pequeño que elige el tamaño, fija ancho y alto y lee la clave del texto alternativo
* Animación ligera opcional con CSS, Lottie o Rive
  * Apagada cuando el movimiento reducido está activo
  * Se carga después del primer pintado
* Revisiones antes de fusionar: licencia archivada, claves de texto alternativo en ambos idiomas, peso de cada archivo revisado
