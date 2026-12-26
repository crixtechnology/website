// ============================================================
// SAB CONTENT YAHI EDIT KARO — poori website ka text is ek
// file mein hai. Baad mein backend banoge to yehi data API
// se aayega (see src/services/api.js).
// ============================================================

export const site = {
  name: "Crix Technology",
  tagline: "IT services for growing businesses — websites, custom software, AI and automation — plus a Training + Internship program with an offer letter, certificate and LOR for every trainee, built and taught by working professionals.",
  city: "Ahmedabad, Gujarat, India",
  eyebrow: "Ahmedabad · Serving pan‑India & globally", // non-breaking hyphen: "pan-India" never splits across lines
  email: "crixtechnology@gmail.com",
  phone: "+91 97232 23588",
  phoneLabel: "IT Services",
  // Who each number is for, shown under it everywhere it appears, so callers
  // reach the right team the first time.
  phoneHint: "Websites, apps & business projects",
  phoneAlt: "+91 97123 65388",
  phoneAltLabel: "Training + Internship",
  phoneAltHint: "Students: programs, careers, payments & accounts",
  whatsapp: "919723223588",             // 91 + 10 digit, bina + ke
  whatsappAlt: "919712365388",
  hours: "Mon–Sat, 10am–6pm IST",
  website: "https://www.crixtechnology.com",
  cin: "U63122GJ2026PTC179737",
  udyam: "UDYAM-GJ-01-0667027",
  legalName: "Crix Technology Private Limited",
  registeredAddress: "G-403, Jalaram Vatika, Nr. Sadguru Bunglows, New Maninagar, Ramol, Daskroi, Ahmedabad – 382449, Gujarat",
  year: new Date().getFullYear(), // the footer's © year keeps itself current
  linkedin: "https://www.linkedin.com/company/crix-technology/",
  instagram: "https://www.instagram.com/crix_technology?igsh=MWI4aWZmY2IzaXhobw==",
};

// Statutory / registration details shown in the "Company Information" block on
// the About page. Only rows with a value are rendered.
export const company = {
  legalName: "Crix Technology Private Limited",
  entityType: "Private Limited Company",
  incorporated: "Under the Companies Act, 2013 (Ministry of Corporate Affairs)",
  authority: "Registrar of Companies, Ahmedabad, Gujarat",
  cin: "U63122GJ2026PTC179737",
  registeredOffice: "G-403, Jalaram Vatika, Nr. Sadguru Bunglows, New Maninagar, Ramol, Daskroi, Ahmedabad – 382449, Gujarat, India",
  jurisdiction: "Ahmedabad, Gujarat, India",
  udyam: "UDYAM-GJ-01-0667027",
};

export const hero = {
  // IT services lead: the rotating words are what we build for clients.
  titleParts: ["We", "build", "the"],
  rotatingWords: ["websites & apps", "AI agents", "custom software", "business automation", "AI chatbots", "digital products"],
  // What screen readers and search engines read as the heading (the rotating
  // word would otherwise only ever give them the first one).
  titleLabel: "We build the websites, software and AI products of tomorrow.",
  titleEnd: ["of", "tomorrow."],
  subtitle:
    "Crix Technology builds websites, custom software, mobile apps, AI agents and automation for businesses across India and worldwide — and trains India's next engineers through a Training + Internship program, taught by the same professionals who build for our clients.",
  meta: [
    { big: "End-to-end", small: "web, app & software builds" },
    { big: "AI-first", small: "agents & automation" },
    { big: "Pan-India", small: "& globally" },
    { big: "Offer + LOR", small: "with every program" },
  ],
};

export const marquee = [
  "React", "Next.js", "Node.js", "Express", "TypeScript", "Python",
  "MongoDB", "PostgreSQL", "MySQL", "LangChain", "CrewAI", "RAG Pipelines",
  "OpenAI & LLM APIs", "Gemini API", "React Native", "Flutter",
  "REST APIs", "JWT Auth", "Docker", "AWS · GCP · Azure", "CI/CD",
];

// Grouped tech stack from the company portfolio — rendered on the About page.
export const techStack = [
  { group: "Web", items: ["HTML", "CSS", "JavaScript", "TypeScript", "PHP", "Python", "React", "Next.js", "Node.js", "Express.js"] },
  { group: "Mobile", items: ["Java", "Kotlin", "Swift", "Dart", "React Native", "Flutter"] },
  { group: "Databases", items: ["MongoDB", "MySQL", "PostgreSQL", "MSSQL"] },
  { group: "AI / ML", items: ["Python", "TensorFlow / PyTorch", "OpenAI & LLM APIs", "RAG (Retrieval-Augmented Generation)"] },
  { group: "Digital Marketing", items: ["Google Analytics", "Google Ads", "Meta Ads Manager", "SEMrush"] },
  { group: "Design & Collaboration", items: ["Figma", "Postman", "Jira / Trello"] },
  { group: "Infrastructure & Tools", items: ["Git", "AWS / GCP / Azure", "Docker", "CI/CD"] },
];

// What each *type* of program issues — a fixed business rule (every
// internship gets all three documents, every course gets a certificate
// only), not a per-entry choice, so it lives here once instead of being
// repeated on every internship/course object. Bug fix (2026-09-12): it used
// to be copied onto each static entry's own `deliverables` field, but the
// live `Course` model (Backend/prisma/schema.prisma) has no such
// field — any course/internship fetched from a real, connected backend
// would have silently lost its deliverable chips. Deriving from `type`
// instead (already a required field on the live model) means InfoCard and
// CourseDetail get correct chips regardless of whether the data came from
// this static fallback or the live API. See [[crix-saas-course-platform]].
export const programDeliverables = {
  // Training + Internship: every program includes the offer letter, training
  // certificate and LOR; a stipend, joining kit or LinkedIn recognition only on some.
  internship: ["Paid mentored training", "Offer letter", "Training certificate", "Letter of Recommendation"],
};

export const internships = [
  {
    tag: "Flagship",
    title: "MERN Stack with AI Integration",
    desc: "Full-stack development from zero to deployed — with AI features woven in from day one.",
    points: ["React, Node.js, Express, MongoDB", "Authentication with JWT", "Gemini API integration", "Capstone: AI-Powered Job Portal"],
  },
  {
    tag: "Advanced",
    title: "AI Agentic Systems",
    desc: "Design agents that reason, use tools, and work in teams — the skill set every company is hiring for.",
    points: ["LangChain & CrewAI frameworks", "RAG pipelines & vector search", "Multi-agent orchestration", "Free-tier stack: Gemini, Groq, Colab"],
  },
  {
    tag: "Structured Track",
    title: "Guided Virtual Internship",
    desc: "A structured, mentor-led curriculum designed to convert students into contributors.",
    points: ["Live sessions with structured decks", "Hands-on labs, not lectures", "Team capstone with code review", "Completion certificate"],
  },
  {
    tag: "Mobile",
    title: "Android Development",
    desc: "Build and ship native Android apps — from UI fundamentals to a deployed project.",
    points: ["Java · Kotlin · React Native", "UI, navigation & local storage", "REST API integration", "3 & 6 month and BCA Special (120 hours) programs"],
  },
];

export const services = [
  {
    tag: "For businesses",
    title: "Website Development & Web Solutions",
    desc: "Static and dynamic websites, landing pages, business websites, e-commerce, web applications, UI/UX, redesign and website modernization.",
    points: ["Static websites", "Dynamic websites", "Landing pages", "Business websites", "E-commerce", "Web applications", "UI/UX", "Redesign", "Website modernization"],
  },
  {
    tag: "For businesses",
    title: "Custom Software, SaaS & Business Systems",
    desc: "Custom software, SaaS platforms, ERP, CRM, inventory management, billing systems, admin panels and business portals.",
    points: ["Custom software", "SaaS platforms", "ERP", "CRM", "Inventory management", "Billing systems", "Admin panels", "Business portals"],
  },
  {
    tag: "For businesses",
    title: "AI, Machine Learning & Generative AI",
    desc: "AI/ML solutions, generative AI, AI-powered applications, document intelligence and AI model integration.",
    points: ["AI/ML solutions", "Generative AI", "AI-powered applications", "Document intelligence", "AI model integration"],
  },
  {
    tag: "For businesses",
    title: "AI Agents & Business Process Automation",
    desc: "AI agents, workflow automation, repetitive task automation, business process digitization and low-code/no-code automation.",
    points: ["AI agents", "Workflow automation", "Repetitive task automation", "Business process digitization", "Low-code/no-code automation"],
  },
  {
    tag: "For businesses",
    title: "Chatbots, WhatsApp & Customer Automation",
    desc: "Website chatbots, AI customer support, WhatsApp Business integrations, lead management, appointment reminders and automated notifications.",
    points: ["Website chatbots", "AI customer support", "WhatsApp Business integrations", "Lead management", "Appointment reminders", "Automated notifications"],
  },
  {
    tag: "For businesses",
    title: "Mobile App Development",
    desc: "Android, iOS, cross-platform apps and progressive web applications (PWAs).",
    points: ["Android", "iOS", "Cross-platform apps", "Progressive web applications (PWAs)"],
  },
  {
    tag: "For businesses",
    title: "API, Payment & Third-Party Integrations",
    desc: "REST APIs, payment gateways, UPI integration, CRM connections, webhooks and third-party software integrations.",
    points: ["REST APIs", "Payment gateways", "UPI integration", "CRM connections", "Webhooks", "Third-party software integrations"],
  },
  {
    tag: "For businesses",
    title: "Cloud Computing, DevOps & Infrastructure",
    desc: "Cloud deployment, hosting configuration, CI/CD, server management, monitoring, backups, disaster recovery and cloud cost optimisation.",
    points: ["Cloud deployment", "Hosting configuration", "CI/CD", "Server management", "Monitoring", "Backups", "Disaster recovery", "Cloud cost optimisation"],
  },
  {
    tag: "For businesses",
    title: "Cybersecurity, Software Testing & Quality Assurance",
    desc: "Security assessments, website protection, vulnerability reviews, manual testing, API testing, automated testing and performance optimisation.",
    points: ["Security assessments", "Website protection", "Vulnerability reviews", "Manual testing", "API testing", "Automated testing", "Performance optimisation"],
  },
  {
    tag: "For businesses",
    title: "Data Analytics & Business Intelligence",
    desc: "Data analysis, Power BI, business dashboards, KPI tracking, reporting, data visualisation, database management and migration.",
    points: ["Data analysis", "Power BI", "Business dashboards", "KPI tracking", "Reporting", "Data visualisation", "Database management", "Database migration"],
  },
  {
    tag: "For businesses",
    title: "Digital Marketing & Business Growth",
    desc: "SEO, local SEO, Google Business Profile, social media management, paid advertising, lead generation and marketing automation.",
    points: ["SEO", "Local SEO", "Google Business Profile", "Social media management", "Paid advertising", "Lead generation", "Marketing automation"],
  },
  {
    tag: "For businesses",
    title: "IT Consulting, Maintenance & Technical Support",
    desc: "IT consulting, digital transformation, technical audits, ongoing maintenance, bug fixes, updates and application support.",
    points: ["IT consulting", "Digital transformation", "Technical audits", "Ongoing maintenance", "Bug fixes", "Updates", "Application support"],
  },
];

// Client delivery process from the company portfolio (distinct from the
// student `process` above). Rendered on the Services page.
export const clientProcess = [
  { n: "01", title: "Discover", desc: "Understand your goals, users and constraints; scope the problem." },
  { n: "02", title: "Estimate", desc: "Share a clear proposal with timeline, deliverables and cost." },
  { n: "03", title: "Build", desc: "Design and develop in short, reviewable iterations." },
  { n: "04", title: "Deliver & Support", desc: "Ship, test, and stay on for fixes and enhancements." },
];

// How clients can engage Crix Technology (no pricing — model descriptions only).
export const engagementModels = [
  { title: "Fixed Price", desc: "Best for projects with a clear, well-defined scope. Agreed cost and timeline upfront, paid in milestones." },
  { title: "Dedicated Team", desc: "Best for ongoing product work. A developer or small team embedded with your business, billed monthly." },
  { title: "Hourly / Retainer", desc: "Best for ad-hoc support, maintenance and small ongoing tasks, billed by the hour or a monthly retainer." },
];

// The kinds of work Crix Technology is set up to deliver end to end.
export const expertise = [
  { title: "Business & e-commerce websites", desc: "Marketing sites, dashboards and online stores for small and mid-sized businesses." },
  { title: "Custom web applications", desc: "Internal tools, booking systems, portals and SaaS-style products built from scratch." },
  { title: "AI / ML features & automation", desc: "Chatbots, recommendation logic, data pipelines and predictive tooling layered into existing products." },
  { title: "Mobile companion apps", desc: "Cross-platform apps that extend a web product to Android and iOS." },
];

// Why clients choose Crix Technology (from the company portfolio).
export const whyCrix = [
  { title: "Full-cycle delivery", desc: "From requirement gathering to deployment and post-launch support, one team owns the outcome end to end." },
  { title: "Transparent estimates", desc: "Every engagement starts with a clear, written scope and cost estimate — no surprise line items later." },
  { title: "Right-sized teams", desc: "We scale the team to the complexity of the job, so small projects don't carry large-project overhead." },
  { title: "Talent pipeline", desc: "Our internship and training programs mean a steady bench of trained developers ready to staff new work quickly." },
];

// The Training + Internship journey, as it works today: pick a program card
// (3 months, 6 months or BCA Special — 120 hours), log in, pay online, train on real tasks from My
// Dashboard, and finish with the documents every program includes.
// Every program includes: offer letter, LOR, training certificate, mentor
// support, real tasks, resume boost and teaching by industry experts. Only the
// joining kit, a stipend and LinkedIn recognition depend on the program.
export const process = [
  { n: "01", title: "Pick a Program", desc: "Choose your track and length — 3 months, 6 months or BCA Special (120 hours). Each card shows its training fee." },
  { n: "02", title: "Enroll Online", desc: "Log in (a new account gets signup bonus credit), tap Enroll now and pay securely with Razorpay — your wallet credit comes off the fee." },
  { n: "03", title: "Train on Real Tasks", desc: "Live classes and recorded lectures in My Dashboard, real project tasks, and a mentor from the industry beside you." },
  { n: "04", title: "Get Your Documents", desc: "Every program includes an offer letter, a training certificate and a Letter of Recommendation (LOR)." },
];

// The two cards under "How it works": what every program includes, and the
// extras only some programs add. `facts` are the short chips at each card's foot.
export const trainingStages = [
  {
    tag: "Included · Every program",
    title: "Training + Internship",
    desc: "Mentored, fully virtual training on real tasks, on the track and length you pick. Enroll and pay online from the program's card — it opens in My Dashboard the moment you've paid.",
    points: ["Offer letter", "Training certificate", "Letter of Recommendation (LOR)", "Mentor support throughout", "Real project tasks", "Learn from industry experts", "A resume boost"],
    facts: ["3 · 6 months · BCA Special (120 hrs)", "Pay online · wallet credit applies"],
  },
  {
    tag: "Extras · Some programs",
    title: "Program extras",
    desc: "Some programs add more on top. A program's details tell you which of these it includes — not every program has them.",
    points: ["Stipend", "Joining kit", "LinkedIn recognition"],
    facts: ["Depends on the program", "Shown in the program's details"],
  },
];

// How performance is assessed during the training.
export const selectionCriteria = [
  { title: "Assignments & tasks", desc: "Quality and on-time submission of every task in the training." },
  { title: "Final project", desc: "How well your final project is built, explained and deployed." },
  { title: "Attendance & participation", desc: "Showing up to live sessions and engaging with your mentor." },
  { title: "Professional conduct", desc: "Communication, honesty and original work throughout." },
];

// What a trainee gets. `optional` ones come only with some programs (the card
// says so); everything else is included in every program.
export const benefits = [
  { icon: "document", title: "Offer Letter + LOR", desc: "Every program includes an offer letter and a Letter of Recommendation." },
  { icon: "award", title: "Training Certificate", desc: "Verified certificate when you complete the training." },
  { icon: "chat", title: "Mentor Support", desc: "A mentor guides you, reviews your work and helps you get unstuck." },
  { icon: "tasks", title: "Real Tasks", desc: "Industry-level project tasks — not just theory." },
  { icon: "briefcase", title: "Resume Boost", desc: "Real project experience to impress top recruiters." },
  { icon: "mentor", title: "Learn from Industry Experts", desc: "Taught by working industry professionals throughout the program." },
  { icon: "home", title: "Work from Home", desc: "Fully virtual — join from anywhere in India." },
  { icon: "star", title: "Stipend", desc: "Given on the basis of your performance, on programs that offer one.", optional: true },
  { icon: "gift", title: "Joining Kit", desc: "A welcome kit shipped to your address, on programs that include one.", optional: true },
  { icon: "linkedin", title: "LinkedIn Recognition", desc: "An official LinkedIn recommendation, on programs that include it.", optional: true },
];

// Counted from the lists above, so these can't drift from what the site shows.
export const stats = [
  { value: internships.length, suffix: "", label: "Training tracks" },
  { value: process.length, suffix: "", label: "Steps from training to internship" },
  { value: 12, suffix: "+", label: "Technologies taught" },
  { value: 100, suffix: "%", label: "Hands-on labs" },
];

export const about = {
  heading: "Built in Ahmedabad. Serving pan-India and globally.",
  body: "Crix Technology Private Limited is a technology and training company with two pillars: IT services for growing businesses, and a Training + Internship program — paid, mentored training on real tasks, with an offer letter, a training certificate and a Letter of Recommendation for every trainee. Our curricula and products are built by working developers — so students learn, and clients get, what industry actually uses in production.",
  overview:
    "Crix Technology Private Limited is an Ahmedabad-based technology company offering IT services, custom software development, and a Training + Internship program: paid, mentored training on real tasks, with an offer letter, a training certificate and a Letter of Recommendation for every trainee. We're virtual-first — delivered remotely from our Ahmedabad base — working with businesses across India and around the world that need dependable engineering support, and with learners across India who want hands-on, real-world project experience, particularly in web development and AI/ML.",
  history:
    "Registered as a private limited company in Gujarat (CIN U63122GJ2026PTC179737), Crix Technology was built around two connected ideas: giving businesses a dependable extended engineering team for software and web work, and giving learners a mentor-led route into real project experience in web development and AI/ML — a model in which the training arm also feeds a talent pipeline for client delivery work.",
  facts: [
    { title: "Pan-India & globally", desc: "Virtual-first delivery, from Ahmedabad to clients globally" },
    { title: "Production-first", desc: "Every module ends in something deployed" },
    { title: "Free-tier stack", desc: "Gemini, Groq & Colab — no paid tools required" },
    { title: "Small cohorts", desc: "Direct mentor feedback, real code review" },
  ],
};

// ============================================================
// LEGAL — Privacy Policy & Terms of Service. Rendered verbatim
// on /privacy-policy and /terms-of-service.
// ============================================================
export const legal = {
  updated: "Effective date: October 2026 · Last updated: December 2026",
  privacy: {
    intro:
      "At Crix Technology, we are committed to protecting your privacy. This policy explains how we collect, use, and safeguard your personal information when you use our website, our Training + Internship program.",
    sections: [
      {
        title: "1. Information We Collect",
        content: `When you create an account, enroll in a training program, apply for an internship, or contact us, we collect:
• Full name, email address, phone number
• Education details — your college or university, course, branch / department, semester and year of passing — if you add them to your profile
• College/university name and year of study, if you give them when applying for a training program
• Training track or internship preference
• Training performance — your assignments and tasks, project work, attendance and your mentor's assessment, which we use to assess your training and issue your certificate and Letter of Recommendation
• Offer letters, certificates and Letters of Recommendation we issue you — the details printed on them (your name, email address, college, enrollment number, internship domain, position, dates and mode), their reference number and verification code, a copy of the PDF we issued, and how many times each has been checked on our Verify page
• If your program pays a stipend — the details we need to pay it, which we ask you for at that time
• Account credentials — either a password, stored as a secure one-way hash and never in plain text, or, if you choose "Continue with Google", the name, email address, and account identifier provided to us by Google
• Postal address — when you join a training program that includes a joining kit, so we can ship it
• Purchase records — what you bought or upgraded, the plan, the amount paid, any discount or wallet credit used, and your receipt details
• Wallet activity — the credit added to and spent from your wallet
• Refer & Earn — your referral code, the purchases made with it (the buyer's first name, the program and the amount paid), what you earned, and, when you ask to withdraw, the UPI ID and the name on that UPI account you give us, with the payment reference once we pay you. If someone used your code, we tell them only your first name, at checkout
${/* FREE-INTERNSHIP OFF: Free internship applications — */""}• Internship applications — the details you enter in our application form (a Google Form) and the CV you upload with it, which reach us through Google Forms and are used only to consider your application and to contact you about the aptitude test and interview
• Careers applications — the roles you apply for, a CV you uploaded on this website${/* FREE-INTERNSHIP OFF: (for a free internship applied for here before the form was introduced) */""}, your aptitude-test answers and result, and, during the test, webcam photos taken at regular intervals, your IP address, device and browser details, and any test-rule warnings. Where your browser supports it, each webcam photo is checked on your own device only for whether a face is visible, or more than one; we keep just that result ("no face" / "more than one face"). This is not face recognition: we don't identify you from your face or create any biometric template
• Your agreement to our Terms & Conditions — the date and time you ticked the box before each payment
• Help chat questions — if the site's help assistant has no answer to something you type, we may save that question (without your name or contact details, and with any email address, phone number or link removed) so we can improve its answers
• Any messages or project submissions you send us

Payment for a Training + Internship program (made at the online checkout when you enroll), a plan upgrade, or a payment request sent to your account is collected and processed securely on this website through our payment partner, Razorpay — see "Payment Processing" below. Training programs on our Training + Internship page are paid. Applying for a role on ${/* FREE-INTERNSHIP OFF: our Careers or Free Internship pages */""}our Careers page, and taking its aptitude test, is free; no payment details are collected when you apply.`,
      },
      {
        title: "2. How We Use Your Information",
        content: `We use the information you provide to:
• Create and maintain your account, and verify your identity when you log in
• Process your training enrollment or internship application
• Assess your performance during the training, issue your offer letter, training certificate and Letter of Recommendation, and pay your stipend where your program includes one
• Run the aptitude test for a role you apply for — mark it, check that it was taken fairly and by you, and decide shortlisting and selection
• Grant and manage access to your training's live-class schedules and recorded lectures
• Send you tasks, updates, and certificates via email
• Let anyone you show an offer letter or certificate to — for example a college or an employer — check on our Verify page that it is genuine, and detect forged or altered copies
• Send account and transaction emails — one-time verification codes, receipts, payment requests, wallet credit notices, and security notices such as a password change
• Verify that your email address is really yours — for example before a signup bonus is added to your wallet
• Pay your referral earnings to the UPI ID you give us, and tell you when they are paid
• Detect and prevent fraud and misuse — of signup bonuses, wallet credit, referrals and the aptitude test
• Ship your joining kit, where your program includes one, to the address you give us
• Respond to your queries and support requests
• Improve our programs and website experience
• Tell you about new training batches — if we send such announcements, each one will tell you how to opt out, and opting out never affects account or transaction emails`,
      },
      {
        title: "3. Information Sharing",
        content: `We do not sell, trade, or rent your personal information to third parties. We may share information only in these limited circumstances:
• With service providers who assist in operating our website, under their own confidentiality and security obligations — our website hosting and database providers; our cloud storage provider, which stores aptitude-test webcam photos and uploaded CVs (in a private store) and recorded lectures; Cloudflare, which delivers recorded lectures; Razorpay for payment processing; Google for "Sign in with Google" authentication and (where enabled) Google Analytics for aggregate site-usage statistics; and our email provider for sending account and transaction emails
• With courier or delivery partners — only your name, phone number and postal address, to deliver a joining kit
• With our bank or UPI app — only the UPI ID and name you give us, to send you your referral earnings
• With anyone who checks a document we issued you — entering its verification code or scanning its QR code on our Verify page (crixtechnology.com/verify) shows the details printed on that document: your name, college, internship domain, position, duration, dates, mode, issue date, signatory and whether it is valid or revoked, with your enrollment number partly hidden. Your email address and phone number are never shown. The code is printed only on your document, so only people you give it to can look it up. A document can also be looked up by its reference number together with the full name printed on it — never by the number alone; this is how documents issued before verification codes are checked. If someone uploads a PDF there to check it, the file is only compared with the documents we issued and is not stored
• If required by law or to protect the rights and safety of Crix Technology or its users
• With your explicit consent`,
      },
      {
        title: "4. Payment Processing",
        content: `All payments on this website — for Training + Internship programs, plan upgrades and payment requests — are processed through Razorpay, a licensed payment aggregator regulated by the Reserve Bank of India. When you make a payment, your card, UPI, net-banking, or wallet details are entered directly into Razorpay's secure payment interface and are never transmitted to or stored on Crix Technology's own servers — we receive only a payment status, an order/transaction reference, and the amount paid. Please refer to Razorpay's own privacy policy for details on how it handles your payment data.`,
      },
      {
        title: "5. Data Storage & Security",
        content: `Your data is stored securely and we take reasonable technical and organizational measures to protect it from unauthorized access, loss, or misuse — including hashing passwords and never storing payment card or UPI PIN details ourselves. However, no method of transmission over the internet is 100% secure.`,
      },
      {
        title: "6. Data Retention",
        content: `We retain your account and training-related information for as long as your account remains active, and for a reasonable period afterward to respond to queries, resolve disputes, and comply with our legal obligations. Financial and transaction records — training program payments, any aptitude-test fee paid in the past, receipts, wallet credit, referral earnings and the withdrawals paid to you, and the record of when you accepted our Terms & Conditions for each payment — are retained for the period required under applicable Indian tax and accounting law.

Careers applications and aptitude-test results are kept while your account is active, so we can answer questions about a hiring decision. Aptitude-test webcam photos are kept only as long as needed to check that a test was taken fairly: they are deleted automatically 6 months after your application is closed (selected, not shortlisted or rejected), and in any case no later than 12 months after the test. They are deleted straight away if your account is deleted. ${/* FREE-INTERNSHIP OFF: for a free internship */""}CVs uploaded on this website follow the same periods as the webcam photos.

Records of the offer letters and certificates we issue are kept long-term, so that the documents can still be verified years later by colleges and employers. Deleting your account does not delete them; they are no longer linked to an account, and the Verify page keeps showing them. If a document was issued in error, we revoke it and the Verify page then shows it as no longer valid; to ask about a document issued to you, write to crixtechnology@gmail.com. ${/* FREE-INTERNSHIP OFF: Free internship applications */""}Internship applications made through our application form (the details and the CV) are kept until that round of selection is finished and for up to 12 months afterward, and are deleted earlier if you ask us to.

You can delete your account yourself at any time, from your Profile page ("Delete my account"). We email a one-time code to your account's email address to confirm it's you, and once you enter it your account is deleted straight away — your profile, training access, wallet credit, referral code and referral earnings, careers applications (with any CVs) and aptitude tests (with their webcam photos), notifications and contact-form messages. Unused wallet credit, referral earnings not yet paid to you, and remaining training access are lost and are not refunded. While a referral withdrawal is being paid, the account can't be deleted until it has been paid. The only things we keep are your payment records and receipts, with no link to an account, for as long as Indian tax and accounting law requires, along with a record that your account was deleted that contains no personal details. We email you a confirmation when it's done. If you can't log in, you can ask us to delete your account by writing from your registered email address to crixtechnology@gmail.com.`,
      },
      {
        title: "7. Cookies & Similar Technologies",
        content: `When you log in, an authentication token is kept in your browser's session storage for that tab only: it is cleared when you close the tab, and you are signed out automatically after 30 minutes of inactivity. For security, an account can be signed in on only one device at a time — while it is signed in on one device, signing in on another is refused until you log out on the first, or it has been inactive for 30 minutes.

We also use your browser's local storage for a few small conveniences: your light/dark theme choice, and your cookie choice (below). These are needed for the site to work as you'd expect, so we don't ask for them.

Analytics cookies are different: we use them only if you agree. When Google Analytics is enabled, a banner asks you the first time you visit, and nothing from Google Analytics is loaded until you choose "Accept analytics". If you accept, its cookies collect aggregate usage statistics (such as pages viewed and checkout steps reached) to help us improve the website — never for advertising. "Decline" works exactly as well as "Accept", and you can change your mind at any time from "Cookie settings" at the bottom of every page; declining after accepting stops analytics straight away and removes its cookies. You can also block or clear cookies and site data in your browser settings; doing so will sign you out and may affect some features.`,
      },
      {
        title: "8. Third-Party Links & Services",
        content: `Our website may contain links to third-party websites, and integrates third-party services such as Razorpay (payments), Google (sign-in, the Google Form ${/* FREE-INTERNSHIP OFF: used to apply for a free internship */""}used for internship applications — where the details and CV you submit are collected through Google Forms — and, where enabled, Google Analytics), Cloudflare (video delivery), cloud storage for test photos and lectures, and WhatsApp (contact and training inquiries), and uses courier partners to deliver kits. We are not responsible for the privacy practices or content of these third parties. We encourage you to review their respective privacy policies before using them.`,
      },
      {
        title: "9. Your Rights",
        content: `You have the right to:
• Access the personal information we hold about you
• Request correction of inaccurate data
• Delete your account and personal data — yourself, from your Profile page, or by asking us (subject to legal and record-keeping obligations; see "Data Retention")
• Withdraw consent you have given — for communications, or for webcam monitoring (an aptitude test can't be taken without it, and withdrawing it doesn't affect a test already taken)
• Nominate another person to exercise these rights on your behalf in the event of your death or incapacity, as provided under the Digital Personal Data Protection Act, 2023
• Have your grievances about how we handle your personal data addressed by our Grievance Officer (see below)

To exercise any of these rights, contact us at crixtechnology@gmail.com. If you are not satisfied with how we resolve a grievance, you may complain to the Data Protection Board of India once it is accepting complaints under the Digital Personal Data Protection Act, 2023.`,
      },
      {
        title: "10. Children's Privacy",
        content: `Our services are intended for students who are 16 years of age or older. We do not knowingly collect personal information from anyone under 16.

Under the Digital Personal Data Protection Act, 2023, anyone under 18 is a child. If you are 16 or 17, you may create an account only with the permission of your parent or legal guardian, and by creating it you confirm that they have agreed to you using our services and to this Privacy Policy. We record the date and time of that confirmation. We never use the personal data of users under 18 for targeted advertising. Where Google Analytics is enabled, it collects only aggregate site-usage statistics (see "Cookies & Similar Technologies").

The Careers aptitude test, which uses webcam monitoring, is open only to candidates aged 18 or older, who confirm their age when they apply or before they start the test.

If you are a parent or guardian and believe your child has given us personal data without your permission, or if you believe we hold data about someone under 16, please contact us and we will delete it.`,
      },
      {
        title: "11. International Users",
        content: `Crix Technology is based in India, and your information is collected, stored, and processed in India. If you access our services from outside India, you consent to the transfer and processing of your information in India, which may have data protection laws different from those of your home country.`,
      },
      {
        title: "12. Grievance Officer",
        content: `In accordance with the Information Technology Act, 2000 and the rules made thereunder, Crix Technology has designated a Grievance Officer to address complaints or concerns regarding this Privacy Policy or the processing of your personal data.

Grievance Officer
Email: crixtechnology@gmail.com
Address: G-403, Jalaram Vatika, Nr. Sadguru Bunglows, New Maninagar, Ramol, Daskroi, Ahmedabad – 382449, Gujarat, India

We aim to acknowledge grievances within 24 hours and resolve them within 30 days of receipt, as required under applicable law.`,
      },
      {
        title: "13. Changes to This Policy",
        content: `We may update this Privacy Policy from time to time. Any changes will be posted on this page with an updated effective date. We encourage you to review this policy periodically.`,
      },
      {
        title: "14. Contact Us",
        content: `If you have any questions or concerns about this Privacy Policy, please reach out to us:

Email: crixtechnology@gmail.com
IT Services: +91 97232 23588
Training + Internship: +91 97123 65388
Location: Ahmedabad, Gujarat, India`,
      },
    ],
  },
  terms: {
    intro:
      "Please read these Terms of Service carefully before using Crix Technology's website, enrolling in our Training + Internship program, or applying for a role through our Careers page. These terms constitute a legally binding agreement between you and Crix Technology. You will be asked to tick \"I have read and agree to the Terms & Conditions\" before every payment on this website — no payment can be made without it.",
    sections: [
      {
        title: "1. Acceptance of Terms",
        content: `By accessing or using Crix Technology's website, Training + Internship program, or careers and aptitude-test services, you agree to be bound by these Terms of Service. If you do not agree with any part of these terms, please do not use our services.

Before you pay for anything on this website — a training program, a plan upgrade or a payment request — you must tick the box confirming that you have read and agree to these Terms & Conditions. The Pay button stays disabled until you do, and the date and time you agreed is recorded with that payment. By ticking the box and completing the payment, you confirm that you have read and accepted these Terms, including the payment and refund rules in section 6, as they stand on the date of that payment.`,
      },
      {
        title: "2. Eligibility",
        content: `Our Training + Internship program is open to:
• Students currently enrolled in a college or university
• Recent graduates (within 1 year of graduation)
• Individuals who are at least 16 years of age

If you are 16 or 17, you may use our services only with the permission of your parent or legal guardian, who agrees to these Terms and our Privacy Policy on your behalf. When creating an account you confirm that you are 18 or older, or that you have this permission. Careers roles and the aptitude test are open only to candidates aged 18 or older (see section 8).

Our Training + Internship program and careers roles (including the aptitude test) are open only to residents of India. Our IT services are available to clients in India and abroad, under our Client Services Terms.

By applying, you confirm that you meet the eligibility criteria.`,
      },
      {
        title: "3. User Accounts & Registration",
        content: `To join a training program or access its live classes and recorded lectures, you must have an account. You create one by logging in with a valid email address and a password of your choice (an email with no account yet gets a new account once you confirm and enter the 6-digit code we send to that address, which shows the address is yours), or by signing in with your Google account. Google sign-in can be used with an account created with an email and password only after that account's email address has been confirmed. Before you buy anything, you must add your full name and phone number to your profile. You agree to:
• Provide accurate, current, and complete information in your account and profile
• Keep your password confidential and not share your account with anyone else
• Notify us immediately of any unauthorized use of your account
• Register with a permanent, valid email address — disposable or temporary email services are not accepted

For your security, an account can be signed in on only one device at a time — while it is signed in on one device, signing in on another is refused until you log out on the first, or it has been inactive for 30 minutes — and you are signed out automatically after 30 minutes of inactivity.

You are responsible for all activity that occurs under your account. Crix Technology reserves the right to suspend or terminate accounts registered with false information or used in violation of these Terms. Admin accounts are provisioned only by Crix Technology and are not available through public registration.`,
      },
      {
        title: "4. Training + Internship Program",
        content: `Crix Technology offers a virtual Training + Internship Program, listed on the Training + Internship page. Each program is a paid (not free), mentored, virtual training on real tasks, on the track you enroll in. Its price is set by Crix Technology and shown on its card and its page before you enroll (see section 6), and it runs for the duration shown there — 3 months, 6 months or BCA Special. BCA Special is a short program designed for BCA students: 120 hours of training, which you have 60 days from its start to complete; your access to it ends after those 60 days. Where a track is offered in more than one length, its card lets you pick the length. 1-month and 2-month programs are no longer offered; anyone already enrolled in one keeps it on the terms they enrolled on.
• Included in every program — an offer letter, a training certificate, a Letter of Recommendation, mentor support, real project tasks and teaching by industry professionals.
• Only on some programs — a stipend, a joining kit and LinkedIn recognition. A program's details, or its offer letter, say which of these it includes; a program that does not list one does not include it. Where a stipend is offered, it is given on the basis of the trainee's performance: whether it is paid, and how much, depends on their performance during the program as assessed by Crix Technology. Its terms are stated in the offer letter.

There is no aptitude test for Training + Internship: you enroll by choosing a program and paying its training fee online (section 6), and your seat is confirmed when that payment is confirmed. Aptitude tests apply ${/* FREE-INTERNSHIP OFF: Free Internship and */""}only to Careers roles (section 8). Any "Starts on" shown for a track or role is an estimate of when the batch or role begins; the actual start is confirmed to you before it begins.

Enrolling in and paying for a program does not guarantee a stipend (even where a program offers one, it depends on your performance), a job, or any employment outcome. The training fee is for the program only.

Opportunities without a fee are not part of this program: they are listed as roles on our Careers page, under section 8. Whichever track you join, by enrolling you agree to:
• Complete assigned tasks honestly and on time
• Submit original work — plagiarism will result in immediate disqualification
• Maintain professional conduct in all communications
• Not share confidential task materials with third parties

Some programs include a physical joining kit — not every one does; the program's details ("Also includes") tell you whether yours includes one. Where it does, the kit is shipped to the postal address you give us. Delivery times depend on your location and the courier; please make sure your address is complete and correct — Crix Technology is not responsible for a kit that is delayed or lost because of an incorrect or incomplete address, or for delays caused by the courier.

Every trainee receives an offer letter for their program. A training certificate and a Letter of Recommendation are issued upon satisfactory completion of all assigned tasks.`,
      },
      {
        title: "5. Training Content",
        content: `Training content provided by Crix Technology — live classes, recorded lectures and materials — is for your personal, non-commercial use only. You may not:
• Reproduce, redistribute, or resell any training material
• Share login credentials or access links with others
• Record or screen-capture live classes or recorded lectures without written permission`,
      },
      {
        title: "6. Payments, Refunds & Cancellations",
        id: "refunds",
        content: `Payment rules at a glance:
• Every payment on this website is made through Razorpay, in Indian Rupees, and is priced by Crix Technology's servers — the amount shown at checkout is the amount charged.
• You must tick "I have read and agree to the Terms & Conditions" before each payment.
• A receipt is issued for every confirmed payment and can be downloaded from your My Dashboard.
• All payments are final and non-refundable once completed, except as stated in this section or required by law.
• Applying for a role and taking its aptitude test are free, so there is nothing to refund.
• If money is debited from your account but the payment fails or is not confirmed, Razorpay or your bank normally reverses it automatically within 5–7 working days. If it is not reversed, or the item you paid for is not unlocked, contact us with your payment reference and we will resolve it.
• If you are charged twice for the same order, the duplicate payment is refunded to the original payment method once verified.

Training programs on our Training + Internship page are paid programs, offered in durations of 3 months, 6 months or BCA Special (120 hours of training, to be completed within 60 days). You enroll by choosing a program and paying its training fee through the online checkout while logged in to your account; your enrollment is complete when that payment is confirmed. You may also contact our Training + Internship team by phone or message before enrolling, and Crix Technology may instead send a payment request for the training fee to your account (see "Payment requests" below). The internship that follows is not sold: it is offered only to selected trainees (see section 4). Wherever a price is shown, it (along with any active discount) is as displayed on the program's page at the time of purchase and is payable in full through our payment partner, Razorpay, at checkout — see our Privacy Policy for how payment data is handled.

How prices are shown before you log in: until you log in, a program's fee is shown only in part — its first and last digit, with the digits between replaced by X and an asterisk (*) after it (for example ₹3XX9*). Where Crix Technology is offering a signup bonus, that partly hidden fee is the price after the signup bonus a new student account receives has been taken off, applied the way wallet credit is at checkout (section 7); the note under the price says so. It is a guide only. The signup bonus is added only to a new account, once, and may have an expiry date and a limit on how much of one purchase it may pay for; if your account is not new, or your bonus has been used or has expired, you will not get that reduction. Once you log in, the full price is shown, together with what you would pay after your own wallet credit, and the amount shown at checkout is the amount you pay. A training program is open for enrollment only once Crix Technology has opened it for enrollment; a program shown without a listed price, or marked "Currently closed", is not available for purchase — use the "Request to apply" option on its page, or call or message our Training + Internship team, to ask about pricing or upcoming availability. The same applies to a program whose places are all filled.

Plans and upgrades: a training program may be offered in more than one plan (Basic, Plus or Pro), each with its own price and features as described on the program's page at the time of purchase. If you hold a plan on a program, you may upgrade to a higher plan where one is offered, by paying the difference between the higher plan's current price and what you have already paid for that enrollment. An upgrade changes only your plan — not your access start or end dates — and wallet credit does not apply to upgrades.

Payment requests: Crix Technology may also send a payment request to a specific registered account for a particular training program, at an amount and (where applicable) plan set by us — including for a program that is currently closed or has no listed price. A payment request appears under "Payment requests" in your My Dashboard, is personal to your account, and can be paid only by you through Razorpay. Paying it grants you access to that training program on the same terms as a regular purchase, and a receipt is issued in the same way. Crix Technology may cancel a payment request that has not yet been paid; a request is not an offer to anyone else. When you pay a payment request, your wallet credit comes off the requested amount, as at checkout (section 7) — and if your credit covers the whole amount, you can pay it with your wallet alone.

Access to a purchased training program's live-class schedule and recorded lectures is granted upon confirmed payment and remains tied to your account. Crix Technology may reschedule live sessions, substitute mentors, or make reasonable changes to program content and delivery format, provided the overall quality and scope is not materially reduced.

Applying for roles on our Careers page is free; it is covered by section 8.

All training purchases, including plan upgrades and payments made against a payment request, are final. Crix Technology does not offer refunds or cancellations once payment has been completed, regardless of whether materials, recordings, or live sessions have been accessed. Please review the program's details and use the "Request to apply" option on its page to ask any questions before purchasing. This clause does not affect any statutory right you may have under applicable consumer protection law.`,
      },
      {
        title: "7. Wallet and Refer & Earn",
        content: `Your wallet. Your Crix wallet holds credit you can spend on training programs. 1 credit = ₹1. Credit reaches your wallet in only two ways: as a signup bonus when you create a new student account (where Crix Technology is offering one), added as soon as the account is created; or when Crix Technology adds credit to your account. No other action — applying for a role, taking an aptitude test, enrolling or anything else — earns credit. Your balance, and every change with its note, is shown on your Profile page and in your My Dashboard.

Spending credit. Wallet credit is taken off the price automatically at checkout and when you pay a payment request, up to the share of a purchase that wallet credit may pay for, as shown in your wallet. If your credit covers the full price of a training program, you can pay with your wallet alone, without a card or UPI payment. When you pay through Razorpay, the minimum payable on an order is ₹1, so credit never reduces such an order below ₹1. Credit applied to a checkout or payment you have started but not yet paid may be held for it until it is paid or abandoned. Wallet credit does not apply to plan upgrades, although an amount you paid from your wallet counts as paid when your upgrade price is worked out.

Limits. Wallet credit has no cash value. It cannot be withdrawn, transferred to another account or exchanged for money, and can be used only for purchases on crixtechnology.com. Signup bonus credit is valid until the date shown beside that credit in your wallet; credit that has expired is removed from your wallet automatically and cannot be restored. Credit added by Crix Technology, and any referral credit earned before the referral program ended, does not expire. Crix Technology may add credit to, or take credit away from, a wallet — for example to correct a mistake — and every change appears in your wallet history. Because purchases are final (section 6), credit spent on a purchase is not returned if you later cancel it or stop using it. If your account is deleted, any remaining credit is lost.

Offer codes have ended and can no longer be used. Credit already in your wallet, including any referral credit earned under our earlier referral program, stays and can be spent as described above. Crix Technology may refuse, withhold or reverse any credit obtained through fake or duplicate accounts or other misuse.

Refer & Earn. Once you have bought a training program, you get a personal referral code in My Dashboard → Refer & Earn. You cannot get a referral code without first buying a training program. When someone else pays for a training program and enters your code at checkout, you earn 5% of the amount they pay online through Razorpay. Wallet credit they use is not money paid, so it earns nothing, and a purchase paid entirely from a wallet earns nothing. Plan upgrades and payment requests do not take a referral code. You cannot use your own code. The person using your code pays the normal price; a referral code gives them no discount. A code is checked when it is entered at checkout, and a code that is not valid cannot be used.

Referral earnings are money, separate from wallet credit. Each earning is held for 10 days from the date of the purchase it came from. During that time Crix Technology may cancel it, for example if the purchase is refunded or reversed, or if the referral breaks these terms. After the 10 days, the earning can be withdrawn. To withdraw, you give us a UPI ID in your own name and the name on that UPI account. Everything available to withdraw is requested at once, and only one withdrawal can be in progress at a time. Crix Technology pays a withdrawal to that UPI ID within 48 hours of your request and gives you the UPI transaction reference. You are responsible for giving a correct UPI ID; a payment sent to the UPI ID you gave is treated as paid to you. If a withdrawal cannot be paid, for example because the UPI ID is not valid, we tell you why and the amount goes back to your available earnings. Referral earnings cannot be spent at checkout, cannot be moved into your wallet as credit, and are not transferable. Any tax due on your referral earnings is your responsibility.

Fair use. Referrals are for genuine purchases by other people. Using fake or duplicate accounts, referring yourself, buying with your own code through another account, or otherwise misusing the program is not allowed. Crix Technology may cancel earnings obtained this way, refuse or reverse a withdrawal, or stop a person from taking part. Crix Technology may change or end Refer & Earn at any time by updating these terms; earnings already available to withdraw when it ends will still be paid. If your account is deleted, any referral earnings not yet paid to you are lost.`,
      },
      {
        title: "8. Careers, Aptitude Test & Selection",
        id: "careers",
        content: `Applying. Roles listed on our Careers page are open to the applicants described on each role, who must be 18 years of age or older. To apply, you need a registered student account, and you confirm you are 18 or older when you apply (or, if we give you access to a test directly, before you start it). If we find that a candidate is under 18, we may cancel the application and delete their test data. You can hold only one open application per role; once an application ends without an offer (not shortlisted or rejected), you may apply for that role again, but only after a waiting period we set (you're told the date if you apply too soon).

${/* FREE-INTERNSHIP OFF: Free internships. Some internships are listed on a separate page, open to students of any field; applying, the aptitude test and the internship itself are free, and no payment is taken. You apply for one through the application form linked from that page, which is a Google Form: you sign in with a Google account, fill in your details and upload your CV (a PDF, true and in your own name), and your answers and CV reach us through Google Forms, whose own terms and privacy policy also apply. After reviewing your application we may contact you, at the email address you gave, about an aptitude test and then an interview; submitting the form does not guarantee a test, an interview or selection. Free internships are unpaid: no stipend is paid. The roles, durations, mode and expected start shown on that page are a guide; the start shown is an estimate, and the actual start date is given to selected candidates with their offer letter. A candidate who applied for a free internship on this website before the form was introduced continues under the test rules below. */""}No fee to apply. Applying for a role and taking its aptitude test are free — no payment is taken and no receipt or wallet credit is issued. After you apply, Crix Technology decides whether to give you access to the aptitude test; we tell you by email and in your dashboard when it is ready. Crix Technology may also give a specific student access to a test directly. Applying does not guarantee access to a test, an interview or selection. Crix Technology does not ask applicants for a registration, test or processing fee; if anyone asks you for one in our name, do not pay and tell us. Where a candidate paid an aptitude-test registration fee or a test processing fee before these fees were removed, that fee was returned in full to their Crix wallet as credit, 1 credit per rupee, on the wallet terms in section 7, and is not refunded in cash.

The test. You get one attempt per application. Once started, the timer runs continuously until it ends — closing the page, losing your connection or turning off your device does not pause it, and the test is submitted automatically when the time is up. The test is marked by our servers, with marks for each correct answer and, where shown, marks taken off for each wrong answer. You need a laptop or desktop computer, a stable internet connection, and (where required) a working webcam; Crix Technology is not responsible for an attempt affected by your device, browser, power supply or internet connection.

Test rules and proctoring. To keep the test fair, you agree that:
• The test runs in full screen; leaving full screen, switching to another tab, window or app, or the test window losing focus each count as a warning
• After the number of warnings shown before you start, the test is submitted automatically
• Copying, pasting, right-clicking, selecting text and screenshot shortcuts are disabled, and attempts to use them are recorded
• Your webcam takes a photo at regular intervals during the test, and your IP address, device and browser details are recorded with your attempt, to confirm that you — and only you — are taking it. The photos are deleted automatically 6 months after your application is closed, and in any case within 12 months of the test (see our Privacy Policy)
• You must take the test yourself, alone, without help from any other person, website, tool or AI service, and must not copy, record, share or publish any question
Breaking these rules, attempting to tamper with the test, or having someone else take it for you leads to disqualification, may lead to your account being suspended, and may stop you from applying again.

Results and selection. Your score, marks and answers are used by Crix Technology to decide shortlisting and are not shared with you. We aim to tell you whether you have been shortlisted within 7 days of submitting the test; shortlisted applicants are invited to an online interview, and selected applicants receive an offer letter. Passing the test does not guarantee an interview, selection, an offer, a stipend or employment. Selection decisions, cut-off scores and stipends are at Crix Technology's sole discretion and are final. Crix Technology may close, change or withdraw a role at any time.`,
      },
      {
        title: "9. User Conduct",
        content: `When using our website or services, you agree not to:
• Provide false or misleading information during registration
• Engage in any activity that disrupts or interferes with our services
• Attempt to gain unauthorized access to our systems
• Use our platform for any unlawful or harmful purpose`,
      },
      {
        title: "10. Intellectual Property",
        content: `All content on this website — including text, graphics, logos, icons, and training material — is the property of Crix Technology and is protected by applicable intellectual property laws. You may not use, copy, or distribute any content without our prior written consent.`,
      },
      {
        title: "11. Certificates & Credentials",
        content: `Certificates of completion are issued to students who meet the attendance, assessment, and project/assignment requirements specified for the respective training program, and who have no outstanding fee dues or unresolved disciplinary action. Certification reflects successful completion of the training program and does not constitute a guarantee of employment, salary, or any specific career outcome. Crix Technology reserves the right to withhold or revoke a certificate in cases of academic dishonesty, non-payment of fees, or breach of these Terms. Misrepresenting the nature of a Crix Technology certificate (e.g., claiming it is a government-issued credential) is strictly prohibited.

Verifying offer letters, certificates and Letters of Recommendation. Every offer letter, certificate and Letter of Recommendation (LOR) Crix Technology issues carries a unique reference number (for example CRIX/INT/2026/12/00001 for an offer letter, CRIX/CERT/… for a certificate, CRIX/LOR/… for a Letter of Recommendation), a verification code and a QR code. They are emailed to the address you gave us when they are issued; a Letter of Recommendation is issued together with your certificate. Anyone can check one, free and without an account, on our Verify page (crixtechnology.com/verify) by entering the code, scanning the QR code, or uploading the PDF. A document is genuine only if the Verify page shows it as valid and with exactly the same details; an uploaded PDF counts as an original only if it is the unchanged file we issued. Our record on the Verify page is the authoritative version of a document. Offer letters and certificates issued before this system was introduced (reference numbers ending in four digits) carry no verification code; check these on the same page with the reference number and the name printed on the document, or by uploading the PDF. If one isn't found there, contact us to confirm it.

Crix Technology may revoke an offer letter, certificate or Letter of Recommendation it has issued — for example if it was issued with a mistake (in which case a corrected one is issued with a new reference number), if the program was not completed, or for the reasons above. A revoked document is shown as "Revoked — no longer valid" on the Verify page and must not be relied on. Altering, forging, or copying a Crix Technology offer letter, certificate or Letter of Recommendation, or presenting someone else's as your own, is prohibited: it may lead to revocation of your documents and termination of your enrollment without refund, and we may report it to the institution or employer concerned and to the authorities.`,
      },
      {
        title: "12. Code of Conduct",
        content: `Students are expected to maintain discipline, punctuality, and respectful behaviour towards trainers, staff, and fellow students at all times, whether in-person or online. Crix Technology maintains a zero-tolerance policy towards harassment, discrimination, cheating, plagiarism, or disruptive behaviour. Violations may result in warnings, suspension, or termination of enrollment without refund. Students must not record, reproduce, distribute, or resell training materials or live sessions without prior written permission.`,
      },
      {
        title: "13. Placement Assistance Disclaimer",
        content: `Where Crix Technology offers placement assistance, interview preparation, or job-referral support as part of a training program, this is provided on a best-effort basis only. Crix Technology does not guarantee job placement, interviews, or employment outcomes for any student, as these depend on factors including market conditions, employer requirements, and individual performance.`,
      },
      {
        title: "14. Student Work",
        content: `Any code, projects, or assignments created solely by a student as part of coursework ("Student Work") remain the intellectual property of that student. By submitting Student Work for evaluation, or agreeing to feature it as a showcase/portfolio project, the student grants Crix Technology a non-exclusive, royalty-free, worldwide licence to use, reproduce, and display such Student Work for promotional, marketing, and educational purposes, unless the student opts out in writing.`,
      },
      {
        title: "15. Data Privacy",
        content: `Personal data collected through your account and during enrollment is processed in accordance with the Digital Personal Data Protection Act, 2023 ("DPDP Act") and used solely for administration of your account and training, communication, certification, payment processing, and (where applicable) placement assistance. Students may, by written request, access, correct, or request erasure of their personal data, or withdraw consent, subject to Crix Technology's legal and administrative record-keeping requirements. Crix Technology will not sell student personal data to third parties without consent. See our Privacy Policy for full details, including our designated Grievance Officer's contact information.`,
      },
      {
        title: "16. Limitation of Liability",
        content: `Crix Technology provides its services "as is" without warranties of any kind. We are not liable for:
• Any indirect, incidental, or consequential damages arising from use of our services
• Loss of data, income, or missed employment opportunities resulting from technical issues
• Actions taken by third-party platforms we integrate with (e.g., email, authentication, or payment providers)

Our total liability in any matter shall not exceed the amount you paid for our services.`,
      },
      {
        title: "17. Force Majeure",
        content: `Crix Technology shall not be liable for any delay, cancellation, or change in training delivery caused by circumstances beyond its reasonable control, including natural disasters, government restrictions, internet outages, or public health emergencies. In such cases, Crix Technology will make reasonable efforts to reschedule or provide alternate arrangements.`,
      },
      {
        title: "18. Termination",
        content: `We reserve the right to terminate or suspend access to our services, including your account, at our discretion for conduct that we believe violates these Terms or is harmful to other users, us, or third parties. Upon termination, your right to use our services immediately ceases.`,
      },
      {
        title: "19. Changes to Terms",
        content: `We may revise these Terms of Service at any time. Changes will be posted on this page with an updated effective date. Continued use of our services after changes constitutes acceptance of the revised terms.`,
      },
      {
        title: "20. Governing Law & Dispute Resolution",
        content: `These Terms shall be governed by and construed in accordance with the laws of India. The parties shall first attempt to resolve any dispute amicably through good-faith discussion. If unresolved, the dispute shall be referred to arbitration under the Arbitration and Conciliation Act, 1996 (as amended), before a sole arbitrator, with the seat and venue of arbitration at Ahmedabad, Gujarat, India, and proceedings conducted in English. Subject to this clause, the courts at Ahmedabad, Gujarat, India shall have exclusive jurisdiction.`,
      },
      {
        title: "21. Third-Party Services",
        content: `Our website integrates third-party services, including Razorpay for payment processing, Google for sign-in and (where enabled) Google Analytics, Cloudflare for delivering recorded lectures, cloud storage for aptitude-test webcam photos, uploaded CVs and recorded lectures, an email provider for account and transaction emails, and courier partners for delivering kits, and links to WhatsApp for inquiries and support. Your use of these services is also subject to their own terms and privacy policies, over which Crix Technology has no control. Crix Technology is not responsible for the availability, content, security, or practices of these third-party services.`,
      },
      {
        title: "22. General Provisions",
        content: `If any provision of these Terms is found invalid or unenforceable by a court or arbitrator of competent jurisdiction, that provision shall be limited or eliminated to the minimum extent necessary, and the remaining provisions shall continue in full force and effect. No failure or delay by Crix Technology in exercising any right under these Terms shall operate as a waiver of that right. You may not assign or transfer your rights or obligations under these Terms without our prior written consent; Crix Technology may assign these Terms in connection with a merger, acquisition, or sale of assets. These Terms, together with any policies referenced herein, constitute the entire agreement between you and Crix Technology regarding your use of our services.`,
      },
      {
        title: "23. Contact Us",
        content: `For any questions regarding these Terms of Service, please contact us:

Email: crixtechnology@gmail.com
IT Services: +91 97232 23588
Training + Internship: +91 97123 65388
Location: Ahmedabad, Gujarat, India`,
      },
    ],
  },
  clientTerms: {
    intro:
      "These Terms and Conditions govern the provision of software development, web/app development, IT consulting, and related digital services (the \"Services\") by Crix Technology to the client named in the applicable proposal, quotation, or Statement of Work. By engaging Crix Technology for any Services, signing a proposal, making a payment, or instructing us to commence work, the client agrees to be bound by these Terms.",
    sections: [
      {
        title: "1. Scope of Services",
        content: `The specific scope, deliverables, timelines, and fees for each engagement are set out in a separate proposal, quotation, or Statement of Work ("SOW"), which forms part of this Agreement. In the event of any conflict between these Terms and a SOW, the SOW prevails for that engagement only. Any work requested outside the agreed scope is treated as a change request and may be subject to additional fees and revised timelines, agreed in writing before commencement. Crix Technology will use reasonable skill, care, and industry-standard practices in performing the Services.`,
      },
      {
        title: "2. Client Responsibilities",
        content: `The client shall provide timely access to information, content, credentials, approvals, and feedback reasonably required for Crix Technology to perform the Services. Delays caused by the client's failure to provide necessary inputs may result in corresponding delays to project timelines. The client warrants that any content, data, or materials supplied do not infringe the rights of any third party, and that all consents necessary to lawfully process any personal data supplied have been obtained.`,
      },
      {
        title: "3. Fees & Taxes",
        content: `Fees for the Services are as set out in the applicable proposal/SOW and are exclusive of any taxes that may apply, unless stated otherwise. Advance payment and milestone/payment schedules are specified in the SOW. All fees paid to Crix Technology are final and non-refundable, including in the event of project cancellation, delay, or a change in the client's requirements, except where required by applicable law.`,
      },
      {
        title: "4. Project Timelines & Delivery",
        content: `Estimated timelines communicated in the SOW are indicative, not guaranteed, and may be affected by scope changes, client delays, or factors beyond Crix Technology's reasonable control. Deliverables are shared with the client for review; absence of a written response within the review period specified in the SOW is deemed acceptance of the deliverable.`,
      },
      {
        title: "5. Intellectual Property Rights",
        content: `Upon full and final payment of all fees due, ownership of the final deliverables specifically created for the client under the applicable SOW transfers to the client, except for any pre-existing tools, frameworks, libraries, templates, or proprietary components owned by Crix Technology or third parties ("Background IP"), which remain the property of their respective owners and are licensed to the client on a perpetual, non-exclusive, worldwide basis for use solely in connection with the deliverables. Until full and final payment is received, all rights in the deliverables remain vested in Crix Technology. Crix Technology may showcase completed work (excluding confidential material) in its portfolio unless the client requests otherwise in writing.`,
      },
      {
        title: "6. Confidentiality & Data Protection",
        content: `Each party agrees to keep confidential any non-public information disclosed by the other party and to use it solely for the purposes of the engagement. Where Crix Technology processes personal data on the client's behalf, it does so in accordance with the Digital Personal Data Protection Act, 2023 ("DPDP Act") — processing personal data only for the purposes specified by the client, implementing reasonable technical and organizational safeguards, and notifying the client without undue delay of any personal data breach affecting data processed under this Agreement. Our designated Grievance Officer's contact details for privacy and data-related queries are published in our Privacy Policy.`,
      },
      {
        title: "7. Warranties & Disclaimers",
        content: `Crix Technology warrants that the Services will be performed in a professional and workmanlike manner consistent with generally accepted industry standards. Except as expressly stated, all Services and deliverables are provided "as is" without warranties of any kind, whether express or implied, to the extent permitted by applicable law. Crix Technology does not guarantee uninterrupted or error-free operation of any software, third-party platform, or hosting service.`,
      },
      {
        title: "8. Limitation of Liability",
        content: `To the maximum extent permitted by law, Crix Technology's total aggregate liability arising out of or in connection with the Agreement shall not exceed the total fees paid by the client for the Services giving rise to the claim in the months preceding the claim, as specified in the SOW. In no event shall Crix Technology be liable for any indirect, incidental, special, consequential, or punitive damages, including loss of profits, revenue, data, or business opportunity. Nothing limits either party's liability for fraud, wilful misconduct, or any liability that cannot be limited under applicable law.`,
      },
      {
        title: "9. Indemnification",
        content: `The client agrees to indemnify and hold harmless Crix Technology, its employees, and representatives from any claims, damages, or liabilities arising from the client's breach of these Terms, misuse of deliverables, or infringement of third-party rights through content or data supplied by the client.`,
      },
      {
        title: "10. Non-Solicitation",
        content: `During the engagement and for a defined period thereafter (as stated in the SOW), the client shall not, without Crix Technology's prior written consent, directly or indirectly solicit, hire, or engage any personnel of Crix Technology who were involved in delivering the Services, other than through a general public job advertisement not specifically targeted at such personnel.`,
      },
      {
        title: "11. Term & Termination",
        content: `The Agreement commences on the date the client accepts the applicable SOW/proposal and continues until the Services are completed, unless terminated earlier. Either party may terminate for convenience on written notice as specified in the SOW; the client shall pay for all Services rendered and expenses incurred up to the effective date of termination. Either party may terminate immediately upon an uncured material breach by the other party.`,
      },
      {
        title: "12. Force Majeure",
        content: `Neither party shall be liable for any failure or delay in performance due to causes beyond its reasonable control, including natural disasters, government action, internet or network outages, or other events of force majeure.`,
      },
      {
        title: "13. Governing Law & Dispute Resolution",
        content: `Unless otherwise specified in the applicable SOW, this Agreement is governed by and construed in accordance with the laws of India. The parties shall first attempt to resolve any dispute amicably through good-faith negotiation. If unresolved, the dispute shall be referred to and finally resolved by arbitration under the Arbitration and Conciliation Act, 1996 (as amended), before a sole arbitrator appointed by mutual agreement. The seat and venue of arbitration is Ahmedabad, Gujarat, India, and the language is English. Subject to this clause, the courts at Ahmedabad, Gujarat, India have exclusive jurisdiction. For clients located outside India, a different governing law, seat, or jurisdiction may be agreed in writing in the applicable SOW.`,
      },
      {
        title: "14. Amendments & Entire Agreement",
        content: `Crix Technology may update these Terms from time to time; material changes will be communicated to active clients, and continued use of Services after such changes constitutes acceptance. These Terms, together with the applicable SOW or proposal, constitute the entire agreement between the parties and supersede all prior discussions relating to the subject matter.`,
      },
      {
        title: "15. General Provisions",
        content: `Crix Technology may engage subcontractors or its own personnel to perform the Services at its discretion, provided overall responsibility for delivery remains with Crix Technology. The client may not assign or transfer this Agreement without Crix Technology's prior written consent. If any provision of these Terms is found invalid or unenforceable, that provision shall be limited or eliminated to the minimum extent necessary, and the remaining provisions shall continue in full force and effect. No failure or delay by either party in exercising any right under this Agreement shall operate as a waiver of that right.`,
      },
      {
        title: "16. Contact",
        content: `All notices, questions, or communications under this Agreement should be directed to:

Crix Technology Private Limited
Registered address: G-403, Jalaram Vatika, Nr. Sadguru Bunglows, New Maninagar, Ramol, Daskroi, Ahmedabad – 382449, Gujarat
Email: crixtechnology@gmail.com
IT Services: +91 97232 23588
Training + Internship: +91 97123 65388
CIN: U63122GJ2026PTC179737`,
      },
    ],
  },
};

// The static internships above are only what shows before (or without)
// the backend. They get the same URL slug the backend would give each title
// (routes/courses.js slugify), so their "See more" opens the same
// /programs/:slug page a database-backed card does — the page falls back to
// this list (CourseDetail) when the API has no row for that slug, instead of
// these cards being the one place "See more" opens a popup.
const slugify = (title) => String(title).toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
for (const entry of internships) if (!entry.slug) entry.slug = slugify(entry.title);
export const fallbackPrograms = internships.map((e) => ({ ...e, type: "internship", skills: e.skills || e.points || [] }));
