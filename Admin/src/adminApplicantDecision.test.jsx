import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { UserContext } from "./context/UserContext.jsx";
import AdminApplicants from "./pages/admin/AdminApplicants.jsx";
import * as api from "./services/api.js";

// The decision buttons on an applicant: one "No" button (there used to be a
// separate Reject that clashed with Not shortlisted). It reads "Not shortlisted"
// after the test, and "Not selected" once the candidate was shortlisted or
// interviewed — then it closes the application with the interview message.
jest.mock("./services/api.js");
global.IS_REACT_ACT_ENVIRONMENT = true;

let container;
let root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  jest.resetAllMocks();
  window.confirm = jest.fn(() => true);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const buttons = () => [...container.querySelectorAll(".admin-actions button")].map((b) => b.textContent.trim());

async function openApplicant(status) {
  const application = { _id: "a1", status, statusLabel: status, user: { name: "Asha" }, opening: { title: "Web Intern", audience: "careers" }, attempt: null };
  api.getAdminToken.mockReturnValue("token");
  api.adminGetJobOpenings.mockResolvedValue({ ok: true, openings: [] });
  api.adminGetUsers.mockResolvedValue({ ok: true, users: [] });
  api.adminGetJobApplications.mockResolvedValue({ ok: true, applications: [application], summary: {}, statuses: {} });
  api.adminGetJobApplication.mockResolvedValue({ ok: true, application, review: null });
  api.adminSetJobApplicationStatus && api.adminSetJobApplicationStatus.mockResolvedValue({ ok: true, application: { ...application, statusLabel: "Done" } });
  await act(async () => {
    root.render(
      <UserContext.Provider value={{ user: { email: "admin@example.com" }, isLoggedIn: true, isAdmin: true, logout: jest.fn() }}>
        <MemoryRouter><AdminApplicants /></MemoryRouter>
      </UserContext.Provider>
    );
  });
  await act(async () => { [...container.querySelectorAll("button")].find((b) => b.textContent === "Review").click(); });
}

it("has no separate Reject button", async () => {
  await openApplicant("submitted");
  expect(buttons()).not.toContain("Reject");
});

it("after the test, the button marks the candidate not shortlisted", async () => {
  await openApplicant("submitted");
  expect(buttons()).toContain("Not shortlisted");
  expect(buttons()).not.toContain("Not selected");
});

it("once shortlisted or interviewed, the same button reads Not selected", async () => {
  await openApplicant("shortlisted");
  expect(buttons()).toContain("Not selected");
  expect(buttons()).not.toContain("Not shortlisted");
  const no = [...container.querySelectorAll(".admin-actions button")].find((b) => b.textContent.trim() === "Not selected");
  expect(no.disabled).toBe(false);
});

// Ticking applicants and deciding them together, without opening each one.
describe("bulk decisions", () => {
  const app = (id, status, name = id, role = "Web Intern") => ({ _id: id, status, statusLabel: status, user: { name }, opening: { title: role, audience: "general" }, attempt: null });
  async function openList(applications) {
    api.getAdminToken.mockReturnValue("token");
    api.adminGetJobOpenings.mockResolvedValue({ ok: true, openings: [] });
    api.adminGetUsers.mockResolvedValue({ ok: true, users: [] });
    api.adminGetJobApplications.mockResolvedValue({ ok: true, applications, summary: {}, statuses: {} });
    api.adminBulkJobApplicationStatus.mockImplementation(async (ids) => ({ ok: true, done: ids.map((_id) => ({ _id })), skipped: [] }));
    await act(async () => {
      root.render(
        <UserContext.Provider value={{ user: { email: "admin@example.com" }, isLoggedIn: true, isAdmin: true, logout: jest.fn() }}>
          <MemoryRouter><AdminApplicants /></MemoryRouter>
        </UserContext.Provider>
      );
    });
  }
  const boxes = () => [...container.querySelectorAll("input[type=checkbox]")]; // [0] is "select all"
  const button = (start) => [...container.querySelectorAll(".admin-actions button")].find((b) => b.textContent.startsWith(start));
  const click = (el) => act(async () => { el.click(); });

  it("selects one, or everyone shown, and counts who each decision applies to", async () => {
    await openList([app("a1", "submitted"), app("a2", "shortlisted"), app("a3", "test_pending")]);
    expect(button("Select")).toBeUndefined();
    await click(boxes()[1]);
    expect(button("Select").textContent).toBe("Select (1)");
    await click(boxes()[0]);
    expect(["Select", "Shortlist", "Reject"].map((b) => button(b).textContent)).toEqual(["Select (2)", "Shortlist (1)", "Reject (2)"]);
    await click(button("Reject"));
    expect(window.confirm.mock.calls[0][0]).toMatch(/Reject 2 applicants for Web Intern.*1 other ticked applicant will be skipped/s);
    expect(api.adminBulkJobApplicationStatus).toHaveBeenCalledWith(["a1", "a2"], "reject", {});
    expect(container.textContent).toContain("2 applicants rejected and notified.");
    expect(boxes().some((b) => b.checked)).toBe(false);
  });

  it("does nothing when the admin cancels, and warns before selecting straight from a test", async () => {
    window.confirm = jest.fn(() => false);
    await openList([app("a1", "submitted")]);
    await click(boxes()[0]);
    await click(button("Select"));
    expect(window.confirm.mock.calls[0][0]).toMatch(/without a shortlist or interview/);
    expect(api.adminBulkJobApplicationStatus).not.toHaveBeenCalled();
  });

  it("can add a bonus to each selected applicant's wallet, and says how many got it", async () => {
    await openList([app("a1", "submitted"), app("a2", "shortlisted")]);
    api.adminBulkJobApplicationStatus.mockImplementation(async (ids) => ({ ok: true, done: ids.map((_id) => ({ _id, bonus: 300 })), skipped: [] }));
    expect(container.textContent).not.toContain("bonus credit");
    await click(boxes()[0]);
    const toggle = [...container.querySelectorAll("label")].find((l) => l.textContent.includes("bonus credit"));
    expect(toggle.querySelector("input[type=number]").value).toBe("300");
    await click(toggle.querySelector("input[type=checkbox]"));
    await click(button("Select"));
    expect(window.confirm.mock.calls[0][0]).toMatch(/₹300 bonus credit is added to each selected applicant's wallet \(₹600 in all\)/);
    expect(api.adminBulkJobApplicationStatus).toHaveBeenCalledWith(["a1", "a2"], "select", { bonusRupees: 300 });
    expect(container.textContent).toContain("2 applicants selected and notified. ₹300 bonus credit added to 2 wallets.");
  });

  it("sends no bonus unless it is ticked", async () => {
    await openList([app("a1", "submitted")]);
    await click(boxes()[0]);
    await click(button("Select"));
    expect(api.adminBulkJobApplicationStatus).toHaveBeenCalledWith(["a1"], "select", {});
  });

  it("deletes every ticked applicant, whatever their status, after a warning, and says who was skipped", async () => {
    await openList([app("a1", "submitted", "Asha"), app("a2", "test_pending", "Ravi"), app("a3", "selected", "Meera")]);
    api.adminBulkDeleteJobApplications.mockResolvedValue({ ok: true, done: [{ _id: "a1" }, { _id: "a3" }], skipped: [{ _id: "a2", reason: "test in progress" }] });
    await click(boxes()[0]);
    expect(button("Delete").textContent).toBe("Delete (3)");
    await click(button("Delete"));
    expect(window.confirm.mock.calls[0][0]).toMatch(/Delete 3 applications for good\? \(Asha, Ravi, Meera\).*not emailed, and their accounts stay/s);
    expect(api.adminBulkDeleteJobApplications).toHaveBeenCalledWith(["a1", "a2", "a3"]);
    expect(container.textContent).toContain("2 applications deleted. 1 skipped: their test is still in progress.");
    expect(api.adminBulkJobApplicationStatus).not.toHaveBeenCalled();
  });

  it("deletes nothing when the admin cancels", async () => {
    window.confirm = jest.fn(() => false);
    await openList([app("a1", "submitted")]);
    await click(boxes()[1]);
    await click(button("Delete"));
    expect(api.adminBulkDeleteJobApplications).not.toHaveBeenCalled();
  });

  it("sends a long list in slices, and says how far it got when one fails", async () => {
    await openList(Array.from({ length: 60 }, (_, i) => app(`a${i}`, "submitted")));
    api.adminBulkJobApplicationStatus
      .mockImplementationOnce(async (ids) => ({ ok: true, done: ids.map((_id) => ({ _id })), skipped: [] }))
      .mockImplementationOnce(async () => ({ ok: false, error: "No connection." }));
    await click(boxes()[0]);
    await click(button("Shortlist"));
    expect(api.adminBulkJobApplicationStatus.mock.calls.map((c) => c[0].length)).toEqual([25, 25]);
    expect(container.textContent).toContain("No connection. 25 of 60 were shortlisted before it stopped");
  });
});
