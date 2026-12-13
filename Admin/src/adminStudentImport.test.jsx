import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { UserContext } from "./context/UserContext.jsx";
import AdminStudentImport from "./pages/admin/AdminStudentImport.jsx";
import * as api from "./services/api.js";

// Admin → Import students: the file is checked first (nothing saved), the admin
// confirms which role's test each domain gets, then imports.
jest.mock("./services/api.js");
global.IS_REACT_ACT_ENVIRONMENT = true;

let container;
let root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  jest.resetAllMocks();
  window.scrollTo = jest.fn();
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const q = (sel) => container.querySelector(sel);
const button = (text) => [...container.querySelectorAll("button")].find((b) => b.textContent.includes(text));

const openings = [
  { _id: "r-mern", title: "MERN Stack Aptitude", status: "closed" },
  { _id: "r-ds", title: "Data Science", status: "open" },
];
const checked = {
  ok: true,
  committed: false,
  summary: { rows: 3, ready: 2, withProblems: 1, newAccounts: 2, existingAccounts: 0, withTest: 1 },
  domains: [
    { key: "mernstack", label: "MERN Stack", count: 1, openingId: "r-mern", auto: true },
    { key: "cloud", label: "Cloud", count: 1, openingId: "", auto: true },
  ],
  openings,
  rows: [
    { row: 2, name: "Riya", email: "riya@example.com", domain: "MERN Stack", account: "new", errors: [] },
    { row: 3, name: "Neha", email: "neha@example.com", domain: "Cloud", account: "new", errors: [] },
    { row: 4, name: "Bad", email: "bad", domain: "", account: "new", errors: ["Email isn't a valid address"] },
  ],
};

async function render() {
  await act(async () => {
    root.render(<UserContext.Provider value={{ logout: jest.fn() }}><MemoryRouter><AdminStudentImport /></MemoryRouter></UserContext.Provider>);
  });
}

async function chooseFile() {
  const file = new File(["name,email"], "students.xlsx");
  const input = q('input[type="file"]');
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
  return file;
}

describe("admin student import", () => {
  it("checks the file first, lets the admin pick each domain's test, then imports", async () => {
    api.getAdminToken.mockReturnValue("token");
    api.adminImportStudents.mockResolvedValueOnce(checked);
    await render();
    const file = await chooseFile();

    expect(api.adminImportStudents).toHaveBeenCalledWith(file, { commit: false });
    expect(container.textContent).toContain("Row 4 (bad): Email isn't a valid address");
    expect(q("#dom-mernstack").value).toBe("r-mern");
    expect(q("#dom-cloud").value).toBe("");
    expect(container.textContent).toMatch(/Cloud has no test yet/);

    // Give the unmatched domain a role.
    await act(async () => {
      const select = q("#dom-cloud");
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, "r-ds");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.textContent).not.toMatch(/has no test yet/);

    window.confirm = jest.fn(() => true);
    api.adminImportStudents.mockResolvedValueOnce({
      ok: true,
      committed: true,
      summary: { created: 2, updated: 0, skipped: 1, testsGiven: 2, testsWaiting: 0 },
      domains: [],
      openings,
      rows: [
        { row: 2, name: "Riya", email: "riya@example.com", domain: "MERN Stack", account: "new", errors: [], status: "created", tests: [{ role: "MERN Stack Aptitude", result: "granted" }] },
        { row: 3, name: "Neha", email: "neha@example.com", domain: "Cloud", account: "new", errors: [], status: "created", tests: [{ role: "Data Science", result: "waiting" }] },
        { row: 4, name: "Bad", email: "bad", domain: "", account: "new", errors: ["Email isn't a valid address"], status: "skipped" },
      ],
    });
    await act(async () => { button("Import 2 students").click(); });

    expect(window.confirm.mock.calls[0][0]).toMatch(/2 new accounts/);
    expect(api.adminImportStudents).toHaveBeenLastCalledWith(file, {
      commit: true, grantNow: true, mustChangePassword: true, domains: { mernstack: "r-mern", cloud: "r-ds" }, from: 0, to: 25,
    });
    expect(container.textContent).toContain("Import finished");
    expect(container.textContent).toContain("Account created");
    expect(container.textContent).toContain("MERN Stack Aptitude: Test ready");
    expect(container.textContent).toContain("Data Science: Waiting for access");
  });

  it("can leave the tests locked and keep the sheet's passwords", async () => {
    api.getAdminToken.mockReturnValue("token");
    api.adminImportStudents.mockResolvedValue(checked);
    await render();
    const file = await chooseFile();
    const boxes = container.querySelectorAll('input[type="checkbox"]');
    await act(async () => { boxes[0].click(); boxes[1].click(); });
    window.confirm = jest.fn(() => true);
    await act(async () => { button("Import 2 students").click(); });
    expect(window.confirm.mock.calls[0][0]).toMatch(/locked until you give access/);
    expect(api.adminImportStudents).toHaveBeenLastCalledWith(file, expect.objectContaining({ commit: true, grantNow: false, mustChangePassword: false }));
  });

  it("imports a long sheet in slices and adds up the results", async () => {
    api.getAdminToken.mockReturnValue("token");
    const big = { ...checked, summary: { ...checked.summary, rows: 60, ready: 60 } };
    const slice = (n) => ({
      ok: true, committed: true, domains: [], openings,
      summary: { created: n, updated: 0, skipped: 0, testsGiven: n, testsWaiting: 0 },
      rows: Array.from({ length: n }, (_, i) => ({ row: i, name: `S${i}`, email: `s${i}@example.com`, domain: "MERN Stack", account: "new", errors: [], status: "created", tests: [] })),
    });
    api.adminImportStudents.mockResolvedValueOnce(big).mockResolvedValueOnce(slice(25)).mockResolvedValueOnce(slice(25)).mockResolvedValueOnce(slice(10));
    await render();
    await chooseFile();
    window.confirm = jest.fn(() => true);
    await act(async () => { button("Import 60 students").click(); });
    const ranges = api.adminImportStudents.mock.calls.slice(1).map(([, o]) => [o.from, o.to]);
    expect(ranges).toEqual([[0, 25], [25, 50], [50, 75]]);
    expect(container.textContent).toContain("Import finished");
    expect([...container.querySelectorAll(".ref-stat")].map((el) => el.textContent)[0]).toBe("60new accounts");
  });

  it("stops on a failed slice, keeping what was saved and saying how to finish", async () => {
    api.getAdminToken.mockReturnValue("token");
    const big = { ...checked, summary: { ...checked.summary, rows: 60, ready: 60 } };
    api.adminImportStudents.mockResolvedValueOnce(big)
      .mockResolvedValueOnce({ ok: true, summary: { created: 25, updated: 0, skipped: 0, testsGiven: 25, testsWaiting: 0 }, rows: [] })
      .mockResolvedValueOnce({ ok: false, error: "Could not upload the file" });
    await render();
    await chooseFile();
    window.confirm = jest.fn(() => true);
    await act(async () => { button("Import 60 students").click(); });
    expect(api.adminImportStudents).toHaveBeenCalledTimes(3);
    expect(container.textContent).toContain("Import stopped part-way");
    expect(container.textContent).toContain("stopped before row 27");
    expect(container.textContent).toContain("upload the same file again");
  });

  it("shows why a file was refused", async () => {
    api.getAdminToken.mockReturnValue("token");
    api.adminImportStudents.mockResolvedValue({ ok: false, error: "The header row needs an email column (and name, password, mobile and domain)." });
    await render();
    await chooseFile();
    expect(container.textContent).toContain("The header row needs an email column");
    expect(button("Import")).toBeUndefined();
  });
});
