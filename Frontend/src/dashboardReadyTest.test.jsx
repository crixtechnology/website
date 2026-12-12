import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { UserContext } from "./context/UserContext.jsx";
import MyCourses from "./pages/student/MyCourses.jsx";
import * as api from "./services/api.js";

// My Dashboard opens on My Programs: a test an admin has opened for the student
// (e.g. their internship domain's aptitude test from an Excel import) is shown
// there first, with a button straight into it. Other roles' tests never appear.
jest.mock("./services/api.js");
global.IS_REACT_ACT_ENVIRONMENT = true;

let container;
let root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  jest.resetAllMocks();
  // Every call the dashboard's cards make answers "nothing here".
  for (const fn of Object.values(api)) if (jest.isMockFunction(fn)) fn.mockImplementation(() => Promise.resolve({ ok: false }));
  api.getMyEnrollments.mockResolvedValue({ ok: true, enrollments: [] });
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const user = { name: "Riya Sharma", role: "student" };
async function render() {
  await act(async () => {
    root.render(
      <UserContext.Provider value={{ isLoggedIn: true, isAdmin: false, user, logout: jest.fn(), openAuthModal: jest.fn() }}>
        <MemoryRouter initialEntries={["/dashboard"]}><MyCourses /></MemoryRouter>
      </UserContext.Provider>,
    );
  });
}

const app = (overrides) => ({
  _id: "a1", status: "test_pending", statusLabel: "Test pending", attempt: null,
  opening: { _id: "r1", title: "MERN Stack Aptitude", test: { questions: 40, durationMinutes: 45 } },
  ...overrides,
});

describe("dashboard: ready aptitude test", () => {
  it("shows the student's ready test on My Programs with a start button", async () => {
    api.getMyJobApplications.mockResolvedValue({ ok: true, applications: [app(), app({ _id: "a2", status: "awaiting_access", opening: { title: "Data Science" } })] });
    await render();
    expect(container.textContent).toContain("Your aptitude test is ready");
    expect(container.textContent).toContain("MERN Stack Aptitude");
    expect(container.textContent).toContain("40 questions · 45 minutes");
    expect(container.textContent).not.toContain("Data Science");
    const link = [...container.querySelectorAll("a")].find((a) => a.textContent.includes("Start test"));
    expect(link.getAttribute("href")).toBe("/test/a1");
  });

  it("shows nothing when no test is open", async () => {
    api.getMyJobApplications.mockResolvedValue({ ok: true, applications: [app({ status: "awaiting_access" })] });
    await render();
    expect(container.textContent).not.toContain("aptitude test");
  });
});
