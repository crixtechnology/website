// Free internships are free end to end: applying, the aptitude test and the
// internship. Nothing on the page, in the FAQs or in the Terms may ask an
// applicant to pay a test or processing fee.
import { freeHero, freeSteps, freeRules } from "./data/freeInternships.js";
import { defaultTerms, hiringSteps, careersRulesDocument } from "./data/careers.js";
import { legal } from "./data/content.js";

const pageText = () => [freeHero.text, ...freeSteps.map((s) => s.desc), ...freeRules].join("\n");

describe("no test or processing fee", () => {
  it("says the free internships page has no fee, and never asks for a payment", () => {
    const text = pageText();
    expect(text).not.toMatch(/processing fee|pay the|₹/i);
    expect(freeSteps[1].desc).toMatch(/There is no fee/);
    expect(freeRules[0]).toMatch(/free/);
    expect(freeRules[0]).toMatch(/never asks applicants for a fee/);
  });

  it("describes applying through the form, then the test and the interview, with no reply time promised", () => {
    const text = pageText();
    expect(text).toMatch(/Google Form/);
    expect(text).toMatch(/upload your CV as a PDF/i);
    expect(freeSteps.map((s) => s.title)).toEqual(["Pick a role", "Fill in the form", "Take the aptitude test", "Interview"]);
    // The old on-site steps and the 7-day promise are gone.
    expect(text).not.toMatch(/within \d+ days|Sign up|My Dashboard|unlocks/i);
    // FREE-INTERNSHIP OFF:
    // expect(JSON.stringify(legal.terms)).toMatch(/which is a Google Form/);
    // While the page is hidden, the legal pages don't mention it.
    expect(JSON.stringify(legal)).not.toMatch(/free internship/i);
  });

  it("quotes no fee in the careers terms, hiring steps or rules document", () => {
    expect(defaultTerms.testFee).toBeUndefined();
    const steps = hiringSteps(defaultTerms).map((s) => s.desc).join("\n");
    expect(steps).toMatch(/Applying and the test are free/);
    const rules = JSON.stringify(careersRulesDocument(defaultTerms));
    expect(`${steps}\n${rules}`).not.toMatch(/₹289|₹94|Razorpay|undefined/);
  });

  it("doesn't charge a fee in the Terms", () => {
    const all = JSON.stringify(legal.terms);
    expect(all).not.toMatch(/₹94|₹289/);
    expect(all).not.toMatch(/pay the aptitude-test processing fee|shown to you at the payment step/);
    expect(all).toMatch(/No fee to apply\. Applying for a role and taking its aptitude test are free/);
  });
});

// Wallet credit comes only from the signup bonus and from Crix (Admin):
// applying or taking the aptitude test never earns any.
describe("no credit for applying or the test", () => {
  it("the hiring steps and rules document don't promise credit", () => {
    const steps = hiringSteps(defaultTerms).map((s) => s.desc).join("\n");
    const rules = JSON.stringify(careersRulesDocument(defaultTerms));
    expect(`${steps}\n${rules}`).not.toMatch(/bonus credits|signup bonus|credits? (are|is) valid/i);
    expect(rules).toMatch(/earn no wallet credit/);
  });

  it("the Terms name only the signup bonus and Crix as sources of credit", () => {
    const all = JSON.stringify(legal.terms);
    expect(all).toMatch(/Credit reaches your wallet in only two ways/);
    expect(all).not.toMatch(/returned (to your Crix wallet )?as credit|credit returned from a past aptitude-test fee/i);
  });
});
