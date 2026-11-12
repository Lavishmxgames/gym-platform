import { describe, expect, it } from "vitest";
import { HISTORY, monthOfDay, monthRange, monthsBetween, parseHistoryQuery } from "./index";

const routine = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const months = ["2026-11", "2026-10", "2026-09"];
const known = { routineIds: [routine], months };

describe("parseHistoryQuery", () => {
  it("defaults to everything on the first page", () => {
    expect(parseHistoryQuery({}, known)).toEqual({ month: null, routine: null, page: 1 });
  });

  it("accepts a month and a routine of the person and a page", () => {
    expect(parseHistoryQuery({ mes: "2026-10", rutina: routine, pagina: "3" }, known)).toEqual({ month: "2026-10", routine: routine, page: 3 });
  });

  it("drops hostile or unknown months", () => {
    for (const mes of ["2026-13", "2026-00", "2026-1", "2026-10-01", "2026-10' OR 1=1", "%", "", "2025-01", "9999-12", "2026-10\n", "2026-10 "]) {
      expect(parseHistoryQuery({ mes }, known).month).toBeNull();
    }
  });

  it("drops a routine that is not a uuid of one of the own routines", () => {
    for (const rutina of [other, "not-a-uuid", `${routine}' OR 1=1`, "", "*", "null", `${routine} `]) {
      expect(parseHistoryQuery({ rutina }, known).routine).toBeNull();
    }
    expect(parseHistoryQuery({ rutina: routine.toUpperCase() }, known).routine).toBe(routine);
  });

  it("drops a bad page", () => {
    for (const pagina of ["0", "-1", "1.5", "1e3", "abc", "99999", "", " 2", "2 "]) {
      expect(parseHistoryQuery({ pagina }, known).page).toBe(1);
    }
    expect(parseHistoryQuery({ pagina: "999" }, known).page).toBe(HISTORY.maxPage);
  });

  it("uses the first value of an array or a repeated parameter", () => {
    expect(parseHistoryQuery({ mes: ["2026-09", "2026-10"], rutina: [routine, other], pagina: ["2", "9"] }, known)).toEqual({ month: "2026-09", routine: routine, page: 2 });
    expect(parseHistoryQuery({ mes: ["bad", "2026-10"] }, known).month).toBeNull();
  });

  it("drops the routine when the routines could not be read, and keeps a strict month", () => {
    expect(parseHistoryQuery({ rutina: routine, mes: "2026-10" }, { routineIds: null, months: null })).toEqual({ month: "2026-10", routine: null, page: 1 });
  });
});

describe("months", () => {
  it("builds the range of a month and crosses the year", () => {
    expect(monthRange("2026-11")).toEqual({ from: "2026-11-01", to: "2026-12-01" });
    expect(monthRange("2026-12")).toEqual({ from: "2026-12-01", to: "2027-01-01" });
    expect(monthRange("2026-02")).toEqual({ from: "2026-02-01", to: "2026-03-01" });
    expect(monthRange("nope")).toBeNull();
  });

  it("reads the month of a day", () => {
    expect(monthOfDay("2026-10-31")).toBe("2026-10");
    expect(monthOfDay("x")).toBeNull();
  });

  it("lists every month between two, newest first, and caps it", () => {
    expect(monthsBetween("2025-11", "2026-02")).toEqual(["2026-02", "2026-01", "2025-12", "2025-11"]);
    expect(monthsBetween("2026-02", "2026-02")).toEqual(["2026-02"]);
    expect(monthsBetween("2026-03", "2026-02")).toEqual([]);
    expect(monthsBetween("2000-01", "2026-02", 5)).toHaveLength(5);
    expect(monthsBetween("bad", "2026-02")).toEqual([]);
  });
});
