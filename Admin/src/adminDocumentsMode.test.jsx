import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { UserContext } from "./context/UserContext.jsx";
import AdminDocuments from "./pages/admin/AdminDocuments.jsx";
import * as api from "./services/api.js";

jest.mock("./services/api.js");
global.IS_REACT_ACT_ENVIRONMENT = true;

const MODES = ["Online (Remote)", "Offline (On-site)", "Hybrid"];
const doc = (over = {}) => ({
  _id: "d1", type: "offer_letter", refNo: "CRIX/INT/2026/12/00001", verifyCode: "ABCDE-23456", recipientName: "Riya Shah", recipientEmail: "riya@example.com",
  domain: "Python", position: "Python Intern", mode: "Hybrid", startDate: "2026-12-15", endDate: "", durationLabel: "", issueDate: "2026-12-15", status: "valid", intact: true, verifyCount: 0, ...over,
});

let container;
let root;
beforeEach(async () => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  jest.resetAllMocks();
  jest.spyOn(window, "confirm").mockReturnValue(true);
  URL.createObjectURL = jest.fn(() => "blob:x");
  URL.revokeObjectURL = jest.fn();
  api.getAdminToken.mockReturnValue("token");
  api.adminGetDocTemplates.mockResolvedValue({ ok: true, templates: [], builtIn: [{ _id: "builtin-lor", type: "lor", name: "Built-in", body: "Hi {name}", title: "", keyAreas: "", builtIn: true }], placeholders: {} });
  api.adminGetDocumentSettings.mockResolvedValue({ ok: true, settings: {}, modes: MODES });
  api.adminGetDocuments.mockResolvedValue({ ok: true, documents: [doc(), doc({ _id: "c1", type: "certificate", domain: "Java", endDate: "2027-03-14" })], summary: { offer_letter: 1, certificate: 1, lor: 0, revoked: 0 } });
  api.adminGetDocumentPdf.mockResolvedValue({ ok: false, error: "x" });
  await act(async () => {
    root.render(<UserContext.Provider value={{ logout: jest.fn() }}><MemoryRouter><AdminDocuments /></MemoryRouter></UserContext.Provider>);
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.restoreAllMocks(); });

const click = (text) => act(async () => { [...container.querySelectorAll("button")].find((b) => b.textContent.startsWith(text)).click(); });
const modeSelect = (label = "Mode") => {
  const l = [...container.querySelectorAll("label")].find((x) => x.textContent === label);
  return document.getElementById(l.getAttribute("for"));
};
const choose = (value) => act(async () => { const s = modeSelect(); s.value = value; s.dispatchEvent(new Event("change", { bubbles: true })); });
const submit = () => act(async () => { container.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });

describe("letters & certificates: the Mode select", () => {
  it("issue one: starts at \"Don't mention mode\", sends what is chosen, and is unselected again for the next one", async () => {
    api.adminIssueDocument.mockResolvedValue({ ok: true, document: doc() });
    await click("Issue one");
    expect(modeSelect().value).toBe("");
    expect([...modeSelect().options].map((o) => o.textContent)).toEqual(["Don't mention mode", ...MODES]);
    await submit();
    expect(api.adminIssueDocument.mock.calls[0][0].mode).toBe("");
    await choose("Hybrid");
    await submit();
    expect(api.adminIssueDocument.mock.calls[1][0].mode).toBe("Hybrid");
    expect(modeSelect().value).toBe("");
  });

  it("certificate for an offer letter: not taken from the letter, and unselected each time the form opens", async () => {
    api.adminIssueCertificateFor.mockResolvedValue({ ok: true, document: doc({ type: "certificate" }) });
    await click("Issue certificate");
    expect(modeSelect().value).toBe(""); // the letter itself has "Hybrid"
    await choose("Online (Remote)");
    await click("Cancel");
    await click("Issue certificate");
    expect(modeSelect().value).toBe("");
    await choose("Offline (On-site)");
    await click("Issue certificate to");
    expect(api.adminIssueCertificateFor).toHaveBeenCalledWith("d1", expect.objectContaining({ mode: "Offline (On-site)" }));
  });

  it("LOR for a certificate sends the chosen mode", async () => {
    api.adminIssueLorFor.mockResolvedValue({ ok: true, document: doc({ type: "lor" }) });
    await click("Issue LOR");
    expect(modeSelect().value).toBe("");
    await choose("Hybrid");
    await click("Issue LOR to");
    expect(api.adminIssueLorFor).toHaveBeenCalledWith("c1", expect.objectContaining({ mode: "Hybrid" }));
  });

  it("from Excel: unselected at first, and again once a sheet is issued", async () => {
    api.adminBulkDocuments.mockImplementation(async (f, o) => (o.commit ? { ok: true, results: [{ line: 2, ok: true, document: doc() }] } : { ok: true, total: 1, ready: 1, rows: [{ line: 2, name: "Riya", email: "r@x.com", domain: "Python", startDate: "2026-12-15", mode: o.mode, problems: [] }] }));
    await click("Issue from Excel");
    expect(modeSelect().value).toBe("");
    const input = container.querySelector('input[type="file"]');
    Object.defineProperty(input, "files", { value: [new File(["x"], "a.csv")], configurable: true });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(api.adminBulkDocuments.mock.calls[0][1]).toMatchObject({ mode: "", commit: false });
    await choose("Hybrid");
    expect(api.adminBulkDocuments.mock.calls[1][1]).toMatchObject({ mode: "Hybrid", commit: false });
    await click("Issue 1");
    expect(window.confirm.mock.calls[0][0]).toContain('with the mode "Hybrid"');
    expect(api.adminBulkDocuments.mock.calls[2][1]).toMatchObject({ mode: "Hybrid", commit: true });
    expect(modeSelect().value).toBe("");
  });

  it("template preview: without a mode unless one is chosen for the preview", async () => {
    api.adminPreviewDocTemplate.mockResolvedValue({ ok: false, error: "x" });
    await click("Templates");
    await click("New template from this");
    expect(modeSelect("Mode in the preview").value).toBe("");
    await click("Preview PDF");
    expect(api.adminPreviewDocTemplate.mock.calls[0][0].sample).toEqual({ mode: "" });
  });
});
