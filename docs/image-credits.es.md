English: [image-credits.md](image-credits.md)

# Créditos de imágenes

* Issue 168. Fotos de la página de inicio pública, ver ADR 0014
* La persona dueña confirmó que las fotos son suyas. Nada de esto es asesoría legal y ningún abogado lo revisó
* Los originales siguen en la carpeta local `Ejemplo referencia/Fotos`, excluida de git. Solo se suben las copias optimizadas

## Archivos publicados

* Carpeta: `apps/web/public/images/home/`, un archivo por ancho: `NOMBRE-480.webp`, `NOMBRE-960.webp`, `NOMBRE-1440.webp`
* Formato: WebP, calidad 70, recorte centrado a vertical 2:3, sin metadatos (sin EXIF, sin GPS, sin perfil de color)
* Un test revisa los metadatos, el presupuesto de tamaño y que la página solo use archivos que existen

| Nombre | Archivo original | Qué muestra | Nota de origen |
| --- | --- | --- | --- |
| `gym-dumbbell-floor` | `FotoGymPIe.jpg` | Mancuerna sobre piso de madera vista desde arriba, dos tenis en los bordes | Persona dueña |
| `gym-barbell-rack` | `Mancuernasgym.jpg` | Rack de barras en un gimnasio. Marca PRECOR visible | Persona dueña |
| `gym-pulleys-bw` | `Pesodiscos.jpg` | Dos poleas de cable, blanco y negro | Persona dueña |
| `gym-plates-box` | `pexels-eduardo-cano-photo-co-3550159-7811531.jpg` | Discos de pesas en el piso de un box. Marca LYCAN visible | Persona dueña (tomada por ella) |
| `gym-machines-teal` | `pexels-foadshariyati-29392546.jpg` | Gimnasio oscuro verde azulado, máquinas reflejadas | Persona dueña (tomada por ella) |
| `gym-dumbbell-rack` | `pexels-nica-s-photo-235373438-14289784.jpg` | Estante de mancuernas oscuras, tonos cálidos | Persona dueña (tomada por ella) |

## Licencias y puntos abiertos

* La persona dueña confirmó el 2026-12-27 que tomó todas las fotos ella misma, incluidas las tres con nombre de archivo estilo Pexels (eduardo-cano, foadshariyati, nica-s-photo)
* Las marcas PRECOR y LYCAN se ven por casualidad en dos fotos. La persona dueña decidió conservarlas, no se recortan
* En el conjunto publicado no aparece ninguna persona reconocible. Una foto muestra solo los zapatos y las piernas de quien la tomó
* Otra foto de estilo Pexels (`pexels-roodzn-30789702.jpg`) queda fuera porque se ven dos personas al fondo
* Ninguna foto del conjunto original donde se vean personas se publica

## Cómo las usa la página de inicio

* `img` simple con `srcSet` y `sizes`, carga diferida, ancho y alto definidos. No se usa `next/image` porque escribe un atributo `style` que la CSP del ADR 0008 no permite
* El texto alternativo es corto, en `es` y `en`, en `Home.photos` de los archivos de mensajes. Las fotos aportan contexto, por eso no se marcan como decorativas
* Desde el issue 203 la página muestra tres de las seis fotos a todo el ancho: el rack de barras en la portada (carga con prioridad, con el titular sobre un degradado navy) y la mancuerna en el suelo tras los pasos y las poleas en blanco y negro antes de la banda de progreso. Las otras fotos siguen en la carpeta para los siguientes pasos del rediseño
* El proxy deja pasar `/images/home/*.webp` sin redirección de idioma. Antes, las fotos respondían con una redirección a una página que no existe y nunca se veían
