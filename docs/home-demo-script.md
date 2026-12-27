Español: [home-demo-script.es.md](home-demo-script.es.md)

# Home page demo video: script

Issue 204. Decisions are in the ADR 0014 addendum of 2026-12-27 (demo video).

## Goal

About 40 seconds, no sound, on a phone sized screen (390 by 844 CSS pixels). It shows three things: how a set is logged, how an exercise is added to an open workout, and where the progress shows. It claims nothing that is not built.

## Screens it depends on

If one of these changes in a way a person would notice, record the video again.

* Today with the workout card and the button "Start workout"
* The open workout, with the form of a set and the button "Save set of {exercise}"
* The link "Add an exercise outside the routine" of the open workout
* The progress page, with the chart of one exercise and its values written beside it

## Shot list

| Time | What is shown | Caption (en) |
| --- | --- | --- |
| 0:00 to 0:05 | Today open, the workout card of the day | You open Today and see the session that is due. |
| 0:05 to 0:09 | A tap on "Start workout" | One button starts the workout. |
| 0:09 to 0:21 | First exercise: the weight and the repetitions are typed, "Save set" is pressed, the set appears in the list. A second set with a different weight | You write down each set as you did it, even if it differs from the plan. |
| 0:21 to 0:30 | "Add an exercise outside the routine", an exercise is chosen and one set is saved | You can add an exercise that was not in the plan. It is kept apart from the prescribed ones. |
| 0:30 to 0:34 | The workout is finished and the summary shows | You finish the workout. |
| 0:34 to 0:42 | The progress page, the chart of the exercise with the values beside it | Your progress, with the values written next to the chart. |

Pace: a tap every second or two at most, a pause of one second after each screen change, no fast scroll, no flashing. The finger is not drawn.

## Transcript (en)

You open Today and see the session that is due. One button starts the workout. You write down each set as you did it, even if it differs from the plan. You can add an exercise that was not in the plan, and it is kept apart from the prescribed ones. You finish the workout and open Progress: a chart per exercise, with the values written next to it.

## Data to prepare

All invented, on the test project (gym-QAE), never on gym-dev. The owner prepares the account. The agent never asks for or keeps a password.

* An account of the test project with a name like "Demo", an invented email at a domain that does not exist, and no real person's data
* One program with a session called "Strength A" and three exercises: back squat, bench press, barbell row
* About eight earlier sessions of back squat on different weeks, so the chart has a line with visible points (invented loads from 60 to 82.5 kg)
* One exercise in the library to add as the extra one, for example "Plank"
* Interface language: one recording in Spanish and one in English, from the same account with the language changed

## How it is recorded

* A browser window of 390 by 844 CSS pixels at a density of 2, with a clean profile and the account above. Without the toolbar, the address bar and notifications
* The recording tool does not touch the application: it only films the window
* Convert with `ffmpeg` to MP4 (H.264, `yuv420p`, `-movflags +faststart`) and WebM (VP9), 24 frames per second, `-an -map_metadata -1`. Poster: one frame of Today as WebP
* Budget: 45 seconds, 1.5 MB per file, 3 MB per language, poster 60 KB
* Review frame by frame for an email, a real name or a notice that could show: none must appear
* After recording: delete or reset the demo account and its history

## Files that will be added

* `apps/web/public/videos/home/demo-es.mp4`, `demo-es.webm`, `demo-es.vtt`, `demo-es-poster.webp`
* `apps/web/public/videos/home/demo-en.mp4`, `demo-en.webm`, `demo-en.vtt`, `demo-en-poster.webp`
* A section of the home page and the texts under `Home.demo`, in the build PR

## Done when

* The video plays on a phone and on desktop, by tap or click only, and can be paused and turned fullscreen with the keyboard
* The captions menu shows the track and the transcript is under the video
* Layout shift 0 at 320, 390, 768, 1280 and 1440 px, with the video not played
* The page weight with the video not played grows only by the poster
* The tests of the budget, the files and the CSP pass
