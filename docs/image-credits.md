Español: [image-credits.es.md](image-credits.es.md)

# Image credits

* Issue 168. Photos shown on the public home page, see ADR 0014
* The owner confirmed the photos are theirs. Nothing here is legal advice and no lawyer reviewed it
* The originals stay in the local folder `Ejemplo referencia/Fotos`, excluded from git. Only the optimized copies are committed

## Published files

* Folder: `apps/web/public/images/home/`, one file per width: `NAME-480.webp`, `NAME-960.webp`, `NAME-1440.webp`
* Format: WebP, quality 70, centered crop to 2:3 portrait, all metadata removed (no EXIF, no GPS, no color profile)
* A test checks the metadata, the size budget and that the page references only files that exist

| Name | Original file name | What it shows | Origin note |
| --- | --- | --- | --- |
| `gym-dumbbell-floor` | `FotoGymPIe.jpg` | Dumbbell on a wooden floor from above, two sneakers at the edges | Owner |
| `gym-barbell-rack` | `Mancuernasgym.jpg` | Rack of barbells in a gym. PRECOR brand visible | Owner |
| `gym-pulleys-bw` | `Pesodiscos.jpg` | Two cable pulleys, black and white | Owner |
| `gym-plates-box` | `pexels-eduardo-cano-photo-co-3550159-7811531.jpg` | Barbell plates on the floor of a training box. LYCAN brand visible | Pexels style name, see below |
| `gym-machines-teal` | `pexels-foadshariyati-29392546.jpg` | Dark teal gym, machines mirrored | Pexels style name, see below |
| `gym-dumbbell-rack` | `pexels-nica-s-photo-235373438-14289784.jpg` | Rack of dark dumbbells, warm tones | Pexels style name, see below |

## Licenses and open points

* The owner confirmed the photos are theirs
* Three file names (eduardo-cano, foadshariyati, nica-s-photo) look like Pexels names. The Pexels License allows use without attribution. The owner should confirm the origin of those three
* The brand names PRECOR and LYCAN are visible in two photos by chance. They can be cropped if the owner prefers
* No recognizable person appears in the published set. One photo shows only the shoes and lower legs of the person who took it
* Another Pexels style photo (`pexels-roodzn-30789702.jpg`) is left out because two people are visible in the background
* No photo of the original set that shows people is published

## How the home page uses them

* Plain `img` with `srcSet` and `sizes`, lazy loading, width and height set. `next/image` is not used because it writes a `style` attribute that the CSP of ADR 0008 does not allow
* Alt text is short, in `es` and `en`, under `Home.photos` in the messages files. The photos add context, so they are not marked as decorative
