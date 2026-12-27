English: [design-tokens.md](design-tokens.md)

# Tokens de diseño

Los tokens de diseño se definen una sola vez, en `apps/web/src/app/globals.css`. Los componentes piden primero un rol y piden el nombre de un color solo cuando ningún rol encaja.

* Registro de la decisión: [ADR 0014](adr/0014-design-direction-stone-and-royal-blue.es.md)
* Reglas de accesibilidad: [accessibility.es.md](accessibility.es.md)

## Paleta

El bloque `@theme` de `globals.css` contiene estos valores. Tailwind convierte cada `--color-*` en las utilidades `bg-*`, `text-*` y `border-*`.

| Token | Valor | Rol |
| --- | --- | --- |
| `stone` | `#e5e4dc` | fondo de la página |
| `surface` | `#f6f5f0` | tarjetas, texto claro sobre fondo oscuro |
| `ink` | `#141414` | texto principal |
| `gray` | `#4a4a47` | texto de apoyo, bordes de los campos |
| `royal` | `#0033a0` | acciones, enlaces, anillo de foco |
| `navy` | `#0a1b4d` | bandas oscuras y la tarjeta principal |
| `sky` | `#8fa9e8` | acento y detalles, solo texto oscuro encima |
| `tint` | `#dce5f8` | etiquetas claras y tarjetas teñidas |
| `danger` | `#991b1b` | errores, siempre con un ícono y palabras |
| `success` | `#166534` | mensajes de guardado, siempre con un ícono y palabras |
| `paper` | `#ffffff` | la página Mi cuenta y el panel del menú de la cuenta |

## Alias semánticos

Están en el bloque `@theme inline` y apuntan a un token de la paleta.

| Alias | Apunta a |
| --- | --- |
| `primary` | `royal` |
| `on-primary` | `surface` |
| `accent` | `sky` |
| `on-accent` | `ink` |
| `muted` | `gray` |
| `focus` | `royal` |

* `--focus-ring` empieza como `focus`. La clase `on-dark` lo cambia a `surface`

## Tipografías

* `--font-sans`: Inter, para el texto. `--font-display`: Space Grotesk, para `h1` a `h4`. Ambas las carga `next/font` en el diseño del idioma y las aloja la app
* `--font-display-serif`: Playfair Display, solo para los títulos de la página de inicio pública. La página la declara, así que la app no la descarga

## Escala tipográfica

* El texto es `text-base` (16/24). El texto de apoyo es `text-sm` (14/20), el mínimo de la app
* Tamaños propios, como tamaño/interlineado en px:

| Utilidad | Tamaño/interlineado | Uso |
| --- | --- | --- |
| `text-title` | 30/34 | título de página |
| `text-title-md` | 36/40 | título de página desde 640 px |
| `text-title-lg` | 40/44 | título de página desde 1024 px |
| `text-session` | 32/36 | título de la tarjeta del entrenamiento en Hoy, bajo 400 px |
| `text-session-lg` | 40/44 | título de la tarjeta del entrenamiento en Hoy, desde 400 px |
| `text-section` | 22/28 | título de sección |
| `text-card` | 18/24 | título de tarjeta |
| `text-figure` | 26/28 | la prescripción como número |
| `text-row` | 17/22 | nombre de fila |

## Espaciado, radios y puntos de corte

* El espaciado usa la escala de 4 px de Tailwind, con estos pasos principales: 4, 8, 12, 16, 24, 32, 40 y 56
* También aparecen otros pasos, por ejemplo `p-5` y `gap-7` en `ui/page.tsx`
* La columna de la página es `max-w-260` (1040 px), definida en `apps/web/src/components/ui/page.tsx`
* Radios en `apps/web/src/components/ui/card.tsx`: 28 px para la tarjeta principal, 24 px para la secundaria
* Radio en `apps/web/src/components/ui/field.tsx`: 14 px para los campos. Los botones son `rounded-full`
* Se agrega un punto de corte: `wide` en 73,75rem, para la cuadrícula de doce columnas de Hoy. Al ser un token, su variante queda después de `md:`
* Otro punto de corte: `compact` en 25rem (400 px), para el título de la tarjeta del entrenamiento en Hoy (apéndice del ADR 0014 del 2026-12-26)
* Los demás puntos de corte son los predeterminados de Tailwind

## Cómo lo hacen cumplir las pruebas

* `apps/web/src/design-tokens.test.ts` lee los colores del bloque `@theme` y no guarda una segunda fuente para las razones
* También fija la paleta con un `toEqual`, así que un cambio de color obliga a actualizar la prueba a propósito
* Calcula la razón WCAG de cada par de texto y fondo de su lista `PAIRS`: 4,5 a 1, o 3 a 1 para texto grande y gráficos
* Revisa las cadenas de clases de los componentes de diseño de la lista en busca de pares `bg-*` y `text-*` en el mismo estado
* Revisa los valores de la escala tipográfica, que todo tamaño sea de 14 px o más y que los componentes de la lista no usen `text-xs`
* Revisa el anillo de foco, las reglas de movimiento reducido y las clases de los campos
* Las razones están en el [ADR 0014](adr/0014-design-direction-stone-and-royal-blue.es.md), sección Contrast table. Las principales están en [accessibility.es.md](accessibility.es.md)

## Cómo cambiar un token con seguridad

* Edita el valor en el bloque `@theme` de `globals.css`. No copies un valor hexadecimal en un componente
* Ejecuta `pnpm --filter @gym/web test`. Un par por debajo de su límite falla con el par nombrado en el título de la prueba
* Actualiza el `toEqual` de la paleta en `design-tokens.test.ts`, y la razón `documented` de un par cuando cambie a propósito
* Un color nuevo necesita un nombre en el tipo `Name` y sus pares en `PAIRS`
* Si cambias `navy`, revisa `THEME_COLOR` en `apps/web/src/lib/pwa.ts`
* Luego ejecuta `node scripts/generate-pwa-icons.mjs`, ver [pwa.es.md](pwa.es.md)
* Si la decisión cambia la dirección, escribe un ADR nuevo y actualiza la tabla de esta página

## Pendiente conocido

* Las gráficas de progreso toman sus colores de `apps/web/src/lib/chart-theme.ts`, que usa clases predeterminadas de Tailwind como `stroke-blue-700` y no estos tokens
* `design-tokens.test.ts` no las cubre
