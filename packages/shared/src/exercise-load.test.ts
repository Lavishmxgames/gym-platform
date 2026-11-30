import { describe, expect, it } from "vitest";
import { takesNoLoad, usesExternalLoad } from "./exercise-load";
import { exerciseEquipmentIds } from "./exercise-library";

const bar = "00000000-0000-4000-8000-000000000001";

describe("usesExternalLoad (issue 315)", () => {
  it.each(["barbell", "dumbbell", "machine", "cable", "trap_bar", "sled", "kettlebell", "ez_bar", "landmine", "sandbag", "medicine_ball"])("reads %s as an external load", (equipment) => {
    expect(usesExternalLoad({ equipment }, "total")).toBe(true);
  });

  it("keeps every other equipment of the list as it reads today", () => {
    const others = exerciseEquipmentIds.filter((equipment) => !usesExternalLoad({ equipment }));
    expect(others).toEqual([
      "bodyweight", "box", "band", "bench", "pull_up_bar", "dip_bars", "ab_wheel", "hyperextension_bench", "foam_roller", "bike",
      "jump_rope", "battle_rope", "cones", "agility_ladder", "hurdle", "wall", "pool", "hill",
    ]);
  });

  it("takes a usual bar or a weighted default rule as an external load", () => {
    expect(usesExternalLoad({ equipment: null, default_bar_id: bar })).toBe(true);
    for (const rule of ["per_dumbbell", "combined", "sled"]) expect(usesExternalLoad({ equipment: "box", default_load_rule: rule })).toBe(true);
    expect(usesExternalLoad({ default_load_rule: "total" })).toBe(false);
  });

  it("takes the weighted rule of the line, even without exercise data", () => {
    for (const rule of ["per_dumbbell", "combined", "sled"]) expect(usesExternalLoad(undefined, rule)).toBe(true);
    expect(usesExternalLoad(undefined, "total")).toBe(false);
  });

  it("never calls a load external when it is the body", () => {
    expect(usesExternalLoad({ equipment: "machine" }, "added_to_bodyweight")).toBe(false);
    expect(usesExternalLoad({ equipment: "dumbbell", default_load_rule: "added_to_bodyweight" }, "total")).toBe(false);
    expect(usesExternalLoad({ equipment: "bodyweight", default_bar_id: bar })).toBe(false);
  });

  it("says nothing about an exercise with no data or free text equipment", () => {
    expect(usesExternalLoad(undefined)).toBe(false);
    expect(usesExternalLoad({ equipment: null, default_bar_id: null, default_load_rule: null })).toBe(false);
    expect(usesExternalLoad({ equipment: "a big rock" })).toBe(false);
  });
});

describe("work with no load (issue 338)", () => {
  it("is a bike or a rope with no rule or bar that names a load", () => {
    for (const equipment of ["bike", "jump_rope", "battle_rope"]) expect(takesNoLoad({ equipment }, "total")).toBe(true);
    expect(takesNoLoad({ equipment: "bodyweight" }, "total")).toBe(false);
    expect(takesNoLoad(undefined, "total")).toBe(false);
    expect(takesNoLoad({ equipment: "bike" }, "added_to_bodyweight")).toBe(false);
    // A set of the history with no stored rule names neither a weight nor the body (issue 344)
    expect(takesNoLoad({ equipment: "bike" }, "unknown")).toBe(true);
    expect(takesNoLoad({ equipment: "bodyweight" }, "unknown")).toBe(false);
    expect(takesNoLoad({ equipment: "bike", default_load_rule: "sled" }, null)).toBe(false);
    expect(takesNoLoad({ equipment: "jump_rope", default_bar_id: "x" }, "total")).toBe(false);
  });
});
