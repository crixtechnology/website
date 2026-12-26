// The answer bank of the floating help agent (data/helpAgent.js). Every answer is
// taken from what the site itself says (content.js, the Terms and the program
// pages) — keep them in step when those change. No prices or timelines are
// quoted: those live on each program's page / depend on the project.
//
// Answer text: plain lines; a line starting with "• " becomes a bullet.
// `links`: [{ to: "/path", label }] for in-site pages, [{ href, label }] for external.
// `dept`: "programs" | "it" | "both" — the help agent shows that team's number card.
// `k`: extra keywords the free-text search should match on.
import { site, internships } from "./content.js";
import { careersContact } from "./careers.js";
// FREE-INTERNSHIP OFF:
// import { freeOpenings } from "./freeInternships.js";

// FREE-INTERNSHIP OFF:
// // The open free internships, from the page's own list (freeInternships.json).
// const freeStarts = [...new Set(freeOpenings.map((o) => o.startsOn).filter(Boolean))];
// const freeRolesAnswer = `These free internships are open now:\n${freeOpenings.map((o) => `• ${o.title} — ${o.duration}, ${o.mode}`).join("\n")}\n`
  // + `${freeStarts.length === 1 ? `They're expected to start ${freeStarts[0]}` : "Each role on the page shows when it's expected to start"}`
  // + " — the exact date comes with your offer letter. They're unpaid (no stipend) and free to apply for.";

const list = (items) => items.map((i) => `• ${i.title}`).join("\n");

export const FAQ_TOPICS = [
  {
    id: "internships", icon: "🎓", label: "Training + Internship",
    faqs: [
      { id: "i-offer", q: "What is Training + Internship?", k: "internship training tracks mern ai agentic android program list what offer",
        a: `It's mentored, hands-on training on real tasks, on the track and length you pick. Every program includes an offer letter, a training certificate and a Letter of Recommendation (LOR); some also add a stipend, a joining kit or LinkedIn recognition.\nCurrent training tracks include:\n${list(internships)}\nThe Training + Internship page always shows what is open right now.`,
        links: [{ to: "/training-internship", label: "Training + Internship" }] },
      { id: "i-select", q: "How is my performance assessed?", k: "selection selected stipend criteria performance merit evaluate evaluation top performer guarantee",
        a: "Your mentor tracks your performance throughout the training:\n• Assignments and tasks — quality and on-time submission\n• Your final project\n• Attendance and participation in live sessions\n• Professional conduct and original work\nYour certificate and Letter of Recommendation are issued once you complete your tasks satisfactorily. On programs that offer a stipend, it is given based on this performance.",
        links: [{ to: "/training-internship#selection", label: "How you're assessed" }] },
      { id: "i-stipend", q: "How much is the stipend?", k: "stipend salary paid earn money amount how much monthly pay",
        a: "A stipend is optional — only some programs offer one, and it shows in the program's details. Where there is one, it is given on the basis of your performance: whether you receive it, and how much, depends on how you perform in the program. On some programs the first months are training with no stipend, and the stipend is paid for the months after — the program's details show which months. Its terms are shared in your offer letter." },
      { id: "i-who", q: "Who can apply?", k: "eligibility eligible age student graduate college qualify requirement",
        a: "Training is open to:\n• Students currently enrolled in a college or university\n• Recent graduates (within 1 year of graduation)\n• Anyone who is at least 16 years old" },
      { id: "i-join", q: "How do I join a training track?", k: "join enroll enrol buy purchase register apply admission seat how to pay call contact number whatsapp",
        a: "You enroll and pay online:\n• On the Training + Internship page, choose a program and pick its length on the card (3 months, 6 months or BCA Special — 120 hours)\n• Tap “Enroll now” and log in or create your free account\n• Pay the training fee securely with Razorpay — your training opens in My Dashboard once the payment is confirmed\nWant to talk first? Call / WhatsApp our Training + Internship team on +91 97123 65388. A program with no price shows “Request to apply” instead.",
        links: [{ to: "/training-internship", label: "Training + Internship" }, { to: "/dashboard", label: "My Dashboard" }], dept: "programs" },
      { id: "i-paid", q: "Is the training free or paid?", k: "free paid fee cost price charge payment",
        a: `The training is paid, not free — the fee is shown on each track's card and page (log in to see it in full). Every program includes an offer letter, a training certificate and an LOR; a stipend comes only with programs that offer one. ${/* FREE-INTERNSHIP OFF: Free opportunities are listed on the Free Internship and Careers pages. */""}Roles on the Careers page are free to apply for.\nTo join, tap “Enroll now” on the program's card and pay online with Razorpay — or call our Training + Internship team first.`,
        links: [{ to: "/training-internship", label: "See training tracks" } /* FREE-INTERNSHIP OFF: , { to: "/free-internships", label: "Free Internship" } */] },
      { id: "i-hidden-price", q: "Why is the price partly hidden, like ₹3XX9*?", k: "hidden price xxx star asterisk masked full price login see price signup bonus why",
        a: "Before you log in, each fee shows only its first and last digit (₹3XX9*), and it's the price after the signup bonus a new account gets. Log in or create your free account to see the full price — and what you'd pay after your own wallet credit. The amount at checkout is what you pay.\nThe signup bonus is given once, to a new account, and may expire; if you've already used it, you won't get that reduction.",
        links: [{ to: "/training-internship", label: "Training + Internship" }], dept: "programs" },
      { id: "i-bca", q: "What is BCA Special?", k: "bca special 120 hours hrs short program bca students 1 month 2 month",
        a: "BCA Special is a short program designed for BCA students: 120 hours of training, which you complete within 60 days of its start. Pick “BCA Special” on a track's card. Everything else — fee, details, offer letter, certificate and LOR — works like any other length.\n1-month and 2-month programs are no longer offered; BCA Special replaces them.",
        links: [{ to: "/training-internship", label: "Training + Internship" }], dept: "programs" },
      { id: "i-get", q: "What will I get — certificate, offer letter, LOR?", k: "benefit offer letter lor recommendation certificate certificates joining kit linkedin resume",
        a: "Every program includes:\n• An offer letter\n• A training certificate\n• A Letter of Recommendation (LOR)\n• Mentor support and real project tasks\n• Teaching by industry experts — and a resume boost\nOnly some programs add:\n• A stipend\n• A joining kit\n• LinkedIn recognition\nThe program's details show which extras it includes." },
      { id: "i-verify", q: "How can I check a certificate or offer letter is genuine?", k: "verify verification genuine fake real authentic check certificate offer letter lor letter of recommendation qr code reference number ref no verification code forged duplicate",
        a: "Anyone can check it on our Verify page — free, no login:\n• Scan the QR code at the bottom of the document, or\n• Enter its verification code (10 letters and digits, like ABCDE-23456), or\n• Upload the PDF to see whether it is the unchanged original we issued\n• Older document with no code on it? Enter its reference number and the name printed on it\nThe page shows exactly what Crix Technology issued — name, domain, dates and reference number (CRIX/INT/… for an offer letter, CRIX/CERT/… for a certificate, CRIX/LOR/… for a Letter of Recommendation). If anything on a copy differs, or the page says “Revoked”, that copy is not valid.",
        links: [{ to: "/verify", label: "Verify a certificate" }] },
      { id: "i-docs", q: "How do I get my offer letter and certificate?", k: "get receive download send my offer letter certificate pdf when where lost copy",
        a: "They're emailed to you automatically as PDFs the moment we issue them — the offer letter when you join, and the certificate with your Letter of Recommendation (LOR) when you complete your training — to the email address you gave us (check your spam folder too). Each one has its own reference number, a verification code and a QR code, so a college or employer can check it on our Verify page. The PDF is locked against editing: keep the file as it is, because an edited copy no longer matches our record. Didn't get it, or lost it? Contact our Training + Internship team and we'll send it again.",
        links: [{ to: "/verify", label: "Verify a certificate" }, { to: "/contact", label: "Contact us" }], dept: "programs" },
      { id: "i-docs-wrong", q: "A detail on my certificate is wrong, or it shows Revoked", k: "wrong mistake spelling name error incorrect correct correction revoked invalid not valid reissue certificate offer letter",
        a: "Contact our Training + Internship team with the reference number. If something was issued with a mistake, we revoke it and issue a corrected one with a new reference number — the old one then shows “Revoked” on the Verify page. A document can also be revoked if the program wasn't completed or the terms were broken (see Terms, section 11).",
        links: [{ to: "/contact", label: "Contact us" }, { to: "/terms-of-service", label: "Terms of Service" }], dept: "programs" },
      { id: "i-how", q: "How does it work?", k: "process steps tasks mentor mail how works procedure",
        a: "It's four steps:\n• Pick a program and duration, tap “Enroll now” and pay the training fee online\n• Get trained — live sessions, recorded lectures and hands-on tasks with a mentor\n• Complete your tasks and project — your mentor assesses your work\n• Get your offer letter, training certificate and Letter of Recommendation" },
      { id: "i-duration", q: "How long is the training?", k: "duration length months days weeks hours time period",
        a: "Training runs for 3 months, 6 months or BCA Special (120 hours, completed within 60 days), depending on the program. A track offered in several lengths has one card on the Training + Internship page — pick the length on the card. Each track's page shows its duration, and its start date where one is set." },
      { id: "i-online", q: "Is it online? Can I do it from home?", k: "online virtual remote home location offline",
        a: "Yes — it's fully virtual. Join from anywhere in India; there is no need to come to an office. The program is open to residents of India." },
      { id: "i-kit", q: "When will I get the joining kit?", k: "kit courier delivery shipping post welcome",
        a: "Not every program includes a joining kit. Where yours does, it is shipped to your postal address. Our team will get in touch to collect it. Delivery time depends on your location and the courier, so please keep your address complete and correct." },
      { id: "c-access", q: "How do I watch my lectures after enrolling?", k: "access watch lectures recorded live class learn dashboard login video course",
        a: "Sign in and open My Dashboard, then pick your program. You'll find the live-class schedule and recorded lectures there. Access is tied to your account.",
        links: [{ to: "/dashboard", label: "Open My Dashboard" }] },
      { id: "c-plans", q: "What are Basic, Plus and Pro plans?", k: "plan tier upgrade basic plus pro difference",
        a: "A track may be offered in more than one plan, each with its own price and features (shown on its page). To move up, contact our Training + Internship team — you pay the difference between the higher plan's price and what you've already paid, and your access dates stay the same. Wallet credit doesn't apply to upgrades." },
      { id: "c-start", q: "When does a batch start?", k: "start date starts on early advance begin when batch",
        a: "Each track's card shows roughly when its next batch starts (\u201cStarts on\u201d). It's an estimate — we confirm the exact start after you enroll, and you can enroll any time before that." },
      { id: "i-test", q: "Is there an aptitude test for Training + Internship?", k: "test aptitude exam entrance quiz training internship",
        a: `No. Training + Internship has no aptitude test — you enroll online by paying the training fee, and your seat is confirmed with your payment. ${/* FREE-INTERNSHIP OFF: Free Internship and */""}Aptitude tests are only for Careers roles.`,
        links: [{ to: "/training-internship", label: "Training + Internship" }] },
      { id: "c-job", q: "Do you guarantee a job or placement?", k: "placement job guarantee hire career",
        a: "No. No job, interview or employment outcome is guaranteed. What you get is real project experience, an offer letter, a training certificate and a Letter of Recommendation for your resume." },
    ],
  },
  {
    id: "careers", icon: "💼", label: "Careers & aptitude test",
    faqs: [
      { id: "k-open", q: "Are you hiring? Which roles are open?", k: "hiring jobs job openings vacancy vacancies roles career careers opening position",
        a: "Every role we're hiring for is listed on the Careers page, with its skills, stipend, duration and test details. If no role is open, the page says so — new openings are posted there first.",
        links: [{ to: "/careers", label: "See open roles" }] },
      { id: "k-apply", q: "How do I apply for a role?", k: "apply application job role register hiring process steps",
        a: "• Log in with your email and a password (a new email gets an account)\n• Pick a role on the Careers page, or in My Dashboard → Apply / Aptitude Test\n• Accept the terms — applying and the test are free\n• Take the online aptitude test\n• If you're shortlisted, we schedule an online interview, then share the result",
        links: [{ to: "/careers", label: "Careers page" }, { to: "/dashboard", label: "My Dashboard" }] },
      // FREE-INTERNSHIP OFF:
      // { id: "k-free-apply", q: "How do I apply for a free internship?", k: "free internship apply application form google form cv resume how steps",
        // a: "• Open the Free Internship page and pick a role\n• Press Apply Now — it opens our application form (a Google Form, so you sign in with a Google account)\n• Fill in your details and upload your CV as a PDF\n• Our team reviews it and emails you about the aptitude test; candidates who do well are invited to an interview\nIt's free at every step.",
        // links: [{ to: "/free-internships", label: "Free Internship" }] },
      // { id: "k-free-roles", q: "Which free internships are open, and when do they start?",
        // k: "free internship roles list which open available start date when begin duration mern react python ai ml data analyst",
        // a: freeRolesAnswer,
        // links: [{ to: "/free-internships", label: "Free Internship" }] },
      { id: "k-fee", q: "Do I have to pay to take the aptitude test?", k: "test fee registration fee processing fee cost charge free money aptitude",
        a: `No. Applying for a role and taking its aptitude test are free — on the Careers page${/* FREE-INTERNSHIP OFF: and on the Free Internship page */""}. There is no registration, test or processing fee, and we never ask applicants to pay one. If anyone asks you for money in our name, don't pay and tell us.`,
        links: [{ to: "/careers", label: "Careers page" }] },
      { id: "k-test", q: "What is the aptitude test like?", k: "aptitude test exam questions pattern syllabus marks negative marking time duration sections",
        a: "It's an online, timed test you take once, with sections on quantitative aptitude, logical reasoning, verbal ability and a technical section for your role. There's no negative marking — a wrong answer simply scores 0, so it's worth answering every question. Each role's question count and time are on the Careers page, and you can download the full rules there as a PDF.",
        links: [{ to: "/careers", label: "Test details & rules" }] },
      { id: "k-rules", q: "What are the test rules? What do I need?", k: "rules webcam camera fullscreen full screen tab switch laptop browser cheating violation warning",
        a: "• Use a laptop or desktop with Chrome, Edge or Firefox, a working webcam and a steady connection\n• The test runs in full screen with your webcam on — a photo is taken from time to time\n• Leaving full screen or switching tabs/apps counts as a warning; at the limit the test is submitted automatically\n• Your answers are saved as you pick them, and if your connection drops you can resume — the timer keeps running",
        links: [{ to: "/careers", label: "Download the rules" }] },
      { id: "k-who", q: "Who can take the aptitude test?", k: "eligible eligibility age 18 fresher graduate student who can apply experience",
        a: "Candidates aged 18 or older. Freshers are welcome — students in any year, recent graduates, and anyone with up to a year of experience, from anywhere in India. Each role lists its own eligibility on the Careers page.",
        links: [{ to: "/careers", label: "See roles" }] },
      { id: "k-result", q: "When will I hear back after the test?", k: "result shortlist shortlisted interview selected status when hear back offer letter",
        a: "You'll get your shortlisting result within 7 days of submitting the test — by email and under My Applications in My Dashboard. If you're shortlisted, your online interview's date, time and meeting link appear there too, followed by the final result.",
        links: [{ to: "/dashboard", label: "My Applications" }] },
      { id: "k-again", q: "Can I apply again if I'm not selected?", k: "again retry reapply second attempt not selected rejected not shortlisted",
        a: "Yes. Once an application has ended without an offer (not shortlisted, or not selected after the interview), you can apply for the role again. Each application is a new test, and it stays free. There's a short wait before you can apply to the same role again — the Careers page tells you the date if you try too soon." },
      { id: "k-photos", q: "What happens to my webcam photos?", k: "webcam photos camera images privacy proctoring stored delete data",
        a: "They're used only to check that the test was taken fairly, and are stored privately. They're deleted automatically 6 months after your application is closed, and never kept longer than 12 months after the test — or straight away if you delete your account.",
        links: [{ to: "/privacy-policy", label: "Privacy Policy" }] },
      { id: "k-help", q: "I had a problem during my test", k: "problem issue test submitted error stuck camera not working disconnected help support",
        a: `Write to us at ${careersContact.email} with your name and the role, and tell us what happened — we'll look into it.`,
        links: [{ href: `mailto:${careersContact.email}`, label: "Email us" }] },
    ],
  },
  {
    id: "payments", icon: "💳", label: "Payments & receipts",
    faqs: [
      { id: "p-pay", q: "How do I pay?", k: "pay payment razorpay upi card netbanking wallet secure checkout buy purchase",
        a: "Payments go through Razorpay — card, UPI, net-banking or wallet. Your payment details are entered directly in Razorpay's secure screen and are never stored on our servers.\nFor Training + Internship, tap “Enroll now” on a program and pay at checkout. If we sent you a payment request instead, pay it in My Dashboard → Payment requests.\nIf you have credit in your Crix wallet, it is taken off the price first — and if it covers the whole price you can pay with the wallet alone." },
      { id: "p-refund", q: "What is the refund policy?", k: "refund cancel cancellation money back return",
        a: "All training purchases are final — there are no refunds or cancellations once payment is complete. If you have doubts, ask before you pay — call or WhatsApp our Training + Internship team on +91 97123 65388. This does not affect any statutory right you may have under consumer law.",
        links: [{ to: "/terms-of-service", label: "Read the Terms" }] },
      { id: "p-receipt", q: "How do I get my receipt?", k: "receipt invoice bill pdf download proof",
        a: "A receipt is issued after a confirmed payment — it's emailed to you and you can also download it from your dashboard.",
        links: [{ to: "/dashboard", label: "My Dashboard" }] },
      { id: "p-gst", q: "Do you charge GST?", k: "gst tax gstin cgst sgst igst tax invoice",
        a: "No. Crix Technology is not registered under GST, so no GST is charged on our training programs, and your receipt shows no GST." },
      { id: "p-delete", q: "How do I delete my account?", k: "delete account remove erase data close deactivate privacy dpdp",
        a: "Go to your Profile page and choose “Delete my account”. We email a code to your account's email address to confirm it's you; once you enter it, your account and personal data are deleted straight away and you'll get a confirmation email.\nUnused wallet credit and program access are lost and not refunded. Payment records and receipts are kept, with no link to an account, as Indian tax law requires.",
        links: [{ to: "/profile", label: "My Profile" }, { to: "/privacy-policy", label: "Privacy Policy" }] },
      { id: "p-failed", q: "My payment failed or money was deducted", k: "failed deducted stuck pending error not received access",
        a: "If money left your account but you didn't get access, please contact us with your name, email, the program name and the payment reference from your bank / UPI app, and we'll check it.",
        links: [{ to: "/dashboard", label: "My Dashboard" }, { to: "/contact", label: "Contact page" }], dept: "programs" },
      { id: "p-request", q: "What is a payment request?", k: "payment request pay admin closed price link",
        a: "Sometimes we send a payment request to your registered account for a specific training program (even one that's closed or has no listed price). It appears under “Payment requests” in My Dashboard, is personal to your account, and you pay it through Razorpay. Your wallet credit comes off it when you pay — and if your credit covers it all, you can pay from your wallet alone.",
        links: [{ to: "/dashboard", label: "My Dashboard" }] },
      { id: "p-nobuy", q: "A program has no price or says “Currently closed”", k: "closed no price unavailable request enroll apply not available",
        a: "That program can't be bought online right now. A program with no price (or with every place filled) shows “Request to apply” — send it and we'll reply with pricing and the next batch. A closed one reopens when its next batch is ready." },
    ],
  },
  {
    id: "account", icon: "👤", label: "Account & login",
    faqs: [
      { id: "a-create", q: "How do I create an account?", k: "signup sign up register create account google email",
        a: "Open Log in and enter your email and a password. If the email is new, we ask you to confirm, email a 6-digit code to that address, and create your account with that password once you enter it — or choose “Continue with Google”. An older account made with an email and password can use Google sign-in after you confirm its email in Profile. Then add your full name and phone number in Profile; you need them before buying anything. Use a permanent, valid email — disposable or temporary emails aren't accepted.\nYou need to be at least 16; if you're 16 or 17, a parent or guardian must agree to you using Crix Technology — you confirm this with a tick box when your account is created." },
      { id: "a-forgot", q: "I forgot my password", k: "forgot reset password code otp login cannot working",
        a: "On the Log in box choose “Forgot password” and we'll email you a code. If the code doesn't arrive, call our Training + Internship team and we'll reset it for you.",
        dept: "programs" },
      { id: "a-logout", q: "Why was I logged out?", k: "logout signed out session device inactive timeout",
        a: "For security, an account can be signed in on only one device at a time. While you're signed in on one device, signing in on another is refused — log out on the first one, or wait until it has been inactive for 30 minutes. You're also signed out automatically after 30 minutes of inactivity." },
      { id: "a-profile", q: "How do I change my name, phone or education details?", k: "profile edit update details name phone settings college course branch department semester education year passing",
        a: "Open your Profile page after signing in. Your name, phone number and education (college, course, branch / department, semester and year of passing) can be updated there, under My Details; your password and account deletion have their own tabs there. Your wallet is in My Dashboard → My Wallet.",
        links: [{ to: "/profile", label: "Open Profile" }] },
      { id: "a-dash", q: "Where do I find my programs and certificates?", k: "dashboard my courses my programs training enrolled certificate where find",
        a: "Your offer letter and certificate are emailed to you as PDFs when they're issued; anyone can check one on the Verify page. Everything else is in My Dashboard:\n• My Programs — your training, payment requests and receipts\n• My Applications — where each job application stands, plus Apply / Aptitude test to apply for a role and take its test\n• My Wallet — your credit, its history and expiry dates\n• Refer & Earn — your referral code, what you've earned and withdrawals to UPI\n• Notifications — updates about your applications and wallet\nEnded applications and notifications older than 30 days are cleared automatically, or you can clear them yourself.",
        links: [{ to: "/dashboard", label: "My Dashboard" }, { to: "/verify", label: "Verify a certificate" }] },
    ],
  },
  {
    id: "referrals", icon: "🎁", label: "Wallet & Refer & Earn",
    faqs: [
      { id: "r-wallet", q: "What is the wallet and how do I use it?", k: "wallet credit balance history pay spend add money top up",
        a: "Your wallet holds credit (1 credit = ₹1). It comes from:\n• Your signup bonus, added when you create your account\n• Credit our team adds\nAt checkout the credit is taken off the price automatically, and if it covers the whole price you can pay with the wallet alone. Your balance, history and each credit's expiry date are in My Dashboard → My Wallet.\nBonus credit is valid for a limited time, and there may be a limit on how much of one purchase credit can pay for — the wallet shows both.",
        links: [{ to: "/dashboard", label: "Open my wallet" }] },
      { id: "r-bonus", q: "How do I get my signup bonus?", k: "signup bonus welcome credit free credits new account verify email code",
        a: "Every new account gets bonus credits, added to your wallet as soon as you sign up — with Google or with an email and password. You'll see them in My Dashboard → My Wallet. The bonus is valid for a limited time.",
        links: [{ to: "/dashboard", label: "Open my wallet" }] },
      { id: "r-credit", q: "Can I withdraw wallet credit as cash?", k: "credit cash withdraw transfer money value",
        a: "No. Wallet credit has no cash value and can't be withdrawn, transferred or exchanged. Referral earnings from Refer & Earn are different: those are money you can withdraw to your UPI ID." },
      { id: "r-refer", q: "How does Refer & Earn work?", k: "refer earn referral code friend share reward commission percent invite",
        a: "• Buy any training program — your referral code then appears in My Dashboard → Refer & Earn\n• Share the code (or your share link) with friends\n• When a friend pays for a training program and enters your code at checkout, you earn 5% of what they paid online\n• 10 days after their purchase, withdraw it to your UPI ID — it's paid within 48 hours\nYour friend pays the normal price; the code doesn't give them a discount.",
        links: [{ to: "/dashboard?tab=refer", label: "Open Refer & Earn" }] },
      { id: "r-nocode", q: "Why don't I have a referral code?", k: "no referral code missing where is my code get referral code",
        a: "Your referral code unlocks after you buy your first training program. Once your payment is confirmed, it shows in My Dashboard → Refer & Earn.",
        links: [{ to: "/training-internship", label: "Browse training tracks" }] },
      { id: "r-usecode", q: "How do I use a friend's referral code?", k: "use referral code apply code checkout friend code enter code invalid",
        a: "When you tap Enroll now, open \"Have a referral code?\" in the payment popup, enter the code and tap Apply. It's checked straight away. A code only works if it belongs to someone who has bought a program, and you can't use your own. The price stays the same — the code rewards your friend.",
        links: [{ to: "/training-internship", label: "See tracks" }] },
      { id: "r-withdraw", q: "When and how do I get my referral earnings?", k: "withdraw referral earnings upi payout paid when hold 10 days 48 hours money",
        a: "Each earning is on hold for 10 days after your friend's purchase, then it's ready to withdraw. In My Dashboard → Refer & Earn, enter your UPI ID and the name on that UPI account and tap Withdraw. We send it to your UPI ID within 48 hours and show you the UPI reference. Only money your friend paid online counts — wallet credit they used doesn't earn anything.",
        links: [{ to: "/dashboard?tab=refer", label: "Open Refer & Earn" }] },
    ],
  },
  {
    id: "it", icon: "💻", label: "IT services",
    faqs: [
      { id: "s-offer", q: "What IT services do you offer?", k: "services it build website app development offer list",
        a: "• Website development & web solutions\n• Custom software, SaaS & business systems\n• AI, machine learning & generative AI\n• AI agents & business process automation\n• Chatbots, WhatsApp & customer automation\n• Mobile app development\n• API, payment & third-party integrations\n• Cloud computing, DevOps & infrastructure\n• Cybersecurity, software testing & QA\n• Data analytics & business intelligence\n• Digital marketing & business growth\n• IT consulting, maintenance & technical support",
        links: [{ to: "/services", label: "See all services" }] },
      { id: "s-cost", q: "How much does a project cost?", k: "cost price quote estimate budget charges rate pricing website app project",
        a: "It depends on the scope — pages, features, integrations and timeline. Every engagement starts with a clear written scope and cost estimate, with no surprise line items later. Share your requirements with our IT team for a quote." },
      { id: "s-models", q: "How can we work together?", k: "engagement model fixed price dedicated team hourly retainer hire developer contract",
        a: "Three ways:\n• Fixed price — a clear scope, agreed cost and timeline up front, paid in milestones\n• Dedicated team — a developer or small team embedded in your business, billed monthly\n• Hourly / retainer — ad-hoc support and maintenance, billed hourly or monthly" },
      { id: "s-process", q: "What is your process?", k: "process steps workflow discover estimate build deliver support timeline how long time",
        a: "• Discover — understand your goals, users and constraints\n• Estimate — a clear proposal with timeline, deliverables and cost\n• Build — design and develop in short, reviewable iterations\n• Deliver & Support — ship, test, and stay on for fixes and enhancements\nTimelines depend on the project; we confirm one once we know your requirements." },
      { id: "s-start", q: "How do I start a project with you?", k: "start begin get started contact project enquiry inquiry hire",
        a: "Send the inquiry form on the Services page (or the contact form) with a short description of what you need, or call our IT Services team. We'll reply and set up a quick discussion.",
        links: [{ to: "/services", label: "Services page" }, { to: "/contact", label: "Open contact form" }], dept: "it" },
      { id: "s-redo", q: "Can you redesign my existing website?", k: "redesign upgrade revamp existing site migrate seo performance",
        a: "Yes — from a visual refresh to a full rebuild on a modern stack, with performance and SEO fixes and your redirects preserved." },
      { id: "s-bot", q: "Do you build chatbots?", k: "chatbot bot ai assistant faq lead",
        a: "Yes — rule-based FAQ and lead-capture bots, and AI assistants trained on your own content, for your website and WhatsApp, with hand-off to your team when a human is needed." },
      { id: "s-tech", q: "Which technologies do you use?", k: "technology tech stack react node python flutter database cloud",
        a: "• Web: HTML, CSS, JavaScript, TypeScript, PHP, Python, React, Next.js, Node.js, Express\n• Mobile: Java, Kotlin, Swift, Dart, React Native, Flutter\n• Databases: MongoDB, MySQL, PostgreSQL, MSSQL\n• AI / ML: Python, TensorFlow / PyTorch, LLM APIs, RAG\n• Cloud & tools: AWS / GCP / Azure, Docker, CI/CD, Git",
        links: [{ to: "/about", label: "About us" }] },
      { id: "s-terms", q: "Where are the client terms?", k: "client terms agreement contract nda confidentiality ownership",
        a: "Our client terms cover scope, fees and taxes, timelines, IP, confidentiality, warranties and termination.",
        links: [{ to: "/client-terms", label: "Read client terms" }] },
    ],
  },
  {
    id: "company", icon: "🏢", label: "About & contact",
    faqs: [
      { id: "o-who", q: "Who is Crix Technology?", k: "about company who crix what do you do",
        a: "Crix Technology Private Limited is an Ahmedabad-based technology company with two pillars: IT services for businesses, and a Training + Internship program with an offer letter, certificate and LOR for every trainee. We're virtual-first, serving clients across India and around the world, and learners across India.",
        links: [{ to: "/about", label: "About us" }] },
      { id: "o-phone", q: "What are your contact numbers?", k: "phone number call whatsapp contact mobile reach",
        a: "We have two separate teams, each with its own number — please call the one your question is for:",
        links: [{ to: "/contact", label: "Contact page" }], dept: "both" },
      { id: "o-hours", q: "What are your working hours?", k: "hours timing time open available when reach",
        a: `We're available ${site.hours}. Outside those hours, send the contact form or an email and we'll reply when we're back.`,
        links: [{ to: "/contact", label: "Contact form" }] },
      { id: "o-email", q: "What is your email address?", k: "email mail write reply response",
        a: `Email us at ${site.email}. We reply within two working days.`,
        links: [{ href: `mailto:${site.email}`, label: "Send an email" }] },
      { id: "o-where", q: "Where are you located?", k: "location address office city ahmedabad gujarat visit map",
        a: "We're based in Ahmedabad, Gujarat, and work virtually with clients across India and around the world, and with learners across India.\nRegistered office: G-403, Jalaram Vatika, Nr. Sadguru Bunglows, New Maninagar, Ramol, Daskroi, Ahmedabad – 382449, Gujarat." },
      { id: "o-legal", q: "Is Crix Technology a registered company?", k: "registered legal cin udyam msme genuine trust verify",
        a: "Yes. Crix Technology Private Limited is incorporated under the Companies Act, 2013 (CIN U63122GJ2026PTC179737) and has Udyam registration UDYAM-GJ-01-0667027." },
      { id: "o-privacy", q: "How is my data used?", k: "privacy data personal policy security dpdp",
        a: "Your data is used only to run your account and programs — communication, certificates, payments and (where relevant) joining kits. We don't sell personal data. Payment details are handled by Razorpay, not stored by us. Someone who has the verification code from a document we issued you can see that document's details on our Verify page — never your email or phone number.",
        links: [{ to: "/privacy-policy", label: "Privacy Policy" }] },
      { id: "o-cookies", q: "Do you use cookies?", k: "cookies cookie analytics tracking consent google banner settings",
        a: "Only what the site needs to work — keeping you logged in, your theme and your cookie choice. Google Analytics cookies, which count visits, are used only if you choose “Accept analytics” in the cookie banner, and never for ads. You can change your choice any time from “Cookie settings” at the bottom of every page.",
        links: [{ to: "/privacy-policy", label: "Privacy Policy" }] },
      { id: "o-social", q: "Where can I follow you?", k: "linkedin instagram social media follow",
        a: "Find us on LinkedIn and Instagram.",
        links: [{ href: site.linkedin, label: "LinkedIn" }, { href: site.instagram, label: "Instagram" }] },
    ],
  },
];

export const ALL_FAQS = FAQ_TOPICS.flatMap((t) => t.faqs.map((f) => ({ ...f, topic: t.id })));

const STOP = new Set(["the", "and", "for", "you", "your", "are", "can", "how", "what", "who", "when", "where", "does", "this", "that", "with", "have", "will", "from", "about", "please", "tell", "want", "need", "get", "give", "any", "was", "its", "our", "not", "no", "do", "is", "it", "to", "of", "my", "me", "in", "on", "a", "i"]);

// Lower-case word tokens, with a trailing plural "s" removed so "fees" finds "fee"
// and "apps" finds "app".
const stem = (w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w);
const tokens = (text) => (text.toLowerCase().match(/[a-z0-9₹]+/g) || []).map(stem);

const INDEX = ALL_FAQS.map((f) => ({ f, q: new Set(tokens(f.q)), k: new Set(tokens(f.k)) }));

// Free-text search over whole words: a typed word scores 3 when it is one of a
// question's curated keywords, 2 when it appears in the question itself.
// `minShare`: drop matches scoring under this share of the best one.
export function searchFaqs(text, limit = 3, minShare = 0.5) {
  const words = tokens(text).filter((w) => (w.length > 2 || w === "ai") && !STOP.has(w));
  if (!words.length) return [];
  return INDEX
    .map(({ f, q, k }) => ({ f, score: words.reduce((sum, w) => sum + (k.has(w) ? (q.has(w) ? 4 : 3) : q.has(w) ? 2 : 0), 0) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .filter((r, _, all) => r.score >= all[0].score * minShare) // drop weak "related" matches
    .slice(0, limit)
    .map((r) => r.f);
}
