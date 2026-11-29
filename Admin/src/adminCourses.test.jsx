import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { UserContext } from "./context/UserContext.jsx";
import AdminCourses from "./pages/admin/AdminCourses.jsx";
import * as api from "./services/api.js";

// The admin form for Training + Internship tracks (courses were dropped).
jest.mock("./services/api.js");
global.IS_REACT_ACT_ENVIRONMENT = true;

let container;
let root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  jest.resetAllMocks();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.className = "";
});

const q = (sel) => container.querySelector(sel);
const qa = (sel) => [...container.querySelectorAll(sel)];

const base = {
  _id: "c1", slug: "web-dev", type: "internship", title: "Web Development", tag: "Flagship", desc: "Learn to build for the web.",
  points: ["Frontend fundamentals"], tiers: [{ tier: "basic", price: 1000, discountPercent: 0, features: [] }],
  durationDays: null, status: "open", outcomes: [], audience: [], prerequisites: [], faqs: [],
};

// What to add is chosen by the Add button pressed: shut the open form, then open that kind's.
const ADD_BUTTON = { "Training + Internship": "+ Add program card" };
const pick = async (label) => {
  const cancel = qa("form button").find((b) => b.textContent === "Cancel");
  if (cancel) await act(async () => { cancel.click(); });
  await act(async () => { qa(".list-toolbar button").find((b) => b.textContent === ADD_BUTTON[label]).click(); });
};

const ctx = (over = {}) => ({ isLoggedIn: false, isAdmin: false, user: null, ...over });

describe("admin course form", () => {
  const fill = (el, value) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const submit = () => act(async () => { q("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  const renderAdmin = async (entries = [], openings = [], open = true) => {
    api.getAdminToken.mockReturnValue("token");
    api.adminGetCourses.mockResolvedValue({ ok: true, courses: entries });
    api.adminCreateCourse.mockResolvedValue({ ok: true, course: { ...base, _id: "new" } });
    api.adminUpdateCourse.mockResolvedValue({ ok: true, course: base });
    api.adminGetJobOpenings.mockResolvedValue({ ok: true, openings, bank: {} });
    await act(async () => {
      root.render(
        <UserContext.Provider value={ctx({ isLoggedIn: true, isAdmin: true, logout: jest.fn() })}>
          <MemoryRouter><AdminCourses /></MemoryRouter>
        </UserContext.Provider>
      );
    });
    // The form is shut until asked for; most tests here are about the form, so
    // open a blank one.
    if (open) await act(async () => { qa(".list-toolbar button").find((b) => b.textContent === "+ Add program card").click(); });
  };

  it("opens on the lists, with the form behind an Add button, and shuts the form again on Cancel", async () => {
    await renderAdmin([base], [], false);
    expect(q("form.admin-form")).toBeNull();
    expect(qa(".admin-row b").map((b) => b.textContent)).toEqual(["Web Development"]);
    await act(async () => { qa(".list-toolbar button").find((b) => b.textContent === "+ Add program card").click(); });
    expect(q("#courses-title")).not.toBeNull();
    await act(async () => { qa("form button").find((b) => b.textContent === "Cancel").click(); });
    expect(q("#courses-title")).toBeNull();
    // Edit opens it filled in.
    await act(async () => { qa(".admin-row button").find((b) => b.textContent === "Edit").click(); });
    expect(q("#courses-title").value).toBe("Web Development");
  });

  it("filters program cards by duration and search", async () => {
    const card = (id, title, days, group = "") => ({ ...base, _id: id, title, durationDays: days, group });
    await renderAdmin([card("a", "MERN BCA", 60, "MERN"), card("b", "MERN 3M", 90, "MERN"), card("c", "Cyber Security", 90)], [], false);
    const titles = () => qa(".admin-row b").map((b) => b.textContent);
    expect(titles()).toEqual(["MERN BCA", "MERN 3M", "Cyber Security"]);
    const pill = (label) => act(async () => { qa(".filter-pill").find((b) => b.textContent === label).click(); });
    expect(qa(".filter-pill").map((b) => b.textContent)).toEqual(["All", "3 months", "6 months", "BCA Special (120 hours)"]);
    await pill("3 months");
    expect(titles()).toEqual(["MERN 3M", "Cyber Security"]);
    await pill("BCA Special (120 hours)");
    expect(titles()).toEqual(["MERN BCA"]);
    await pill("3 months");
    await act(async () => { fill(q(".admin-search"), "mern"); });
    expect(titles()).toEqual(["MERN 3M"]);
    await pill("6 months");
    expect(titles()).toEqual([]);
    expect(container.textContent).toContain("No program cards match.");
  });

  it("gives every track an Open/Closed switch, apply-only ones too, and tidies the row text", async () => {
    const applyOnly = { ...base, _id: "c2", title: "Python Developer", tag: "", tiers: [], status: "closed" };
    await renderAdmin([base, applyOnly]);
    const row = (title) => qa(".admin-row").find((r) => r.querySelector("b").textContent === title);
    const toggle = (title) => row(title).querySelector("button.status-toggle");
    expect(toggle("Web Development").textContent).toBe("Open");
    expect(toggle("Python Developer").textContent).toBe("Closed");
    // No tag: no stray "Apply-only · · 3 months".
    expect(row("Python Developer").querySelector(".admin-row-meta").textContent).not.toContain("· ·");
    await act(async () => { toggle("Python Developer").click(); });
    expect(api.adminUpdateCourse).toHaveBeenCalledWith("c2", { status: "open" });
    await act(async () => { toggle("Web Development").click(); });
    expect(api.adminUpdateCourse).toHaveBeenCalledWith("c1", { status: "closed" });
  });

  it("copies a card into the form as a new one, so only what differs needs changing", async () => {
    const card = { ...base, durationDays: 30, group: "Web", skills: ["HTML", "CSS"], stipend: "Up to ₹3,000/month", mode: "Remote",
      tiers: [{ tier: "basic", price: 1999, discountPercent: 10, features: ["Live classes"] }] };
    await renderAdmin([card]);
    await act(async () => { qa(".admin-row button").find((b) => b.textContent === "Copy").click(); });
    expect(q("form h3").textContent).toBe("Add a copy of a program card");
    expect(q(".copy-note").textContent).toContain("Web Development");
    expect(q("#courses-title").value).toBe("Web Development");
    expect(q("#ac-duration").value).toBe("30");
    // The older "price + 10% off" loads as an original and a final price.
    expect(q("#plan-basic-original").value).toBe("1999");
    expect(q("#plan-basic-price").value).toBe("1799");
    // Change the length and the price, then Create: a new card, the original untouched.
    await act(async () => {
      const select = q("#ac-duration");
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, "90");
      select.dispatchEvent(new Event("change", { bubbles: true }));
      fill(q("#plan-basic-original"), "6999");
      fill(q("#plan-basic-price"), "4999");
    });
    await submit();
    expect(api.adminUpdateCourse).not.toHaveBeenCalled();
    expect(api.adminCreateCourse).toHaveBeenCalledTimes(1);
    const sent = api.adminCreateCourse.mock.calls[0][0];
    expect(sent).toMatchObject({ title: "Web Development", durationDays: 90, group: "Web", skills: ["HTML", "CSS"], stipend: "Up to ₹3,000/month", mode: "Remote" });
    expect(sent.tiers.find((t) => t.tier === "basic")).toMatchObject({ price: 4999, originalPrice: 6999, discountPercent: 0, features: ["Live classes"] });
    // Saved: the form shuts, back to the list.
    expect(q("#courses-title")).toBeNull();
  });

  it("has one price to set — no Plus or Pro boxes, and no extra page-details section", async () => {
    await renderAdmin();
    expect(q("#plan-basic-price")).not.toBeNull();
    expect(q("#plan-plus-price")).toBeNull();
    expect(q("#plan-pro-price")).toBeNull();
    for (const id of ["#cc-outcomes", "#cc-audience", "#cc-prereq", ".faq-editor"]) expect(q(id)).toBeNull();
    expect(qa("button").map((b) => b.textContent)).not.toContain("+ Add a question");
    await act(async () => { fill(q("#courses-title"), "Cloud Basics"); });
    await act(async () => { fill(q("#plan-basic-price"), "999"); });
    await act(async () => { fill(q("#plan-basic-features"), "Live classes\n\n  Mentor support  "); });
    await submit();
    expect(api.adminCreateCourse).toHaveBeenCalledTimes(1);
    const sent = api.adminCreateCourse.mock.calls[0][0];
    expect(sent.tiers).toEqual([{ tier: "basic", price: 999, originalPrice: null, discountPercent: 0, features: ["Live classes", "Mentor support"] }]);
    expect(sent).toMatchObject({ title: "Cloud Basics", outcomes: [], audience: [], prerequisites: [], faqs: [] });
  });

  it("keeps a card's existing page details when it is edited, though they can't be changed here", async () => {
    await renderAdmin([{ ...base, _id: "c1", outcomes: ["One", "Two"], audience: ["Students"], prerequisites: ["A laptop"], faqs: [{ q: "Q?", a: "A." }] }]);
    await act(async () => { qa("button").find((b) => b.textContent === "Edit").click(); });
    await submit();
    expect(api.adminUpdateCourse.mock.calls[0][1]).toMatchObject({
      outcomes: ["One", "Two"], audience: ["Students"], prerequisites: ["A laptop"], faqs: [{ q: "Q?", a: "A." }],
    });
  });

  it("loads and saves the per-program extras (joining kit, LinkedIn recognition)", async () => {
    await renderAdmin([{ ...base, _id: "c1", joiningKit: true, linkedinRecognition: false }]);
    await act(async () => { qa("button").find((b) => b.textContent === "Edit").click(); });
    const box = (text) => qa("label.check-row").find((l) => l.textContent.trim() === text).querySelector("input");
    expect(box("Joining kit").checked).toBe(true);
    expect(box("LinkedIn recognition").checked).toBe(false);
    await act(async () => { box("LinkedIn recognition").click(); });
    await submit();
    expect(api.adminUpdateCourse.mock.calls[0][1]).toMatchObject({ joiningKit: true, linkedinRecognition: true });
  });

  it("warns that saving drops a card's older Plus or Pro plan, and sends only the one price", async () => {
    const old = { ...base, _id: "c1", tiers: [
      { tier: "basic", price: 1000, discountPercent: 0, features: [] }, { tier: "pro", price: 3000, discountPercent: 0, features: ["1:1 mentoring"] },
    ] };
    await renderAdmin([old]);
    // The list still says what it has.
    expect(qa(".admin-row-meta")[0].textContent).toContain("Basic · Pro · from ₹1,000");
    await act(async () => { qa("button").find((b) => b.textContent === "Edit").click(); });
    expect(container.textContent).toContain("Saving keeps only the one price below and removes those plans.");
    await submit();
    expect(api.adminUpdateCourse.mock.calls[0][1].tiers).toEqual([{ tier: "basic", price: 1000, originalPrice: null, discountPercent: 0, features: [] }]);
  });

  it("takes an original price and a final price, previews the crossed-out price, and checks they make sense", async () => {
    await renderAdmin();
    expect(q("#plan-basic-discount")).toBeNull(); // no % box: the final price is typed as it is
    await act(async () => { fill(q("#courses-title"), "Cyber Security"); });
    await act(async () => { fill(q("#plan-basic-original"), "1999"); });
    // An original price alone has nothing to sit beside.
    await submit();
    expect(container.textContent).toContain("Enter the final price too");
    // It must be the higher of the two.
    await act(async () => { fill(q("#plan-basic-price"), "2499"); });
    expect(q(".price-preview")).toBeNull();
    await submit();
    expect(container.textContent).toContain("The original price must be higher than the final price");
    expect(api.adminCreateCourse).not.toHaveBeenCalled();

    await act(async () => { fill(q("#plan-basic-price"), "1499"); });
    expect(q(".price-preview .price-old").textContent).toBe("₹1,999");
    expect(q(".price-preview").textContent).toContain("₹1,499");
    expect(q(".price-preview .price-off").textContent).toBe("25% off");
    await submit();
    expect(api.adminCreateCourse.mock.calls[0][0].tiers).toEqual([{ tier: "basic", price: 1499, originalPrice: 1999, discountPercent: 0, features: [] }]);
  });

  it("shows the crossed-out price in the list and loads both prices back for editing", async () => {
    await renderAdmin([{ ...base, tiers: [{ tier: "basic", price: 1499, originalPrice: 1999, discountPercent: 0, features: [] }] }]);
    expect(qa(".admin-row-meta")[0].textContent).toContain("₹1,499 (was ₹1,999)");
    await act(async () => { qa("button").find((b) => b.textContent === "Edit").click(); });
    expect(q("#plan-basic-original").value).toBe("1999");
    expect(q("#plan-basic-price").value).toBe("1499");
  });

  describe("duration", () => {
    const choose = (el, value) => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(el, value);
      el.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const internship = { ...base, _id: "i1", type: "internship", title: "Android Internship", tiers: [], durationDays: null };
    const edit = () => act(async () => { qa("button").find((b) => b.textContent === "Edit").click(); });

    it("offers a program exactly 3 months, 6 months or BCA Special (or not set) — no 1 or 2 months", async () => {
      await renderAdmin([internship]);
      await edit();
      const select = q("#ac-duration");
      expect(select.tagName).toBe("SELECT");
      expect([...select.options].map((o) => [o.value, o.textContent])).toEqual([
        ["", "Not set (access never expires)"], ["90", "3 months"], ["180", "6 months"], ["60", "BCA Special (120 hours)"],
      ]);
    });

    it("keeps an old 1-month track's length as current, and gives BCA Special no training months", async () => {
      await renderAdmin([{ ...internship, durationDays: 30, stipend: "₹3,000/month", stipendTrainingMonths: 0 }]);
      await edit();
      expect([...q("#ac-duration").options].map((o) => o.textContent)).toContain("1 month (current)");
      await act(async () => { choose(q("#ac-duration"), "60"); });
      expect([...q("#cd-stipend-training").options].map((o) => o.value)).toEqual(["0"]);
      expect(container.textContent).toContain("BCA Special is counted in hours, so its stipend runs from the start.");
      await submit();
      expect(api.adminUpdateCourse.mock.calls[0][1]).toMatchObject({ durationDays: 60, stipendTrainingMonths: 0 });
    });

    it("saves the chosen length as a number of days", async () => {
      await renderAdmin([internship]);
      await edit();
      await act(async () => { choose(q("#ac-duration"), "90"); });
      await submit();
      expect(api.adminUpdateCourse).toHaveBeenCalledTimes(1);
      expect(api.adminUpdateCourse.mock.calls[0][1].durationDays).toBe(90);
    });


    it("keeps an older internship's other length selectable, labelled as current", async () => {
      await renderAdmin([{ ...internship, durationDays: 45 }]);
      await edit();
      const select = q("#ac-duration");
      expect(select.value).toBe("45");
      expect([...select.options].map((o) => o.textContent)).toContain("45 days (current)");
    });

    it("shows the length the way people say it in the list", async () => {
      await renderAdmin([{ ...internship, durationDays: 90 }, { ...base, _id: "c2", title: "Older track", durationDays: 45 }]);
      expect(container.textContent).toContain("3 months");
      expect(container.textContent).toContain("45 days");
    });
  });

  describe("the Training + Internship form", () => {
    it("has no free internships: that page's roles are in the website's code", async () => {
      await renderAdmin([base], [{ _id: "o9", title: "Free Web Intern", audience: "free", status: "open" }], false);
      expect(qa(".list-tab")).toEqual([]);
      expect(qa(".list-toolbar button").map((b) => b.textContent).filter((t) => t.startsWith("+"))).toEqual(["+ Add program card"]);
      expect(container.textContent).not.toContain("Free Web Intern");
      expect(q("#free-form-link")).toBeNull();
      expect(api.adminGetJobOpenings).not.toHaveBeenCalled();
      expect(api.adminGetCareerSettings).not.toHaveBeenCalled();
      expect(container.textContent).toContain("The Free Internship page is fixed in the website's code");
    });

    it("saves a Training + Internship track as an internship entry", async () => {
      await renderAdmin();
      await pick("Training + Internship");
      await act(async () => { fill(q('input[placeholder="Full Stack (MERN) Development"]'), "Paid Cloud Internship"); });
      await submit();
      expect(api.adminCreateCourse.mock.calls[0][0]).toMatchObject({ type: "internship", title: "Paid Cloud Internship" });
    });

    it("saves an optional domain group and Starting from tag", async () => {
      await renderAdmin();
      await pick("Training + Internship");
      await act(async () => {
        fill(q('input[placeholder="Full Stack (MERN) Development"]'), "MERN Training");
        fill(q("#courses-group"), " MERN Stack ");
        fill(q("#courses-starting-from"), "15 December");
      });
      await submit();
      expect(api.adminCreateCourse.mock.calls[0][0]).toMatchObject({ group: "MERN Stack", startingFrom: "15 December" });
    });

    it("lays the training form out like the Careers one, with no test and Starts on as text", async () => {
      await renderAdmin();
      const labels = qa("form label").map((l) => l.textContent);
      // Same fields, same order as the Careers form…
      const order = ["Title", "Short description", "Skills (separate with commas)", "Responsibilities (one per line)", "Eligibility (one per line)",
        "Positions available", " This program pays a stipend", "Experience", "Duration", "Mode", "Starts on (optional)"];
      expect(labels.filter((l) => order.includes(l))).toEqual(order);
      // …with no tag, points or exact date, and its fee where those have the aptitude test.
      expect(labels).not.toContain("Tag");
      expect(labels).not.toContain("Points (one per line)");
      expect(q('input[type="date"]')).toBeNull();
      expect(q("#courses-starting-from").type).toBe("text");
      const headings = qa("form h3").map((h) => h.textContent);
      expect(headings).toContain("Price for this program");
      expect(headings.join(" ")).not.toMatch(/aptitude test/i);
      expect(container.textContent).toContain("pay online (Razorpay)");
    });

    it("saves Starts on as text and clears any old exact start date", async () => {
      await renderAdmin([{ ...base, _id: "t1", startsAt: "2026-12-01T00:00:00.000Z" }]);
      await act(async () => { qa("button").find((b) => b.textContent === "Edit").click(); });
      await act(async () => { fill(q("#courses-starting-from"), "2nd week of January"); });
      await submit();
      expect(api.adminUpdateCourse.mock.calls[0][1]).toMatchObject({ startingFrom: "2nd week of January", startsAt: "" });
    });

    it("won't save a ₹0 training fee — training is paid, not free", async () => {
      await renderAdmin();
      await pick("Training + Internship");
      await act(async () => {
        fill(q('input[placeholder="Full Stack (MERN) Development"]'), "Cloud Training");
        fill(q("#plan-basic-price"), "0");
      });
      await submit();
      expect(api.adminCreateCourse).not.toHaveBeenCalled();
      expect(container.textContent).toContain("Training is paid, not free");
    });

    it("saves a training track's details, and loads them back", async () => {
      await renderAdmin();
      await pick("Training + Internship");
      await act(async () => { fill(q('input[placeholder="Full Stack (MERN) Development"]'), "Paid Cloud Internship"); });
      await act(async () => { fill(q("#cd-positions"), "12"); });
      await act(async () => { q("#cd-has-stipend").click(); });
      await act(async () => { fill(q("#cd-stipend"), "Up to ₹5,000/month"); });
      await act(async () => { fill(q("#cd-mode"), "Remote"); });
      await act(async () => { fill(q("#cd-skills"), "React, Node"); });
      await act(async () => { fill(q("#cd-elig"), "Final-year students\n\nA laptop"); });
      await submit();
      expect(api.adminCreateCourse.mock.calls[0][0]).toMatchObject({
        type: "internship", positions: 12, stipend: "Up to ₹5,000/month", mode: "Remote",
        skills: ["React", "Node"], eligibility: ["Final-year students", "A laptop"], responsibilities: [],
      });

      act(() => root.unmount());
      root = createRoot(container);
      await renderAdmin([{ ...base, skills: ["SQL"], stipend: "", experience: "Freshers", mode: "", responsibilities: [], eligibility: [], positions: { total: 5, filled: 5, left: 0 } }]);
      expect(container.textContent).toContain("5 of 5 positions filled — full, can't be bought");
      await act(async () => { qa("button").find((b) => b.textContent === "Edit").click(); });
      expect(q("#cd-positions").value).toBe("5");
      expect(q("#cd-skills").value).toBe("SQL");
      expect(q("#cd-exp").value).toBe("Freshers");
    });

    it("sets how many opening months are training with no stipend", async () => {
      await renderAdmin();
      await pick("Training + Internship");
      await act(async () => { fill(q('input[placeholder="Full Stack (MERN) Development"]'), "Paid Cloud Internship"); });
      // The amount and training months are asked for only once Stipend is ticked.
      expect(q("#cd-stipend")).toBeNull();
      expect(q("#cd-stipend-training")).toBeNull();
      await act(async () => { q("#cd-has-stipend").click(); });
      await act(async () => { fill(q("#cd-stipend"), "₹3000 - ₹7000/ month"); });
      const choose = (el, value) => {
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(el, value);
        el.dispatchEvent(new Event("change", { bubbles: true }));
      };
      await act(async () => { choose(q("#ac-duration"), "180"); });
      // A 6-month program: none, or 1–5 training months.
      expect([...q("#cd-stipend-training").options].map((o) => o.value)).toEqual(["0", "1", "2", "3", "4", "5"]);
      await act(async () => { choose(q("#cd-stipend-training"), "2"); });
      expect(q("#cd-stipend-training").selectedOptions[0].textContent).toBe("First 2 months");
      expect(container.textContent).toContain("Training (no stipend) in months 1–2; stipend in months 3–6.");
      await submit();
      expect(api.adminCreateCourse.mock.calls[0][0]).toMatchObject({ stipend: "₹3000 - ₹7000/ month", durationDays: 180, stipendTrainingMonths: 2 });
    });

    it("saves no stipend when Stipend is unticked, and asks for an amount when it is ticked", async () => {
      await renderAdmin();
      await pick("Training + Internship");
      await act(async () => { fill(q('input[placeholder="Full Stack (MERN) Development"]'), "Paid Cloud Internship"); });
      await act(async () => { q("#cd-has-stipend").click(); });
      await submit();
      expect(api.adminCreateCourse).not.toHaveBeenCalled();
      expect(container.textContent).toContain("Enter the stipend amount, or untick Stipend.");
      await act(async () => { fill(q("#cd-stipend"), "₹4,000/month"); });
      await act(async () => { q("#cd-has-stipend").click(); });
      expect(q("#cd-stipend")).toBeNull();
      await submit();
      expect(api.adminCreateCourse.mock.calls[0][0]).toMatchObject({ stipend: "", stipendTrainingMonths: 0 });
    });

    it("loads an old \"No Stipend\" as unticked, and a real stipend as ticked", async () => {
      await renderAdmin([{ ...base, stipend: "No Stipend" }]);
      await act(async () => { qa("button").find((b) => b.textContent === "Edit").click(); });
      expect(q("#cd-has-stipend").checked).toBe(false);
      act(() => root.unmount());
      root = createRoot(container);
      await renderAdmin([{ ...base, stipend: "₹4,000/month", stipendTrainingMonths: 1, durationDays: 90 }]);
      await act(async () => { qa("button").find((b) => b.textContent === "Edit").click(); });
      expect(q("#cd-has-stipend").checked).toBe(true);
      expect(q("#cd-stipend").value).toBe("₹4,000/month");
      expect(q("#cd-stipend-training").value).toBe("1");
    });

    it("ticks live + recorded lectures for a new program, and saves it when unticked", async () => {
      await renderAdmin();
      await pick("Training + Internship");
      await act(async () => { fill(q('input[placeholder="Full Stack (MERN) Development"]'), "Paid Cloud Internship"); });
      expect(q("#cd-live-recorded").checked).toBe(true);
      await act(async () => { q("#cd-live-recorded").click(); });
      await submit();
      expect(api.adminCreateCourse.mock.calls[0][0]).toMatchObject({ liveRecordedLectures: false });
    });

    it("leaves positions blank for no limit, and refuses a bad number", async () => {
      await renderAdmin();
      await act(async () => { fill(q('input[placeholder="Full Stack (MERN) Development"]'), "Cloud Basics"); });
      await act(async () => { fill(q("#plan-basic-price"), "999"); });
      await act(async () => { fill(q("#cd-positions"), "0"); });
      await submit();
      expect(api.adminCreateCourse).not.toHaveBeenCalled();
      expect(container.textContent).toContain("Positions must be a whole number from 1 to 1000");
      await act(async () => { fill(q("#cd-positions"), ""); });
      await submit();
      expect(api.adminCreateCourse.mock.calls[0][0].positions).toBeNull();
    });
  });
});
