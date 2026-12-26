Español: [emotes.es.md](emotes.es.md)

# Sports emote set

* Brief for the artist, license checklist, usage rules and technical plan for the emote set of issue 9
* No image is in the repository and none is used in the app. The license status is not settled
* The local folder with the current examples is excluded from git and is never committed or copied
* Related: the illustrated, personalised avatar of issue 85

## Brief for the artist

* Style: chibi, thick outline, flat colors with soft gradients, close to the current examples
* Ten emotes, all with original sports outfits:
  * New personal record, with a medal that says GG
  * Session completed
  * Lifting with a barbell
  * Tired and sweating
  * Hydrating
  * Rest day and sleep
  * Running
  * Mobility and stretching
  * Meal and shake
  * Caring for a discomfort
* The discomfort care emote has a calm tone: relaxed face, gentle posture, no anger and no tears
* Avoid outfits that look like characters from other companies' games or films:
  * No signature hats, masks, goggles or color combinations that identify another character
  * Use plain sportswear: tank tops, shorts, headbands, sneakers, wristbands
* Delivery format:
  * Layered or vector source files, so the outfits can be adapted later
  * SVG for each emote, plus optimized WebP in several sizes
  * Transparent background, same canvas size and same outline weight across the set
* The artist may propose small changes to the list if the poses read better

## License checklist

* This is not legal advice. A lawyer reviews the final text before any image is committed
* The owner gets all of this in writing from the artist:
  * Commercial use inside the app
  * Right to modify, crop, recolor and animate
  * Distribution inside an app used by other people
  * Credit: whether it is required and how it is shown
  * Duration: perpetual or limited, and what happens when it ends
  * Exclusivity: whether the artist can sell the same designs to others
  * Right to adapt the style for the personalised avatar of issue 85
  * Rights over the source files and over derived works
  * Whether the license can be transferred if the project changes hands
* The signed document is stored privately, never in this repository
* Until it exists: no image, no copy, no screenshot in a commit, PR or issue

## Usage rules in the app

* Where they appear:
  * Empty states
  * Achievements
  * Celebrations
  * Reminders
* Where they never appear:
  * As a reproach for not training
  * On pain screens with an angry or crying face
* Motion: the preference for reduced motion is respected, the image is static in that case
* Alt text in Spanish and English for every emote
* Decorative use hides the image from screen readers
* Images never block painting: sizes are set, loading is lazy when below the fold

## Technical plan for later

* Asset folder: `apps/web/public/emotes/`, one folder per emote with the SVG and the WebP sizes
* Export sizes: 64, 128, 256 and 512 pixels wide in WebP, SVG as the main source
* Alt text keys in next-intl, in `es` and `en`, for example `emotes.recordMedal.alt`
* Small component that picks the size, sets width and height and reads the alt key
* Optional light animation with CSS, Lottie or Rive
  * Off when reduced motion is on
  * Loaded after the first paint
* Checks before merge: license on file, alt keys in both languages, weight of each file reviewed
