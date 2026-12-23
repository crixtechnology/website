import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { UserContext } from "./context/UserContext.jsx";
import AdminUsers from "./pages/admin/AdminUsers.jsx";
import * as api from "./services/api.js";

// Ticking student accounts on the Users page and deleting them together.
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

const user = (id, name, role = "student") => ({ _id: id, name, email: `${id}@example.com`, phone: "9876500000", role, createdAt: "2026-12-01" });
async function openUsers(users) {
  api.getAdminToken.mockReturnValue("token");
  api.adminGetCourses.mockResolvedValue({ ok: true, courses: [] });
  api.adminGetUsers.mockResolvedValue({ ok: true, users });
  await act(async () => {
    root.render(
      <UserContext.Provider value={{ user: { id: "me", email: "me@example.com" }, isLoggedIn: true, isAdmin: true, logout: jest.fn() }}>
        <MemoryRouter><AdminUsers /></MemoryRouter>
      </UserContext.Provider>
    );
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 400)); }); // the debounced first load
}
const boxes = () => [...container.querySelectorAll("input[type=checkbox]")]; // [0] is "select all"
const button = (start) => [...container.querySelectorAll("button")].find((b) => b.textContent.startsWith(start));
const box = () => document.querySelector("[role=alertdialog]");
const inBox = (start) => [...box().querySelectorAll("button")].find((b) => b.textContent.startsWith(start));
const click = (el) => act(async () => { el.click(); });

it("ticks only student accounts, and deletes them after a warning that payments are kept", async () => {
  await openUsers([user("u1", "Asha"), user("me", "Me", "admin"), user("u2", "Ravi"), user("ad", "Other Admin", "admin")]);
  expect(boxes()).toHaveLength(3); // select all + the two students
  expect(container.textContent).toContain("Select all 2 shown");
  api.adminBulkDeleteUsers.mockResolvedValue({ ok: true, done: [{ _id: "u1" }], skipped: [{ _id: "u2", reason: "withdrawal being paid" }] });
  await click(boxes()[0]);
  await click(button("Delete ("));
  expect(api.adminBulkDeleteUsers).not.toHaveBeenCalled(); // not before the answer
  expect(box().textContent).toMatch(/Delete 2 accounts for good\?.*Asha, Ravi.*Payments and receipts are kept.*Nobody is emailed/s);
  await click(inBox("Delete 2 accounts"));
  expect(window.confirm).not.toHaveBeenCalled(); // embedded browsers answer that one with Cancel
  expect(box()).toBeNull();
  expect(api.adminBulkDeleteUsers).toHaveBeenCalledWith(["u1", "u2"]);
  expect(container.textContent).toContain("1 account deleted. 1 skipped: a referral withdrawal is still being paid to them.");
  expect(api.adminGetUser).not.toHaveBeenCalled(); // ticking doesn't open the account
});

it("deletes nothing when the admin cancels", async () => {
  await openUsers([user("u1", "Asha")]);
  await click(boxes()[1]);
  await click(button("Delete ("));
  expect(document.activeElement).toBe(inBox("Cancel")); // a stray Enter cancels
  await click(inBox("Cancel"));
  expect(box()).toBeNull();
  await click(button("Delete ("));
  await act(async () => { inBox("Cancel").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  expect(box()).toBeNull();
  expect(api.adminBulkDeleteUsers).not.toHaveBeenCalled();
});

it("sends a long list in slices of 25", async () => {
  await openUsers(Array.from({ length: 30 }, (_, i) => user(`u${i}`, `Student ${i}`)));
  api.adminBulkDeleteUsers.mockImplementation(async (ids) => ({ ok: true, done: ids.map((_id) => ({ _id })), skipped: [] }));
  await click(boxes()[0]);
  await click(button("Delete ("));
  await click(inBox("Delete 30 accounts"));
  expect(api.adminBulkDeleteUsers.mock.calls.map((c) => c[0].length)).toEqual([25, 5]);
  expect(container.textContent).toContain("30 accounts deleted.");
});

it("adds the same bonus credit to every ticked student, ₹300 by default", async () => {
  await openUsers([user("u1", "Asha"), user("u2", "Ravi"), user("ad", "Other Admin", "admin")]);
  api.adminBulkCreditUsers.mockImplementation(async (ids) => ({ ok: true, done: ids.map((_id) => ({ _id })), skipped: [] }));
  await click(boxes()[0]);
  expect(container.querySelector("input[type=number]").value).toBe("300");
  await click(button("Add credit ("));
  expect(window.confirm.mock.calls[0][0]).toMatch(/Add ₹300 bonus credit to the wallets of 2 students\? \(Asha, Ravi\).*₹600 in all/s);
  expect(api.adminBulkCreditUsers).toHaveBeenCalledWith(["u1", "u2"], 300);
  expect(container.textContent).toContain("₹300 bonus credit added to 2 wallets.");
  expect(api.adminBulkDeleteUsers).not.toHaveBeenCalled();
});
