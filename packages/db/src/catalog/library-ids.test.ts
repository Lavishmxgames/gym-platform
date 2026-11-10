import { exerciseEquipmentIds, exerciseMuscleIds } from "@gym/shared";
import { describe, expect, it } from "vitest";
import { equipmentIds, muscleIds, newExercises } from "./exercises-2026-11";

// The library screen filters by the identifiers of packages/shared. They must stay equal to the ones the catalog uses, or a
// filter would miss exercises or offer a value no exercise has.
describe("the identifiers of the library screen", () => {
  it("are the same as the ones of the public catalog", () => {
    expect([...exerciseEquipmentIds].sort()).toEqual([...equipmentIds].sort());
    expect([...exerciseMuscleIds].sort()).toEqual([...muscleIds].sort());
  });

  it("cover every equipment and muscle the catalog entries use", () => {
    const equipment: readonly string[] = exerciseEquipmentIds;
    const muscles: readonly string[] = exerciseMuscleIds;
    for (const entry of newExercises) {
      expect(equipment).toContain(entry.equipment);
      for (const muscle of entry.muscles) expect(muscles).toContain(muscle);
    }
  });
});
