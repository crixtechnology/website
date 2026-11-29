import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { UserContext } from "./context/UserContext.jsx";
import HelpAgentPanel from "./components/HelpAgentPanel.jsx";
import * as agent from "./data/helpAgent.js";
import * as api from "./services/api.js";

// A link in one of the help chat's answers takes the visitor to that page and
// closes the chat. It used to call a setOpen that doesn't exist in the panel,
// so the click threw and the chat stayed open over the new page.
jest.mock("./services/api.js");
global.IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no element scrolling; the panel scrolls to the newest message.
Element.prototype.scrollTo = function scrollTo() {};
Element.prototype.scrollIntoView = function scrollIntoView() {};

let container;
let root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  api.getCourses.mockResolvedValue({ ok: false });
  api.getOpenings.mockResolvedValue({ ok: false });
  api.getServices.mockResolvedValue({ ok: false });
  api.getTaughtAnswers.mockResolvedValue({ ok: false });
  api.reportUnansweredQuestion.mockResolvedValue({ ok: true });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.restoreAllMocks(); jest.useRealTimers(); });

it("closes the chat when a link in an answer is clicked", async () => {
  jest.useFakeTimers();
  jest.spyOn(agent, "respond").mockReturnValue({
    replies: [{ text: "You can read them here.", links: [{ to: "/terms-of-service", label: "Terms of Service" }] }],
    state: agent.initialState(),
  });
  const onClose = jest.fn();
  await act(async () => {
    root.render(
      <UserContext.Provider value={{ user: null, isLoggedIn: false }}>
        <MemoryRouter><HelpAgentPanel open onClose={onClose} /></MemoryRouter>
      </UserContext.Provider>
    );
  });
  const input = container.querySelector(".ha-input input");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "terms");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { container.querySelector(".ha-input").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  // The reply shows after a short "typing" pause.
  await act(async () => { jest.runOnlyPendingTimers(); });
  const link = [...container.querySelectorAll("a.ha-link")].find((a) => a.textContent.includes("Terms of Service"));
  expect(link).toBeTruthy();
  await act(async () => { link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })); });
  expect(onClose).toHaveBeenCalled();
});
