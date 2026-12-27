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
| `gym-plates-box` | `pexels-eduardo-cano-photo-co-3550159-7811531.jpg` | Barbell plates on the floor of a training box. LYCAN brand visible | Owner (taken by the owner) |
| `gym-machines-teal` | `pexels-foadshariyati-29392546.jpg` | Dark teal gym, machines mirrored | Owner (taken by the owner) |
| `gym-dumbbell-rack` | `pexels-nica-s-photo-235373438-14289784.jpg` | Rack of dark dumbbells, warm tones | Owner (taken by the owner) |

## Licenses and open points

* The owner confirmed on 2026-12-27 that they took all the photos themselves, including the three with Pexels style file names (eduardo-cano, foadshariyati, nica-s-photo)
* The brand names PRECOR and LYCAN are visible in two photos by chance. The owner decided to keep them, they are not cropped
* No recognizable person appears in the published set. One photo shows only the shoes and lower legs of the person who took it
* Another Pexels style photo (`pexels-roodzn-30789702.jpg`) is left out because two people are visible in the background
* No photo of the original set that shows people is published

## How the home page uses them

* Plain `img` with `srcSet` and `sizes`, lazy loading, width and height set. `next/image` is not used because it writes a `style` attribute that the CSP of ADR 0008 does not allow
* Alt text is short, in `es` and `en`, under `Home.photos` in the messages files. The photos add context, so they are not marked as decorative
* Since issue 203 the page shows three of the six photos at full width: the barbell rack in the hero (loaded with priority, with the headline over a navy gradient), the dumbbell on the floor after the steps and the black and white pulleys before the progress band. The other photos stay in the folder for the next steps of the redesign
* The proxy lets `/images/home/*.webp` through without a locale redirect. Before this, the photos answered with a redirect to a page that does not exist and never showed
