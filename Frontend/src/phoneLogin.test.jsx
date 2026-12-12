import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { UserContext } from "./context/UserContext.jsx";
import { AuthModal } from "./components/ui.jsx";
import { looksLikePhone } from "./utils/validators.js";
import * as api from "./services/api.js";

// The login popup takes an email or a mobile number (routes/auth.js logs a
// student in by the number on their account).
jest.mock("./services/api.js");
global.IS_REACT_ACT_ENVIRONMENT = true;

let container;
let root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  jest.resetAllMocks();
  for (const fn of Object.values(api)) if (jest.isMockFunction(fn)) fn.mockImplementation(() => Promise.resolve({ ok: false }));
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const q = (sel) => document.body.querySelector(sel);
function fill(el, value) {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

it("recognises mobile numbers", () => {
  for (const v of ["9876543210", "+91 98765 43210", "098765-43210"]) expect(looksLikePhone(v)).toBe(true);
  for (const v of ["riya@example.com", "riya", "12345", ""]) expect(looksLikePhone(v)).toBe(false);
});

it("logs in with a mobile number and password", async () => {
  const login = jest.fn(async () => ({ ok: false, error: "Invalid credentials" }));
  await act(async () => {
    root.render(
      <UserContext.Provider value={{ authModal: { mode: "login" }, closeAuthModal: jest.fn(), login, loginWithGoogle: jest.fn() }}>
        <MemoryRouter><AuthModal /></MemoryRouter>
      </UserContext.Provider>,
    );
  });
  expect(q('label[for="auth-email"]').textContent).toBe("Email or mobile number");
  await act(async () => {
    fill(q("#auth-email"), "98765 43210");
    fill(q("#auth-password"), "Riya@2026");
  });
  await act(async () => { q("#auth-email").closest("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  expect(login).toHaveBeenCalledWith("98765 43210", "Riya@2026");
  expect(document.body.textContent).not.toContain("Enter a valid email address");
});
