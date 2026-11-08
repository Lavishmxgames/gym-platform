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
