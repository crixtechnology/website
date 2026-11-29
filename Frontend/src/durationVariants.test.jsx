import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { UserContext } from "./context/UserContext.jsx";
import { TrainingInternship } from "./pages/pages.jsx";
import { groupVariants } from "./utils/variants.js";
import * as api from "./services/api.js";

// One domain offered in several durations: tracks the admin gives the same
// group are grouped (groupVariants — the home page's card switch and a track
// page's "other durations" links). The Training + Internship page shows a card
// per domain with duration pills: 3 months, 6 months, Stipend, BCA Special
// (120 hours, stored as 60 days — utils/duration.js).
jest.mock("./services/api.js");
global.IS_REACT_ACT_ENVIRONMENT = true;

const track = (title, slug, durationDays, extra = {}) => ({
  _id: slug, slug, title, type: "internship", desc: "Learn things.", points: [], durationDays,
  tiers: [{ tier: "basic", price: 1000, discountPercent: 0, features: [] }], ...extra,
});

describe("groupVariants", () => {
  it("puts a group's tracks together, shortest first, in the order groups first appear", () => {
    const groups = groupVariants([
      track("MERN 3M", "mern-3", 90, { group: "MERN" }),
      track("Android", "android", 30),
      track("MERN BCA", "mern-bca", 60, { group: " mern " }),
    ]);
    expect(groups.map((g) => g.variants.map((v) => v.slug))).toEqual([["mern-bca", "mern-3"], ["android"]]);
  });

  it("never merges tracks without a group", () => {
    expect(groupVariants([track("A", "a", 30), track("B", "b", 30)])).toHaveLength(2);
  });
});

describe("the Training + Internship page", () => {
  let container;
  let root;
  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    jest.resetAllMocks();
    api.getMyWallet.mockResolvedValue({ ok: false });
    api.getOpenings.mockResolvedValue({ ok: false, openings: [] });
    // The page shuffles its cards; this value keeps them in the order given.
    jest.spyOn(Math, "random").mockReturnValue(0.9999);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); });

  const renderPage = async (courses) => {
    api.getCourses.mockResolvedValue({ ok: true, courses });
    await act(async () => {
      root.render(
        <UserContext.Provider value={{ user: null, isLoggedIn: false }}>
          <MemoryRouter><TrainingInternship /></MemoryRouter>
        </UserContext.Provider>
      );
    });
  };
  const titles = () => [...container.querySelectorAll("#programs .card h3")].map((h) => h.textContent);

  it("shows one card per domain, with a switch over its durations", async () => {
    await renderPage([
      track("MERN — 3 Months", "mern-3", 90, { group: "MERN", startingFrom: "2nd week of January" }),
      track("MERN BCA", "mern-bca", 60, { group: "MERN", startingFrom: "15 December" }),
      track("Android", "android", 90),
    ]);
    const cards = () => [...container.querySelectorAll("#programs .card")];
    expect(cards()).toHaveLength(2);
    const opts = () => [...cards()[0].querySelectorAll(".duration-opt")];
    expect(opts().map((b) => b.textContent)).toEqual(["3 months", "BCA Special · 120 hrs"]);
    const fact = (card, name) => [...card.querySelectorAll(".job-facts > div")].find((d) => d.querySelector("dt").textContent === name);
    // Opens on 3 months.
    expect(opts()[0].getAttribute("aria-pressed")).toBe("true");
    expect(fact(cards()[0], "Duration").querySelector("dd").textContent).toBe("3 months");
    expect(fact(cards()[0], "Starts on").querySelector("dd").textContent).toBe("2nd week of January");
    await act(async () => { opts()[1].click(); });
    expect(fact(cards()[0], "Duration").querySelector("dd").textContent).toBe("BCA Special (120 hours)");
    expect(fact(cards()[0], "Starts on").querySelector("dd").textContent).toBe("15 December");
    expect(cards()[0].querySelector("a.see-more-btn").getAttribute("href")).toBe("/programs/mern-bca");
    expect(cards()[1].querySelector(".duration-switch")).toBeNull();
    expect(fact(cards()[1], "Starts on")).toBeUndefined();
  });

  it("tags the stipend one when two options share a length", async () => {
    await renderPage([
      track("Web 3M", "web-3", 90, { group: "Web" }),
      track("Web 6M", "web-6", 180, { group: "Web" }),
      track("Web 6M Stipend", "web-6s", 180, { group: "Web", stipend: "₹3,000/month" }),
    ]);
    const opts = [...container.querySelectorAll("#programs .duration-opt")];
    // The stipend one is just "Stipend", last.
    expect(opts.map((b) => b.textContent)).toEqual(["3 months", "6 months", "Stipend"]);
    expect(opts[2].getAttribute("aria-label")).toBe("6 months with stipend");
  });

  it("orders the pills: other lengths, Stipend, then BCA Special — a plain pill, no popup", async () => {
    await renderPage([
      track("Web BCA", "web-bca", 60, { group: "Web" }),
      track("Web 3M", "web-3", 90, { group: "Web" }),
      track("Web 6M", "web-6", 180, { group: "Web" }),
      track("Web 6M Stipend", "web-6s", 180, { group: "Web", stipend: "₹3,000/month" }),
    ]);
    const card = () => container.querySelector("#programs .card");
    const opts = () => [...card().querySelectorAll(".duration-switch > .duration-opt")];
    expect(opts().map((b) => b.textContent)).toEqual(["3 months", "6 months", "Stipend", "BCA Special · 120 hrs"]);
    expect(card().querySelector(".duration-pop, .duration-opt--group")).toBeNull();
    await act(async () => { opts()[3].click(); });
    expect(opts()[3].getAttribute("aria-pressed")).toBe("true");
    expect(card().querySelector("a.see-more-btn").getAttribute("href")).toBe("/programs/web-bca");
  });

  it("opens on the first pill, not BCA Special, when there is no 3-month length", async () => {
    await renderPage([
      track("Web BCA", "web-bca", 60, { group: "Web" }),
      track("Web 6M", "web-6", 180, { group: "Web" }),
    ]);
    const opts = [...container.querySelectorAll("#programs .duration-opt")];
    expect(opts.map((b) => b.textContent)).toEqual(["6 months", "BCA Special · 120 hrs"]);
    expect(opts.map((b) => b.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
  });

  it("has no filter bar: every program shows, each card naming its own length", async () => {
    await renderPage([
      track("Web", "web-bca", 60), track("Data 3M", "data-3", 90), track("Any length", "any", null),
    ]);
    expect(container.querySelector("#programs .filter-pills")).toBeNull();
    expect(titles()).toEqual(["Web — BCA Special (120 hours)", "Data 3M — 3 months", "Any length"]);
  });
});
