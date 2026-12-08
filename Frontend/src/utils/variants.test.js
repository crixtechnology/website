import { mainVariant } from "./variants.js";

// The page search engines are told to list for a track with several durations.
describe("mainVariant", () => {
  const v = (slug, durationDays) => ({ slug, durationDays, type: "internship", group: "Python" });

  it("picks the 3-month version", () => {
    expect(mainVariant([v("python-bca-special", 60), v("python-6-months", 180), v("python-3-months", 90), v("python-6-months-2", 180)]).slug)
      .toBe("python-3-months");
  });

  it("falls back to the shortest, then the shorter address", () => {
    expect(mainVariant([v("python-6-months-2", 180), v("python-6-months", 180)]).slug).toBe("python-6-months");
    expect(mainVariant([v("python-6-months", 180), v("python-bca-special", 60)]).slug).toBe("python-bca-special");
  });

  it("does not depend on the order it is given", () => {
    const list = [v("b-3-months", 90), v("a-3-months", 90), v("c-6-months", 180)];
    expect(mainVariant(list).slug).toBe(mainVariant([...list].reverse()).slug);
  });

  it("handles nothing to choose from", () => {
    expect(mainVariant([])).toBeNull();
    expect(mainVariant(null)).toBeNull();
  });
});
