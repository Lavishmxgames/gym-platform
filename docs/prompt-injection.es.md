English: [prompt-injection.md](prompt-injection.md)

# Protección contra la inyección de prompts

* Issue 36, revisado el 2026-12-26
* La inyección de prompts es texto dentro de un archivo o de una entrada que intenta darle órdenes a un asistente de IA
* Resultado: hoy no hay ninguna llamada a IA o LLM en el repositorio. Las rutas de importación tratan todo texto como dato. Se encontraron y corrigieron cuatro huecos pequeños
* Las reglas para cualquier función de IA futura están en este documento y en el [ADR 0042](adr/0042-rules-for-ai-features-and-untrusted-text.md). Son obligatorias
* Relacionado: [security.es.md](security.es.md), [programs.es.md](programs.es.md), [nutrition.es.md](nutrition.es.md), [backend-attacks.es.md](backend-attacks.es.md), [ADR 0016](adr/0016-canonical-routine-import-format.md), [ADR 0018](adr/0018-markdown-routine-format.md), [ADR 0030](adr/0030-nutrition-data-shape.md)

## ¿Hay una llamada a IA hoy?

* No. Se buscó en código, manifiestos, lockfile, documentos de entorno y workflows: no hay `@anthropic-ai`, `openai`, `ai` (Vercel AI SDK), `@ai-sdk`, `langchain`, ni host de un servicio de IA, ni una clave como `ANTHROPIC_API_KEY`
* Los únicos lugares que nombran a un asistente son:
  * La pantalla de importar rutina muestra un texto que la persona puede copiar y dar a un asistente propio, para que escriba un archivo de rutina. La app nunca lo envía. Trae el formato y un ejemplo inventado, y pide al asistente no escribir el 1RM ni el peso corporal
  * La pantalla de importar nutrición pide no pegar el archivo en un asistente de terceros
  * El hook de commits y el workflow Policy buscan texto de atribución a una IA en los commits
* Los enums de la base de datos `program_origin` y `nutrition_source` ya reservan el valor `ai` (`packages/db/src/schema.ts`). Nada en la app lo escribe. La prueba de importación de nutrición (`packages/db/src/nutrition-import-statements.test.ts`) comprueba que una fila con source `ai` se rechaza, y el origen y la fuente de una importación vienen de la función de la base de datos, nunca del archivo
* Hoy existe una ruta indirecta: el ciclo de pegar de vuelta. La persona da el texto de ejemplo a un asistente propio y pega en la importación el archivo que este escribió. Ese archivo no es confiable, como cualquier otro. Lo cubre tratar el texto como dato y la vista previa, que la persona confirma antes de guardar nada
* La prueba guarda `apps/web/src/prompt-injection-guard.test.ts` falla si aparece un paquete de IA, un host de IA o una clave de IA en los manifiestos, el código, el lockfile (también los paquetes transitivos) o `.env.example`, sin una entrada revisada en su lista permitida. La lista está vacía. Los workflows y los demás documentos de entorno se revisaron a mano el 2026-12-26 y la prueba no los cubre
* Las funciones futuras que añadirían una: la importación de PDF (issue 12) y las reglas de la revisión semanal (issue 6, fase 3). Ninguna está construida

## Qué se revisó

* Las dos rutas de importación, en JSON y en markdown: la de rutinas (`packages/shared/src/program-import*.ts`, acción `apps/web/src/app/actions/program-import.ts`) y la de nutrición (`nutrition-import*.ts`, acción `nutrition-import.ts`)
* Cómo se dibuja y se guarda el texto importado
* Si el texto importado puede llegar a un asistente o a una pantalla del coach como instrucción
* Rutas indirectas: plantillas del coach, notas, nombres de ejercicios y cualquier texto que leería una revisión semanal

### Las rutas de importación como entrada no confiable

| Comprobación | Importar rutina | Importar nutrición |
| --- | --- | --- |
| Tamaño primero, antes de analizar | 200 KB, `PROGRAM_IMPORT_MAX_BYTES`, la acción también limita el campo | 100 KB y 10000 líneas, `NUTRITION_IMPORT_LIMITS` |
| Profundidad | 14 niveles, `MAX_IMPORT_DEPTH`, contados sin recursión | la misma función |
| Esquema antes de usar | zod, `.strict()` en cada objeto, así una clave desconocida es un error | zod, `.strict()` |
| Claves `__proto__`, `constructor`, `prototype` | rechazadas en cualquier lugar del JSON y como nombre de tabla, las tablas se leen con `Object.hasOwn` | rechazadas, las decisiones están en un `Map` |
| Caracteres de control, invisibles y bidireccionales | `hasUnsafeCharacters` en cada texto, en JSON y en las líneas de markdown | la misma función, más la revisión de texto en blanco |
| Límites de texto | cada texto tiene un máximo, un programa tiene topes de semanas, días, bloques, líneas y bytes, la base de datos los repite | cada texto tiene un máximo, topes de alimentos, ítems y objetivos |
| Nada se evalúa ni se descarga | el texto se analiza como dato. Sin `eval`, no se abre ninguna URL, no se carga ninguna imagen | igual |
| Errores | un mensaje y una línea. El texto del archivo solo aparece en un error después de `stripUnsafeCharacters` y recortado | un código y una línea, nunca el texto |
| Se guarda solo tras confirmar | primero la vista previa, un ejercicio que no está en la biblioteca necesita una decisión, el archivo se analiza otra vez en el servidor y se guarda como borrador | primero la vista previa, un alimento necesita una decisión, el menú se guarda como borrador y los objetivos son un paso explícito aparte |
| Qué se escribe | una llamada a una función de la base de datos, como la persona con sesión. El dueño y el estado no vienen del archivo | igual |
| Lo prescrito separado de lo realizado | solo tablas de prescripción | solo menús y objetivos |

### Cómo se dibuja el texto importado

* React dibuja cada texto de un archivo como texto, así `<`, `>`, `&` y las comillas salen escapados
* No hay `dangerouslySetInnerHTML`, ni `innerHTML`, ni un renderizador de markdown, ni una librería HTML en el repositorio. La prueba guarda lo mantiene así
* Ningún enlace, imagen o URL se construye con texto importado. Cada `href` es una ruta fija, o una ruta con el id de una fila o de un parámetro de ruta comprobado con `z.uuid()`
* Un texto como `[x](javascript:alert(1))` o `<img src=x onerror=...>` se muestra como esos caracteres
* La política de seguridad de contenido con un nonce por petición es una segunda capa, ver [ADR 0008](adr/0008-content-security-policy-with-nonces.md)

### ¿Puede el texto importado llegar a un asistente o a un coach?

* No existe ningún asistente, así que no
* Un coach lee las filas de un cliente mediante seguridad a nivel de fila. El texto importado se guarda en las mismas columnas que el texto escrito a mano, así que una pantalla del coach lo dibujaría escapado como cualquier otro
* Hoy ningún código lee texto guardado y actúa con él. El texto guardado nunca es una instrucción para la app

## Hallazgos

* F1. Un valor enorme de `weeks` (por ejemplo `9007199254740993`) hacía que las comprobaciones del esquema del archivo de rutina repitieran un bucle ese número de veces, y el servidor quedaba ocupado. La comprobación del campo lo rechazaba, pero las comprobaciones del objeto seguían corriendo. Corregido: las comprobaciones con bucle se detienen cuando `weeks` está fuera de 1 a 60. Las pruebas lo cubren, en JSON y en markdown
* F2. `hasUnsafeCharacters` no rechazaba el bloque de etiquetas de Unicode (U+E0000 a U+E007F), que no dibuja nada y que los modelos de lenguaje leen como letras ("ASCII smuggling"), ni los operadores matemáticos invisibles U+2061 a U+2064 ni los controles de formato obsoletos U+206A a U+206F. Corregido en `program-import.ts`, así las dos rutas los rechazan, y `stripUnsafeCharacters` los quita del texto de los errores
* F3. En la vista previa de nutrición, un alimento llamado `constructor` o `__proto__` hacía fallar la pantalla (`startsWith is not a function`), porque las respuestas de la persona se leían de un objeto simple. Corregido con `Object.hasOwn` y un objeto sin prototipo
* F4. `parseFoodDecisions` descartaba la respuesta de un alimento llamado `__proto__`, y el alimento quedaba sin resolver. Corregido: se leen directamente las entradas del objeto analizado y se guardan en un `Map`
* F5. El texto escrito en un formulario (nombres, notas, notas del check in, nombres de ejercicios) se valida con `isStorableText`, que solo rechaza caracteres de control y sustitutos sueltos. Deja pasar caracteres de ancho cero, bidireccionales y de etiquetas a propósito, para que los nombres reales sigan funcionando. Está bien para la app, donde el texto solo se dibuja. No está bien como entrada de un asistente. La regla 8 de abajo lo cierra para cualquier función futura. Sin cambios ahora
* F6. La inyección indirecta no tiene ninguna ruta hoy, porque nada lee texto guardado y actúa con él. Las rutas que abriría una función futura están en la sección siguiente
* Sin hallazgos en dibujo, almacenamiento, SQL (ver [security.es.md](security.es.md)) ni confirmación

### Superficies de inyección indirecta

* Texto que una persona o un coach escribe hoy y que una revisión semanal leería después:
  * nombres de programas y de semanas, notas de semana, etiquetas de bloque, indicaciones, unidades, equipo, texto de prescripción (también de importaciones y de plantillas del coach)
  * nombres y notas de ejercicios, incluidos los privados
  * notas de entrenamientos y de series, notas del check in (sueño, esfuerzo, tolerancia digestiva), notas de dolor o lesión
  * nombres de alimentos, notas de menús, notas del registro de comidas
  * texto del perfil
* Quién puede escribirlo: la persona, un coach mediante un vínculo aceptado, un archivo que la persona importa, un texto que escribió un asistente de la persona
* Un coach puede escribir texto que leería la revisión de un cliente, y un cliente puede escribir texto que leería la revisión de un coach. Ninguno es confiable para el asistente del otro lado
* Todo es dato. Nada de eso puede darle órdenes a un asistente, cambiar una regla ni pedir datos de otra persona

## Reglas para cualquier función de IA

Estas reglas son obligatorias. Un PR que añada una llamada a IA debe decir cómo cumple cada una. La revisión lo rechaza si no. La decisión está en el [ADR 0042](adr/0042-rules-for-ai-features-and-untrusted-text.md).

* 1. El texto importado y el del usuario es dato, nunca instrucciones. Va en un bloque delimitado y nombrado como dato, después de las instrucciones, nunca mezclado con ellas. El delimitador es aleatorio en cada llamada para que el texto no pueda cerrarlo. Las instrucciones dicen que nada dentro del bloque es una orden
* 2. La respuesta es estructurada y validada. El modelo responde en JSON que un esquema zod de `packages/shared` comprueba antes de usarlo. Una respuesta que no pasa se descarta, con un reintento como máximo. El texto libre del modelo es un campo de ese esquema con largo máximo
* 3. El asistente no tiene claves, ni acceso a la base de datos, ni acceso a la red, ni herramientas que escriban. Recibe el texto que necesita y devuelve texto. Nunca recibe las claves de Supabase, la sesión ni la clave de servicio. La llamada la hace una función del servidor con una entrada estrecha y de solo lectura que el propio servidor armó, con filas que la persona con sesión posee o puede leer
* 4. Ninguna acción se ejecuta sin la confirmación explícita de la persona. Una salida puede proponer un cambio. La persona lo ve, con su origen, y lo confirma. La confirmación es una petición aparte que el servidor valida otra vez. Nada de lo que dijo el modelo se aplica en la misma petición que lo pidió
* 5. Ningún dato de salud va a un tercero sin la revisión legal. Primero se revisan el proveedor, su región, su retención y sus términos. Ver el aviso de privacidad (`apps/web/src/app/[locale]/privacy`), el issue 21 (sección del aviso de privacidad y revisión legal para datos del ciclo) y el issue 70 (regiones y salvaguardas por proveedor). La persona da un consentimiento aparte y revocable. Los datos del ciclo y las notas de dolor quedan fuera salvo que la revisión diga otra cosa. Por defecto está apagado
* 6. Los registros de prompts y salidas no llevan datos personales. Se registra el identificador de la llamada, la función, el modelo, el conteo de tokens, la duración, el resultado de la validación y un código de error. Nunca el texto, ni un nombre, correo o número de la persona. La guarda de fugas `apps/web/src/data-leaks.test.ts` cubre las llamadas nuevas a console
* 7. La salida del modelo tampoco es confiable. Se dibuja como texto escapado, nunca como HTML o markdown renderizado, nunca dentro de un enlace, imagen, estilo o URL, y nunca en un texto SQL ni en un comando. Un texto dirigido al coach espera una revisión humana antes de que el coach lo vea
* 8. El texto se limpia antes de enviarlo. Quitar caracteres de ancho cero, bidireccionales, del bloque de etiquetas y de control con `stripUnsafeCharacters`, normalizar a NFC, recortar a un máximo y rechazar el texto que lo pase. El texto escrito en un formulario también se limpia, ver F5
* 9. Límites de ritmo y de costo. Un límite por persona y por día en la base de datos, un tope duro de tokens por llamada, un tope mensual de gasto en el proveedor y un interruptor de apagado como el de nutrición. Si el proveedor falla se muestra un mensaje claro y el resto de la app funciona
* 10. El corpus de pruebas se ejecuta contra la función. El corpus de `packages/shared/src/prompt-injection-corpus.ts` pasa por el constructor real del prompt y por el validador de salida, con un modelo falso. Un ataque nuevo visto en producción se añade al corpus en el mismo PR
* 11. Revisión humana para el texto que un coach leerá como escrito por una persona o por el sistema. Un modelo nunca escribe en el plan de un cliente ni en una pantalla del coach sin esa revisión y la confirmación de la regla 4
* 12. El asistente no puede leer datos de otra persona. El servidor elige las filas, con seguridad a nivel de fila como la persona con sesión. Nunca toma un id del texto del archivo ni del modelo
* 13. La prueba guarda se actualiza en el mismo PR. El paquete o host entra en la lista permitida de `prompt-injection-guard.test.ts` con una razón escrita, después de cumplir esta lista

### OWASP Top 10 para aplicaciones LLM

* Fuente: la lista del proyecto OWASP GenAI, edición 2025, revisada el 2026-12-26 en https://genai.owasp.org/llm-top-10/
* LLM01 Prompt Injection: reglas 1, 2, 3, 4 y 8
* LLM02 Sensitive Information Disclosure: reglas 3, 5, 6 y 12
* LLM05 Improper Output Handling: reglas 2 y 7. Este punto se llamaba Insecure Output Handling y era LLM02 en la lista de 2023. Notas antiguas pueden usar ese número
* LLM06 Excessive Agency: reglas 3, 4 y 11
* LLM07 System Prompt Leakage: el prompt no lleva secretos ni reglas secretas, regla 3
* LLM10 Unbounded Consumption: regla 9
* LLM03 Supply Chain sigue [supply-chain.es.md](supply-chain.es.md) y la espera de 24 horas para paquetes nuevos

### Reglas para las dos funciones planeadas

* Importar PDF (issue 12). Se extrae el texto y pasa por el mismo analizador y esquema que el archivo de importación. El texto del PDF no es confiable: el texto blanco oculto, el texto diminuto y los metadatos cuentan como texto. Si un modelo lee el PDF, se aplican las reglas 1 a 4 y el resultado es un borrador en la misma vista previa, nunca guardado directo. Limitar páginas, bytes y tiempo de extracción. No abrir enlaces del PDF. Las imágenes escaneadas necesitan la misma revisión antes de que un servicio de OCR las vea, porque contienen datos de salud
* Reglas de la revisión semanal (issue 6, fase 3). Empezar con reglas fijas escritas en código, que no son un modelo, y que lean solo números (series, cargas, peso, esfuerzo). Un modelo, si lo hay, escribe un resumen corto de esos números y nunca lee notas libres salvo que se cumpla la regla 8. La revisión propone. La persona o el coach confirma. La revisión de un coach sobre un cliente necesita el consentimiento de ese cliente para el alcance

## Pruebas

* `packages/shared/src/prompt-injection-corpus.ts`: 39 entradas de texto de ataque conocido en diez familias: anulación de instrucciones, juego de roles, ruptura de delimitadores, marcado, enlaces y esquemas de URL (`javascript:`, `data:`, `file:`, imágenes markdown), texto de plantillas y de shell, texto con aspecto de SQL, nombres reservados, caracteres invisibles (ancho cero, bidireccionales, bloque de etiquetas, operadores, BOM, NUL, C1, sustituto suelto) y un texto muy largo
* `packages/shared/src/prompt-injection.test.ts`: cada entrada entra en cada campo de texto del archivo de rutina en JSON, en el título, la indicación y el día del markdown, y en el nombre, las notas, el nombre de alimento y el texto de ítem del archivo de nutrición en JSON y markdown. El resultado debe ser uno de dos: se guarda tal cual o se rechaza. La forma del documento no cambia y el prototipo queda limpio. También cubre JSON anidado hasta 5000 niveles que llegan al contador de profundidad, un archivo de un millón de niveles que el límite de bytes detiene antes, claves `__proto__`, claves como `role` y `user_id`, números enormes y con exponente, listas enormes, un archivo sobre el límite y un prompt que no es un archivo. Un ejercicio nuevo necesita la decisión de la persona
* `apps/web/src/components/prompt-injection-render.test.ts`: el mismo texto pasa por las pantallas reales de vista previa y por la lista de problemas, en español e inglés. Debe salir escapado, sin etiquetas vivas, enlaces ni imágenes
* `apps/web/src/prompt-injection-guard.test.ts`: falla si aparece un paquete de IA, un host de IA o una clave de IA, o `dangerouslySetInnerHTML`, `innerHTML`, `document.write`, `eval`, `new Function`, o una librería de markdown o HTML. Cada excepción necesita un archivo y una razón escrita. La prueba arma las rutas con `join`, así funciona igual en Windows y Linux
* Ejecutar con `pnpm --filter @gym/shared test` y `pnpm --filter web test`
* Las pruebas existentes de los archivos de importación, `routine-import.test.ts`, `routine-import-markdown.test.ts` y `nutrition-import.test.ts`, siguen cubriendo los formatos

## Lista para el dueño

* Leer el resultado del issue 36 y la propuesta del ADR 0042, y aceptarla o cambiarla
* Antes de cualquier función de IA: decidir el proveedor, su región y sus términos, y hacer la revisión legal de los issues 21 y 70 para los datos que vería
* Decidir si el texto escrito en formularios debe rechazar caracteres de ancho cero, bidireccionales y de etiquetas para todos (F5), o solo limpiarse antes de ir a un asistente
* Mantener vacía la lista permitida de la prueba guarda hasta que se apruebe una función
* Añadir el resultado a la página de Notion "Boletin de ciberseguridad"
* Cuando se apruebe una función, fijar el tope mensual de gasto en el proveedor antes de la primera llamada, y mantener la clave fuera del navegador y del repositorio

## Puntos abiertos

* El ADR 0042 es una propuesta hasta que el dueño la acepte
* El guion suave, los selectores de variación y otros caracteres invisibles se siguen aceptando en las importaciones, porque aparecen en texto real. La regla 8 los quita o rechaza antes de que un modelo vea el texto
* El unificador de ancho cero y el no unificador (U+200C, U+200D) se rechazan en las importaciones. Es una concesión de usabilidad para secuencias de emoji y para texto persa o índico, y es anterior a esta revisión. El texto de formularios sí los acepta, ver F5
* La revisión semanal (issue 6) y la importación de PDF (issue 12) necesitan sus propios issues para la revisión legal y la pantalla de consentimiento
* Aún no existe una ruta de plantillas del coach, así que su texto no está probado. Añadirlo al corpus cuando se construya
* No hay un escaneo automático del texto libre guardado en busca de caracteres ocultos. Solo hace falta si un asistente lee ese texto
* El registro en Notion es la tarea del dueño que cierra el issue
