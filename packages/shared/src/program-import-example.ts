// A small, made up routine in the canonical format. The screen puts it inside the prompt that a person can give to Claude (or any
// other tool) so the answer has the right shape. It is data, not a recommendation, and the test keeps it valid.

export const ROUTINE_FORMAT_EXAMPLE = JSON.stringify(
  {
    version: 1,
    name: "Example block",
    goal: "Short example of the format",
    weeks: 4,
    phases: [
      { name: "Strength", kind: "strength", firstWeek: 1, lastWeek: 3 },
      { name: "Deload", kind: "deload", firstWeek: 4, lastWeek: 4 },
    ],
    weekLabels: ["2-8 Jan", "9-15 Jan", "16-22 Jan", "23-29 Jan"],
    weekNotes: [null, null, null, "Deload week: lighter loads, same movement"],
    weekRunKm: [10, 12, 14, 8],
    coreLevels: [1, 1, 2, 1],
    sessions: [
      {
        weekday: 1,
        title: "Legs",
        sections: [
          {
            label: "Warm up, 10 min",
            kind: "warmup",
            exercises: [{ name: "Easy bike", fixed: { text: "10 min" }, cue: "Nose breathing only" }],
          },
          {
            label: "Strength",
            kind: "strength",
            exercises: [
              { name: "Back squat", loadType: "percent_1rm", progression: "squat", equipment: "Barbell", barKg: 20, cue: "Hips below the knees" },
              { name: "Split squat", loadType: "rpe", fixed: { sets: 3, reps: [6, 8], rpe: 8 }, perSide: true, unit: "per leg" },
              { name: "Pull-up", fixed: { sets: 3, reps: [5, 8], fixedKg: 5 } },
            ],
          },
          {
            // A superset: two exercises done back to back, 3 rounds, one rest of 90 seconds after each round
            label: "Accessories",
            kind: "strength",
            groups: [{ label: "A", rounds: 3, restSeconds: 90 }],
            exercises: [
              { name: "Dumbbell row", fixed: { sets: 3, reps: [8, 10] }, perSide: true, group: "A" },
              { name: "Push-up", fixed: { sets: 3, reps: 12 }, group: "A" },
            ],
          },
        ],
      },
      {
        weekday: 3,
        title: "Run",
        kind: "run",
        sections: [{ label: "Run", kind: "sprint", exercises: [{ name: "Easy run", progression: "run" }] }],
      },
    ],
    progressions: {
      squat: [
        { sets: 5, reps: 5, percent1rm: 70, restSeconds: 180 },
        { sets: 5, reps: 5, percent1rm: 72.5, restSeconds: 180 },
        { sets: 5, reps: 3, percent1rm: 80, restSeconds: 180 },
        { sets: 3, reps: 5, percent1rm: 60, restSeconds: 120 },
      ],
      run: [{ text: "5 km easy" }, { text: "6 km easy" }, { text: "7 km easy" }, { text: "4 km easy" }],
    },
  },
  null,
  2,
);

// The same routine in markdown, the format the prompt asks an assistant for. A test checks that it reads to exactly the same
// model as the JSON above, so the two examples cannot drift apart.
export const ROUTINE_FORMAT_EXAMPLE_MARKDOWN = `# Example block

goal: Short example of the format
weeks: 4

## Phases

| phase | kind | weeks |
| --- | --- | --- |
| Strength | strength | 1-3 |
| Deload | deload | 4 |

## Weeks

| week | label | run km | core | note |
| --- | --- | --- | --- | --- |
| 1 | 2-8 Jan | 10 | 1 | |
| 2 | 9-15 Jan | 12 | 1 | |
| 3 | 16-22 Jan | 14 | 2 | |
| 4 | 23-29 Jan | 8 | 1 | Deload week: lighter loads, same movement |

## Monday: Legs

### Warm up, 10 min

kind: warmup

* Easy bike | text: 10 min | cue: Nose breathing only

### Strength

kind: strength

* Back squat | table squat | equipment: Barbell | bar: 20 | cue: Hips below the knees
* Split squat | 3 x 6-8 @ RPE 8 | per side | unit: per leg
* Pull-up | 3 x 5-8 + 5 kg

### Accessories

kind: strength

* group: A | rounds: 3 | rest: 90 s
* Dumbbell row | 3 x 8-10 | per side | group: A
* Push-up | 3 x 12 | group: A

## Wednesday: Run

kind: run

### Run

kind: sprint

* Easy run | table run

## Progressions

### squat

| week | sets | reps | % | rest |
| --- | --- | --- | --- | --- |
| 1 | 5 | 5 | 70 | 180 |
| 2 | 5 | 5 | 72.5 | 180 |
| 3 | 5 | 3 | 80 | 180 |
| 4 | 3 | 5 | 60 | 120 |

### run

| week | text |
| --- | --- |
| 1 | 5 km easy |
| 2 | 6 km easy |
| 3 | 7 km easy |
| 4 | 4 km easy |
`;
