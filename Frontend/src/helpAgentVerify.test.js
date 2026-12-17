// The help agent sends questions about checking an offer letter or certificate
// to the Verify page (data/helpAgent.js WORDS.verify) — and leaves "verify my
// email" to account help.
import { respond, initialState } from "./data/helpAgent.js";
const ask = (t) => respond(initialState(), t, { programs: [], openings: [] }).replies[0];
test.each([
  ["How do I verify my certificate?", "Verify page"],
  ["is this offer letter genuine or fake", "Verify page"],
  ["certificate verify kaise kare", "Verify page"],
  ["what is the QR code on my certificate", "Verify page"],
  ["my certificate shows revoked", "Revoked"],
  ["spelling mistake in my certificate, how to verify correct one", "corrected"],
  ["I lost my certificate", "as PDFs"],
  ["how do I get my offer letter", "as PDFs"],
  ["is my LOR genuine? how to verify", "Verify page"],
  ["when do I get my letter of recommendation", "Letter of Recommendation (LOR)"],
])("%s", (q, expected) => { expect(ask(q).text).toContain(expected); });
test("verify my email stays with account help", () => {
  expect(ask("how do I verify my email")?.text || "").not.toContain("Verify page");
});
