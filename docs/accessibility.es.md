English: [accessibility.md](accessibility.md)

# Accesibilidad

La app busca cumplir WCAG 2.2 nivel AA. Esta página lista las reglas vigentes e indica cuáles verifica una prueba.

* Valores de diseño: [design-tokens.es.md](design-tokens.es.md)
* Tabla de contraste completa: [ADR 0014](adr/0014-design-direction-stone-and-royal-blue.es.md), sección Contrast table
* Registro de la decisión: [ADR 0014](adr/0014-design-direction-stone-and-royal-blue.es.md)

## Qué verifican las pruebas

* `apps/web/src/a11y-scan.test.ts` lee cada archivo `.tsx` de `apps/web/src` y revisa el texto del código. No abre un navegador, así que confía en los nombres de las clases
* `apps/web/src/design-tokens.test.ts` lee el bloque `@theme` de `apps/web/src/app/globals.css`, calcula las razones de contraste de WCAG y revisa los estilos base
* `apps/web/src/i18n/messages.test.ts` comprueba que los mensajes en español e inglés tengan las mismas claves, ver [i18n.es.md](i18n.es.md)

## Áreas táctiles

* Cada `button`, `Link` y `summary` debe llevar `min-h-11` (44 px) o más. La prueba de escaneo falla si no
* Cada `input`, `select` y `textarea` debe llevar una altura mínima de 44 px o más y `text-base`
* Las clases compartidas de los campos en `apps/web/src/components/ui/field.tsx` usan `min-h-13` (52 px)
* La prueba de escaneo omite un radio `sr-only` oculto a la vista. Su etiqueta es el objetivo de 44 px, ver `bar-selector.tsx`
* `scale-field.tsx` no se omite. Su radio cubre toda la ficha y lleva `min-h-11 min-w-11`
* `Button`, `TextLink` y `BackLink` compartidos usan `min-h-11`

## Tamaños de texto

* El texto normal es `text-base` (16 px). El texto de apoyo es `text-sm` (14 px), el mínimo de la app
* Los campos usan `text-base`, para que iOS Safari no amplíe la página al enfocar. La prueba de escaneo lo exige
* La escala tipográfica está definida en `globals.css` y todos sus tamaños son de 14 px o más. `design-tokens.test.ts` lo exige
* La misma prueba falla cuando un componente nuevo de la lista usa `text-xs` o un tamaño en píxeles menor de 14. La lista de archivos está en la prueba
* Pendiente conocido: las pantallas más antiguas aún usan `text-xs` (12 px) en 9 lugares de 3 archivos
  * `apps/web/src/components/history-variant.tsx` (7)
  * `apps/web/src/components/progress-chart.tsx` (1)
  * `apps/web/src/app/[locale]/app/progress/[exerciseId]/page.tsx` (1)
* Pendiente conocido: las etiquetas de los ejes de la gráfica en `progress-chart.tsx` son texto SVG de 11 px

## Contraste de color

* El texto necesita 4,5 a 1. El texto grande, los gráficos y los controles necesitan 3 a 1
* `design-tokens.test.ts` lista cada par de texto y fondo que usa el diseño y falla cuando alguno baja de su límite
* Los pares marcados como grandes usan 3 a 1, por ejemplo el anillo de foco royal sobre la franja sky. Los pares de 4,5 a 1 no los incluyen
* Razones calculadas por la prueba para los pares principales:
  * ink sobre stone 14,44, gray sobre stone 6,97, royal sobre stone 8,31
  * surface sobre royal 9,71, surface sobre navy 15,07, ink sobre sky 7,90
  * danger sobre stone 6,51, success sobre stone 5,59
  * ink sobre paper 18,42, gray sobre paper 8,89
* Los bordes de los campos usan `gray`: 6,97 sobre stone, 8,15 sobre surface y 8,89 sobre paper. La prueba exige 3 a 1 (WCAG 1.4.11)
* Nunca va texto claro sobre `sky`. Surface sobre sky es 2,14, y la prueba verifica que ningún par de la lista ponga sobre `sky` un color de texto distinto de `ink`
* `sky` sobre `royal` es 4,55 y es solo decoración
* Una segunda prueba lee las cadenas de clases de los componentes de diseño de la lista y revisa que cada par `bg-*` y `text-*` de la misma cadena y estado llegue a 4,5 a 1
* El significado nunca depende solo del color. Los mensajes llevan un ícono y palabras, y `aria-current` marca el elemento actual

## Foco

* `globals.css` define `outline: 2px solid var(--focus-ring)` con 2 px de separación en `:focus-visible`
* Cubre enlaces, botones, campos, selectores, áreas de texto, `summary` y `[tabindex]`
* `--focus-ring` es royal. Dentro de un contenedor con la clase `on-dark` es surface (15,07 a 1 sobre navy)
* La prueba de escaneo falla con `outline-none`, `outline-0` y con cualquier reinicio del contorno en CSS salvo `main:focus`
* `main:focus` no tiene contorno a propósito. El elemento `main` solo recibe el foco desde el enlace para saltar y no es un control
* La barra de guardado del check-in se pega sobre la navegación inferior en pantallas pequeñas
* `--save-bar-space`, `scroll-padding-bottom` y `scroll-margin-bottom` en `globals.css` evitan que un elemento enfocado quede detrás de ella

## Enlace para saltar, regiones e idioma

* `apps/web/src/app/[locale]/layout.tsx` dibuja primero el enlace para saltar al contenido. Se ve al recibir el foco y apunta a `#main-content`. Su texto es la clave `Common.skipToContent`
* Cada `main` de un archivo page, error, not-found, loading o global-error debe tener `id="main-content"`. La prueba de escaneo lo exige
* `Page` y el diseño de acceso también ponen `tabIndex={-1}` para que el foco se mueva con el enlace
* `<html lang={locale}>` se define en el diseño del idioma. La prueba lo verifica

## Formularios

* Cada `input`, `select` y `textarea` visible tiene una etiqueta: un `label` que lo envuelve, `htmlFor`, `aria-label`, `aria-labelledby` o el componente `Field`. La prueba de escaneo lo exige
* Cada `input` y `textarea` define `autoComplete`. Los campos de contraseña usan `current-password` o `new-password`, los de correo usan `email` o `username`
* Cada campo `type="number"` define `inputMode` como `decimal` o `numeric`
* En los archivos que usan `useActionState`, los campos de texto (no ocultos y no de fecha) deben tener `aria-describedby`, o estar conectados por `Field`
* Un campo inválido recibe un borde `danger` mediante `aria-[invalid=true]`, junto con las palabras y el ícono del mensaje
* El viewport nunca bloquea el zoom. La prueba de escaneo falla con `maximumScale` y `userScalable`

## Regiones en vivo y alertas

* Los mensajes de guardado y de listo usan `role="status"`. Los errores en una página usan `role="alert"`
* El formulario de series tiene una región `aria-live="polite"`
* Estos roles son una práctica del código. Ninguna prueba revisa cada mensaje

## Tablas y gráficas

* Todo archivo con una `table` debe usar `<th scope="col">` o `<th scope="row">`. La prueba de escaneo lo exige
* Las imágenes deben tener `alt`. La prueba de escaneo lo exige
* La gráfica de progreso es un SVG con `role="img"`, un título (`aria-labelledby`) y un resumen escrito (`aria-describedby`)

## Movimiento reducido

* `globals.css` tiene una regla `prefers-reduced-motion: reduce` que acorta animaciones y transiciones y desactiva el desplazamiento suave
* Todo el movimiento está dentro de `prefers-reduced-motion: no-preference` y solo anima `opacity`, `translate` y `scale`. `design-tokens.test.ts` exige ambas cosas
* El movimiento existe en la página de inicio pública y, en la app, en dos movimientos solamente (apéndice del ADR 0014 del 2026-12-26): la pulsación del `Button` compartido (`scale` 0,97, 100 ms, nunca en un control desactivado o con `aria-disabled`) y el llenado de la barra de la semana en Hoy (`scale`, 400 ms, una vez por carga). Ambos están detrás de `prefers-reduced-motion: no-preference`, y con movimiento reducido nada se mueve y la barra simplemente está llena. Una prueba que revisa las clases en `design-tokens.test.ts` falla si aparece una clase que mueve algo en otro lugar. Las tarjetas de la app no se elevan al pasar el cursor ni tienen transición

## Lo que ninguna prueba cubre

* Lectores de pantalla: NVDA, VoiceOver y TalkBack en el inicio de sesión, un entrenamiento, el check-in y la gráfica de progreso
* Uso solo con teclado de cada página y desplazamiento de las tablas anchas
* Zoom de texto al 200 por ciento y al 400 por ciento en un navegador real
* Colores forzados y filtros de daltonismo
* Un teléfono real: áreas táctiles, teclado numérico, sin zoom al enfocar
* La página que muestra Next.js para una ruta desconocida, porque el repositorio no tiene `not-found.tsx`
* Los formularios de exportación y borrado de la cuenta (`account-data-forms.tsx`) no se probaron con un lector de pantalla
* Axe y Lighthouse no forman parte del repositorio
