import { formatDuration, formatDurationShort, durationMonths, courseWorkload, PROGRAM_DURATIONS } from "./duration.js";

describe("formatDuration", () => {
  it.each([
    [15, "15 days"],
    [30, "1 month"],
    [60, "BCA Special (120 hours)"],
    [90, "3 months"],
    [180, "6 months"],
  ])("says %i days as “%s”", (days, text) => {
    expect(formatDuration(days)).toBe(text);
  });

  it("accepts the number as text, as it arrives from forms", () => {
    expect(formatDuration("90")).toBe("3 months");
  });

  it("leaves other lengths as days", () => {
    expect(formatDuration(45)).toBe("45 days");
    expect(formatDuration(7)).toBe("7 days");
    expect(formatDuration(365)).toBe("365 days");
    expect(formatDuration(1)).toBe("1 day");
  });

  it("offers 3 months, 6 months and BCA Special — no 1 or 2 months", () => {
    expect(PROGRAM_DURATIONS.map(formatDuration)).toEqual(["3 months", "6 months", "BCA Special (120 hours)"]);
    expect(formatDurationShort(60)).toBe("BCA Special · 120 hrs");
    expect(formatDurationShort(90)).toBe("3 months");
  });

  it("counts BCA Special in hours: no months, a 120-hour workload", () => {
    expect(durationMonths(60)).toBe(0);
    expect(durationMonths(180)).toBe(6);
    expect(courseWorkload(60)).toBe("PT120H");
    expect(courseWorkload(90)).toBe("P90D");
    expect(courseWorkload(null)).toBe("");
  });

  it("gives nothing for no duration", () => {
    for (const none of [null, undefined, 0, "", "abc", -5]) expect(formatDuration(none)).toBe("");
  });
});
