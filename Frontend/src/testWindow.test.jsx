import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { UserContext } from "./context/UserContext.jsx";
import AptitudeTest from "./pages/student/AptitudeTest.jsx";
import MyCourses from "./pages/student/MyCourses.jsx";
import { testWindow } from "./data/careers.js";
import * as api from "./services/api.js";

// A role's test window: the test shows on the dashboard as soon as access is
// given, but Start only works between test.opensAt and test.closesAt.
jest.mock("./services/api.js");
global.IS_REACT_ACT_ENVIRONMENT = true;

const OPENS = "2026-12-14T18:30:00.000Z"; // 15 Dec 2026, 12:00 am IST
const CLOSES = "2026-12-16T18:30:00.000Z"; // 17 Dec 2026, 12:00 am IST
const at = (iso) => new Date(iso).getTime();

let container;
let root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  jest.resetAllMocks();
  for (const fn of Object.values(api)) if (jest.isMockFunction(fn)) fn.mockImplementation(() => Promise.resolve({ ok: false }));
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.useRealTimers(); });

describe("testWindow", () => {
  const test = { opensAt: OPENS, closesAt: CLOSES };
  it("says whether the test can be started, and when", () => {
    expect(testWindow(test, at(OPENS) - 1)).toEqual({ state: "not_yet", text: "Opens 15 Dec 2026, 12:00 am IST · closes 17 Dec 2026, 12:00 am IST" });
    expect(testWindow(test, at(OPENS))).toEqual({ state: "open", text: "Open now · start it before 17 Dec 2026, 12:00 am IST" });
    expect(testWindow(test, at(CLOSES))).toEqual({ state: "closed", text: "Closed 17 Dec 2026, 12:00 am IST" });
    expect(testWindow({}, at(OPENS))).toEqual({ state: "open", text: "" });
  });
});

const user = { name: "Riya Sharma", role: "student" };
const application = {
  _id: "a1", status: "test_pending", statusLabel: "Test pending", attempt: null,
  opening: { _id: "r1", title: "MERN Stack Developer Intern", test: { questions: 40, durationMinutes: 45, opensAt: OPENS, closesAt: CLOSES } },
};

describe("dashboard before the window opens", () => {
  it("shows the test and when it opens, without a Start button", async () => {
    jest.useFakeTimers("modern");
    jest.setSystemTime(at(OPENS) - 60 * 60 * 1000);
    api.getMyEnrollments.mockResolvedValue({ ok: true, enrollments: [] });
    api.getMyJobApplications.mockResolvedValue({ ok: true, applications: [application] });
    await act(async () => {
      root.render(
        <UserContext.Provider value={{ isLoggedIn: true, isAdmin: false, user, logout: jest.fn(), openAuthModal: jest.fn() }}>
          <MemoryRouter initialEntries={["/dashboard"]}><MyCourses /></MemoryRouter>
        </UserContext.Provider>,
      );
    });
    expect(container.textContent).toContain("MERN Stack Developer Intern");
    expect(container.textContent).toContain("Opens 15 Dec 2026, 12:00 am IST · closes 17 Dec 2026, 12:00 am IST");
    expect([...container.querySelectorAll("a")].some((a) => a.textContent.includes("Start test"))).toBe(false);
    const waiting = [...container.querySelectorAll("button")].find((b) => b.textContent === "Not open yet");
    expect(waiting.disabled).toBe(true);
  });
});

describe("test page", () => {
  it("keeps Start off until the window opens, then turns it on by itself", async () => {
    jest.useFakeTimers("modern");
    jest.setSystemTime(at(OPENS) - 20 * 1000);
    document.documentElement.requestFullscreen = jest.fn();
    api.getTestInfo.mockResolvedValue({
      ok: true, state: "ready", role: "MERN Stack Developer Intern", serverNow: new Date(Date.now()).toISOString(),
      rules: { opensAt: OPENS, closesAt: CLOSES, window: "not_yet", durationMinutes: 45, questions: 40, marksPerQuestion: 1, violationLimit: 3, snapshotIntervalSeconds: 60, requireWebcam: false, requireDesktopApp: false },
      attempt: null,
    });
    await act(async () => {
      root.render(
        <UserContext.Provider value={{ isLoggedIn: true, isAdmin: false, user, openAuthModal: jest.fn() }}>
          <MemoryRouter initialEntries={["/test/a1"]}><Routes><Route path="/test/:applicationId" element={<AptitudeTest />} /></Routes></MemoryRouter>
        </UserContext.Provider>,
      );
    });
    const start = () => [...container.querySelectorAll("button")].find((b) => b.textContent === "Start Test");
    await act(async () => { container.querySelector('input[type="checkbox"]').click(); });
    expect(container.textContent).toContain("This test opens at 15 Dec 2026, 12:00 am IST and can be started until 17 Dec 2026, 12:00 am IST");
    expect(start().disabled).toBe(true);
    // Questions and time only: the marking is the admin's.
    expect(container.textContent).not.toMatch(/Each correct|Each wrong|mark for each/);

    await act(async () => { jest.advanceTimersByTime(30 * 1000); });
    expect(container.textContent).not.toContain("This test opens at");
    expect(start().disabled).toBe(false);
  });
});
