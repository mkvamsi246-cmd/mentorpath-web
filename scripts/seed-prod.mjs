/**
 * Production seed for live Firebase (mentorpath-app).
 * Reads NEXT_PUBLIC_FIREBASE_API_KEY and NEXT_PUBLIC_FIREBASE_PROJECT_ID from .env.production.
 * Respects firestore.rules strictly:
 *   - Requires admin@mentorpath.com to exist in Firestore users/{uid} with role="admin"
 *   - Uses admin ID token for admin-owned collections
 *   - Uses Sarah Chen mentor ID token for interviews & notifications
 *
 * Usage: node scripts/seed-prod.mjs
 */

import fs from "node:fs";
import path from "node:path";

function loadEnvProd() {
  const envPath = path.resolve(process.cwd(), ".env.production");
  if (!fs.existsSync(envPath)) {
    throw new Error(".env.production not found.");
  }
  const vars = {};
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    vars[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return vars;
}

const envVars = loadEnvProd();
const API_KEY = envVars.NEXT_PUBLIC_FIREBASE_API_KEY;
const PROJECT_ID = envVars.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
if (!API_KEY || !PROJECT_ID || API_KEY.startsWith("PASTE_") || PROJECT_ID.startsWith("PASTE_")) {
  throw new Error("Please configure real values in .env.production first.");
}

const AUTH_API = "https://identitytoolkit.googleapis.com/v1";
const FS_BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

function str(v) { return { stringValue: v }; }
function int(v) { return { integerValue: String(v) }; }
function bool(v) { return { booleanValue: v }; }
function ts(date) { return { timestampValue: date.toISOString() }; }
function arr(items) { return { arrayValue: { values: items } }; }
function strArr(list) { return arr(list.map(s => str(s))); }
function mapVal(fields) { return { mapValue: { fields } }; }

async function patchDoc(docPath, fields, idToken) {
  const res = await fetch(`${FS_BASE}/${docPath}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) {
    const errText = await res.text();
    const err = new Error(`PATCH ${docPath} (${res.status}): ${errText}`);
    err.status = res.status;
    throw err;
  }
}

async function signUpOrIn(email, password) {
  const signUpRes = await fetch(`${AUTH_API}/accounts:signUp?key=${API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const up = await signUpRes.json();
  if (!up.error) {
    return { uid: up.localId, idToken: up.idToken };
  }

  const signInRes = await fetch(`${AUTH_API}/accounts:signInWithPassword?key=${API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const inn = await signInRes.json();
  if (inn.error) {
    throw new Error(`${email}: ${inn.error.message}`);
  }
  return { uid: inn.localId, idToken: inn.idToken };
}

function log(msg) { process.stdout.write(`  ${msg}... `); }
function ok(extra = "") { console.log(`✓ ${extra}`); }

const AUTH_USERS = [
  { email: "admin@mentorpath.com",   password: process.env.ADMIN_PASSWORD || "Admin@123", displayName: "Alex Admin", role: "admin" },
  { email: "schen@mentorpath.com",   password: "Mentor@123",  displayName: "Sarah Chen",    role: "mentor"  },
  { email: "rpatel@mentorpath.com",  password: "Mentor@123",  displayName: "Raj Patel",     role: "mentor"  },
  { email: "mlopez@mentorpath.com",  password: "Mentor@123",  displayName: "Maria Lopez",   role: "mentor"  },
  { email: "jwilson@mentorpath.com", password: "Mentor@123",  displayName: "James Wilson",  role: "mentor"  },
  { email: "akumar@mentorpath.com",  password: "Learner@123", displayName: "Aditya Kumar",  role: "learner" },
  { email: "psharma@mentorpath.com", password: "Learner@123", displayName: "Priya Sharma",  role: "learner" },
  { email: "tbrown@mentorpath.com",  password: "Learner@123", displayName: "Tom Brown",     role: "learner" },
  { email: "asingh@mentorpath.com",  password: "Learner@123", displayName: "Ananya Singh",  role: "learner" },
  { email: "cmendez@mentorpath.com", password: "Learner@123", displayName: "Carlos Mendez", role: "learner" },
];

const MENTOR_DATA = [
  { username: "schen",   firstName: "Sarah", lastName: "Chen",   email: "schen@mentorpath.com",   expertise: "Product Management", bio: "Senior PM at a Series-B startup. 8 years helping teams ship great products.", learnerCount: 3, status: "active"   },
  { username: "rpatel",  firstName: "Raj",   lastName: "Patel",  email: "rpatel@mentorpath.com",  expertise: "Data Science",       bio: "Data Science lead. Passionate about making data accessible to everyone.",     learnerCount: 2, status: "active"   },
  { username: "mlopez",  firstName: "Maria", lastName: "Lopez",  email: "mlopez@mentorpath.com",  expertise: "UX Design",          bio: "UX Designer with a background in cognitive psychology and user research.",    learnerCount: 1, status: "active"   },
  { username: "jwilson", firstName: "James", lastName: "Wilson", email: "jwilson@mentorpath.com", expertise: "Business Analysis",  bio: "Business Analyst with 12 years in financial services and consultancy.",      learnerCount: 0, status: "inactive" },
];

const LEARNER_DATA = [
  {
    username: "akumar", firstName: "Aditya", lastName: "Kumar", email: "akumar@mentorpath.com",
    goal: "Become a Product Manager", interest: "product-management", courseTitle: "Product Management",
    mentorUsername: "schen", skills: ["Business Analysis","Agile","Java","SQL","Stakeholder Mgmt"],
    status: "roadmap", progress: 50, onboardingComplete: true, assessmentSubmitted: true,
    mentorExpertise: "Product Management", mentorFeedback: "Aditya has a strong technical foundation. Key focus areas: stakeholder communication and product strategy. Written responses show great self-awareness — ready to dive in.",
    assessmentAnswers: [
      { questionId: "pm_q1", type: "mcq", interest: "product-management", question: "Which framework prioritizes features using Reach, Impact, Confidence, and Effort?", answer: 1 },
      { questionId: "pm_q2", type: "mcq", interest: "product-management", question: "What is the primary purpose of a North Star metric?", answer: 2 },
      { questionId: "pm_q3", type: "written", interest: "product-management", question: "You noticed checkout drop-off jumped 15% this week. How would you investigate and prioritize a fix?", answer: "Segment the funnel by device/payment method, review session recordings and error logs, interview affected users, and prioritize the highest-impact fix with engineering." },
      { questionId: "q1", type: "mcq", interest: "general", question: "How many years of work experience do you have?", answer: 1 },
      { questionId: "q2", type: "written", interest: "general", question: "Describe your biggest professional challenge and how you overcame it.", answer: "Coordinating a cross-team API migration under a tight deadline by aligning stakeholders on shared milestones." },
      { questionId: "q3", type: "mcq", interest: "general", question: "What is your preferred learning style?", answer: 2 },
    ],
  },
  {
    username: "psharma", firstName: "Priya", lastName: "Sharma", email: "psharma@mentorpath.com",
    goal: "Become a Data Analyst", interest: "data-science", courseTitle: "Data Science & Analytics",
    mentorUsername: "rpatel", skills: ["Python","Excel","SQL","Statistics"],
    status: "roadmap", progress: 40, onboardingComplete: true, assessmentSubmitted: true,
    mentorExpertise: "Data Science", mentorFeedback: "Strong analytical mindset. Needs to focus on visualization and communication of insights.",
    assessmentAnswers: [
      { questionId: "ds_q1", type: "mcq", interest: "data-science", question: "Which SQL clause filters rows AFTER aggregation (GROUP BY)?", answer: 2 },
      { questionId: "ds_q2", type: "mcq", interest: "data-science", question: "How do you validate whether an A/B test change is statistically reliable?", answer: 1 },
      { questionId: "ds_q3", type: "written", interest: "data-science", question: "Explain how you would clean a messy dataset and present insights to a non-technical executive.", answer: "Check missing/duplicate values and outliers, document assumptions, then summarize 3 actionable KPI takeaways using simple charts." },
      { questionId: "q1", type: "mcq", interest: "general", question: "How many years of work experience do you have?", answer: 1 },
      { questionId: "q2", type: "written", interest: "general", question: "Describe your biggest professional challenge and how you overcame it.", answer: "Automated manual weekly Excel reporting using SQL and Python scripts, saving 6 hours per week." },
      { questionId: "q3", type: "mcq", interest: "general", question: "What is your preferred learning style?", answer: 2 },
    ],
  },
  {
    username: "tbrown", firstName: "Tom", lastName: "Brown", email: "tbrown@mentorpath.com",
    goal: "Become a UX Designer", interest: "ux-design", courseTitle: "UX & Product Design",
    mentorUsername: null, skills: ["Figma","HTML","CSS"],
    status: "awaiting-mentor", progress: 0, onboardingComplete: true, assessmentSubmitted: true,
    mentorExpertise: null, mentorFeedback: null,
    assessmentAnswers: [
      { questionId: "ux_q1", type: "mcq", interest: "ux-design", question: "When is the best time to run guerrilla usability testing on a new flow?", answer: 0 },
      { questionId: "ux_q2", type: "mcq", interest: "ux-design", question: "Why is WCAG contrast ratio important in UI components?", answer: 1 },
      { questionId: "ux_q3", type: "written", interest: "ux-design", question: "Describe how you would redesign an onboarding screen that confuses first-time mobile users.", answer: "Audit user drop-off points, run 5 quick usability tests with clickable Figma prototypes, and simplify the primary CTA hierarchy." },
      { questionId: "q1", type: "mcq", interest: "general", question: "How many years of work experience do you have?", answer: 0 },
      { questionId: "q2", type: "written", interest: "general", question: "Describe your biggest professional challenge and how you overcame it.", answer: "Balanced tight sprint timelines with user accessibility fixes by building reusable Figma component tokens." },
      { questionId: "q3", type: "mcq", interest: "general", question: "What is your preferred learning style?", answer: 2 },
    ],
  },
  {
    username: "asingh", firstName: "Ananya", lastName: "Singh", email: "asingh@mentorpath.com",
    goal: "Transition to Business Analysis", interest: "business-analysis", courseTitle: "Business Analysis",
    mentorUsername: "schen", skills: ["Excel","SQL","JIRA","Tableau","Stakeholder Mgmt"],
    status: "completed", progress: 100, onboardingComplete: true, assessmentSubmitted: true,
    mentorExpertise: "Product Management", mentorFeedback: "Exceptional performance. Ready for the next step.",
    assessmentAnswers: [
      { questionId: "ba_q1", type: "mcq", interest: "business-analysis", question: "What does an As-Is vs To-Be process map clarify?", answer: 1 },
      { questionId: "ba_q2", type: "mcq", interest: "business-analysis", question: "Which format best expresses unambiguous behavioral acceptance criteria?", answer: 2 },
      { questionId: "ba_q3", type: "written", interest: "business-analysis", question: "Two department leads disagree on a new workflow requirement. How do you align them?", answer: "Facilitate a joint workshop mapping measurable business outcomes, surface constraints explicitly, and document agreed priority trade-offs." },
      { questionId: "q1", type: "mcq", interest: "general", question: "How many years of work experience do you have?", answer: 2 },
      { questionId: "q2", type: "written", interest: "general", question: "Describe your biggest professional challenge and how you overcame it.", answer: "Resolved conflicting stakeholder requirements across finance and ops through shared KPI definitions." },
      { questionId: "q3", type: "mcq", interest: "general", question: "What is your preferred learning style?", answer: 3 },
    ],
  },
  {
    username: "cmendez", firstName: "Carlos", lastName: "Mendez", email: "cmendez@mentorpath.com",
    goal: "", interest: "general", courseTitle: "",
    mentorUsername: null, skills: [],
    status: "awaiting-mentor", progress: 0, onboardingComplete: false, assessmentSubmitted: false,
    mentorExpertise: null, mentorFeedback: null,
  },
];

const QUESTIONS = [
  { id: "q1", interest: "general", type: "mcq", question: "How many years of work experience do you have?", choices: ["Less than 1 year","1–3 years","3–6 years","6+ years"], correctIndex: 1, order: 1 },
  { id: "q2", interest: "general", type: "written", question: "Describe your biggest professional challenge and how you overcame it.", order: 2 },
  { id: "q3", interest: "general", type: "mcq", question: "What is your preferred learning style?", choices: ["Video courses","Reading articles","Hands-on projects","Live mentoring"], correctIndex: 2, order: 3 },

  { id: "pm_q1", interest: "product-management", type: "mcq", question: "Which framework prioritizes features using Reach, Impact, Confidence, and Effort?", choices: ["SWOT","RICE","MoSCoW","Kanban"], correctIndex: 1, order: 10 },
  { id: "pm_q2", interest: "product-management", type: "mcq", question: "What is the primary purpose of a North Star metric?", choices: ["Track server uptime","Count total lines of code","Align the team around core customer value delivered","Replace all engineering KPIs"], correctIndex: 2, order: 11 },
  { id: "pm_q3", interest: "product-management", type: "written", question: "You noticed checkout drop-off jumped 15% this week. How would you investigate and prioritize a fix?", order: 12 },

  { id: "ds_q1", interest: "data-science", type: "mcq", question: "Which SQL clause filters groups AFTER aggregation (GROUP BY)?", choices: ["WHERE","ORDER BY","HAVING","DISTINCT"], correctIndex: 2, order: 20 },
  { id: "ds_q2", interest: "data-science", type: "mcq", question: "How do you validate whether an A/B test change is statistically reliable?", choices: ["Stop early when green","Check sample size, p-value/confidence interval, and guardrail metrics","Test only on weekends","Pick the largest single user segment"], correctIndex: 1, order: 21 },
  { id: "ds_q3", interest: "data-science", type: "written", question: "Explain how you would clean a messy dataset and present insights to a non-technical executive.", order: 22 },

  { id: "ux_q1", interest: "ux-design", type: "mcq", question: "When is the best time to run lightweight usability testing on a new flow?", choices: ["Early on low-fidelity wireframes/prototypes before engineering build","Only after public launch","Never if designers agree","Once per year"], correctIndex: 0, order: 30 },
  { id: "ux_q2", interest: "ux-design", type: "mcq", question: "Why is WCAG contrast ratio important in UI components?", choices: ["Makes animations faster","Ensures readability for users with low vision or color blindness","Reduces bundle size","Replaces keyboard navigation"], correctIndex: 1, order: 31 },
  { id: "ux_q3", interest: "ux-design", type: "written", question: "Describe how you would redesign an onboarding screen that confuses first-time mobile users.", order: 32 },

  { id: "ba_q1", interest: "business-analysis", type: "mcq", question: "What does an As-Is vs To-Be process map clarify?", choices: ["Server rack wiring","Current bottlenecks compared to the target improved workflow","Frontend CSS styling","Hiring budgets"], correctIndex: 1, order: 40 },
  { id: "ba_q2", interest: "business-analysis", type: "mcq", question: "Which format best expresses unambiguous behavioral acceptance criteria?", choices: ["Random bullet notes","Verbal Slack messages","Given / When / Then scenarios","Database schema dumps"], correctIndex: 2, order: 41 },
  { id: "ba_q3", interest: "business-analysis", type: "written", question: "Two department leads disagree on a new workflow requirement. How do you align them?", order: 42 },

  { id: "se_q1", interest: "software-engineering", type: "mcq", question: "Which HTTP method is designed to be idempotent when updating an existing resource?", choices: ["POST","PUT","CONNECT","TRACE"], correctIndex: 1, order: 50 },
  { id: "se_q2", interest: "software-engineering", type: "mcq", question: "What is the primary benefit of writing unit and integration tests before refactoring?", choices: ["Removes the need for version control","Prevents regressions and verifies existing behavior safely","Doubles CPU speed","Automatically deploys code"], correctIndex: 1, order: 51 },
  { id: "se_q3", interest: "software-engineering", type: "written", question: "A critical API endpoint slows down 10x during peak traffic. Walk through how you would diagnose and fix it.", order: 52 },

  { id: "mk_q1", interest: "marketing", type: "mcq", question: "For sustainable SaaS growth, how should Customer Lifetime Value (LTV) relate to CAC?", choices: ["LTV should be significantly higher than CAC (e.g. 3:1+)","CAC must exceed LTV","Ignore CAC completely","Only count social followers"], correctIndex: 0, order: 60 },
  { id: "mk_q2", interest: "marketing", type: "mcq", question: "What makes a landing page A/B test trustworthy?", choices: ["Changing 6 elements at once","Testing one clear hypothesis with sufficient traffic split evenly","Stopping after 10 clicks","Asking friends on Slack"], correctIndex: 1, order: 61 },
  { id: "mk_q3", interest: "marketing", type: "written", question: "Click-through rate is high on an ad campaign, but sign-ups are low. What would you check and change?", order: 62 },
];

const VAULT_ITEMS = [
  { id: "v1", type: "video",   title: "Intro to Product Management",       meta: "45 min",     url: "https://youtube.com",            active: true,  order: 1 },
  { id: "v2", type: "video",   title: "Agile & Scrum Fundamentals",        meta: "1h 20min",   url: "https://youtube.com",            active: true,  order: 2 },
  { id: "v3", type: "video",   title: "Data Science for Beginners",        meta: "55 min",     url: "https://youtube.com",            active: true,  order: 3 },
  { id: "l1", type: "link",    title: "PM Fundamentals — Medium",          meta: "Medium",     url: "https://medium.com",             active: true,  order: 4 },
  { id: "l2", type: "link",    title: "Data Science Roadmap 2026",         meta: "Towards DS", url: "https://towardsdatascience.com", active: true,  order: 5 },
  { id: "l3", type: "link",    title: "UX Design Principles",              meta: "NN/g",       url: "https://nngroup.com",            active: true,  order: 6 },
  { id: "p1", type: "pdf",     title: "Career Transition Guide",           meta: "2.4 MB",     url: "",                               active: true,  order: 7 },
  { id: "p2", type: "pdf",     title: "Interview Preparation Handbook",    meta: "1.8 MB",     url: "",                               active: true,  order: 8 },
  { id: "a1", type: "article", title: "From Engineer to PM: A Real Story", meta: "Mar 2026",   url: "", fileName: "engineer-to-pm-story.txt", articleContent: "From Engineer to Product Manager: Key Lessons\n\n1. Shift from 'How do we build this?' to 'What problem matters most to users and why now?'\n2. Pair quantitative funnel metrics with 5-10 customer interviews every sprint.\n3. Write clear, one-page PRDs focusing on problem statement, success metrics, non-goals, and risks.\n4. Build trust with engineering and design through shared context rather than top-down directives.", active: true,  order: 9 },
  { id: "a2", type: "article", title: "How to Ace the BA Interview",       meta: "Apr 2026",   url: "", fileName: "ba-interview-guide.txt", articleContent: "Business Analysis Interview Checklist\n\n- Clarify ambiguous stakeholder goals before proposing solutions.\n- Structure process flows step-by-step (As-Is vs To-Be).\n- Quantify impact with baseline and target KPIs.\n- Practice SQL joins, grouping, and acceptance criteria in Given/When/Then format.", active: false, order: 10 },
];

const PAIRS = [
  { id: "pair_1", learnerName: "Aditya Kumar", initials: "AK", avatarColor: "#1E3A5F", goal: "Product Manager",  mentorName: "Sarah Chen", progress: 65,  status: "Active",  order: 1 },
  { id: "pair_2", learnerName: "Priya Sharma", initials: "PS", avatarColor: "#1B6B5E", goal: "Data Analyst",     mentorName: "Raj Patel",  progress: 40,  status: "Active",  order: 2 },
  { id: "pair_3", learnerName: "Ananya Singh", initials: "AS", avatarColor: "#6B3FA0", goal: "Business Analyst", mentorName: "Sarah Chen", progress: 100, status: "Active",  order: 3 },
  { id: "pair_4", learnerName: "Tom Brown",    initials: "TB", avatarColor: "#2E3E5C", goal: "UX Designer",      mentorName: "Unassigned", progress: 0,   status: "Pending", order: 4 },
];

const ACTIVITY = [
  { id: "act_1", text: "Ananya Singh completed all roadmap items", timeAgo: "2 hours ago", dotColor: "#22C55E", order: 1 },
  { id: "act_2", text: "Tom Brown submitted assessment",           timeAgo: "5 hours ago", dotColor: "#F4B942", order: 2 },
  { id: "act_3", text: "Sarah Chen connected with Aditya Kumar",   timeAgo: "Yesterday",   dotColor: "#3B82F6", order: 3 },
  { id: "act_4", text: "James Wilson deactivated",                 timeAgo: "3 days ago",  dotColor: "#9CA3AF", order: 4 },
  { id: "act_5", text: "2 vault articles published",               timeAgo: "4 days ago",  dotColor: "#22C55E", order: 5 },
];

async function seed() {
  console.log(`Seeding live Firebase project: ${PROJECT_ID}\n`);

  const adminInfo = await signUpOrIn(AUTH_USERS[0].email, AUTH_USERS[0].password);
  const adminToken = adminInfo.idToken;
  const adminUid = adminInfo.uid;
  console.log(`Admin Auth UID: ${adminUid}`);

  // Verify admin role document permission first
  try {
    await patchDoc(`users/${adminUid}`, {
      email: str(AUTH_USERS[0].email),
      displayName: str(AUTH_USERS[0].displayName),
      role: str("admin"),
    }, adminToken);
  } catch (e) {
    if (e.status === 403 || e.status === 404) {
      console.error("\nCannot write users/" + adminUid + " because Firestore rules require an existing admin doc first (or Firestore is not created yet).");
      console.error("In Firebase Console -> Firestore Database -> Data:");
      console.error(`  Create collection "users", Document ID "${adminUid}" with:`);
      console.error(`    role: "admin", email: "${AUTH_USERS[0].email}", displayName: "${AUTH_USERS[0].displayName}"`);
      console.error("Then re-run: node scripts/seed-prod.mjs");
      process.exit(2);
    }
    throw e;
  }

  console.log("── Auth + users collection ──────────────");
  const uidMap = { [AUTH_USERS[0].email]: adminUid };
  const tokenMap = { [AUTH_USERS[0].email]: adminToken };
  console.log(`  ${AUTH_USERS[0].email} (admin)... ✓ uid=${adminUid}`);

  for (const u of AUTH_USERS.slice(1)) {
    log(`${u.email} (${u.role})`);
    const { uid, idToken } = await signUpOrIn(u.email, u.password);
    uidMap[u.email] = uid;
    tokenMap[u.email] = idToken;
    await patchDoc(`users/${uid}`, {
      email: str(u.email), displayName: str(u.displayName), role: str(u.role),
    }, adminToken);
    ok(`uid=${uid}`);
  }

  const mentorUidMap = {};
  for (const m of MENTOR_DATA) mentorUidMap[m.username] = uidMap[m.email];
  const learnerUidMap = {};
  for (const l of LEARNER_DATA) learnerUidMap[l.username] = uidMap[l.email];

  console.log("\n── mentors collection ───────────────────");
  for (const m of MENTOR_DATA) {
    const uid = mentorUidMap[m.username];
    log(`mentors/${uid} (${m.username})`);
    await patchDoc(`mentors/${uid}`, {
      firstName: str(m.firstName), lastName: str(m.lastName),
      username: str(m.username), email: str(m.email),
      expertise: str(m.expertise), bio: str(m.bio),
      learnerCount: int(m.learnerCount), status: str(m.status),
    }, adminToken);
    ok();
  }

  console.log("\n── learners collection ──────────────────");
  for (const l of LEARNER_DATA) {
    const uid = learnerUidMap[l.username];
    log(`learners/${uid} (${l.username})`);
    const mentorUid = l.mentorUsername ? mentorUidMap[l.mentorUsername] : null;
    const mentorItem = l.mentorUsername ? MENTOR_DATA.find(m => m.username === l.mentorUsername) : null;
    const fields = {
      firstName: str(l.firstName), lastName: str(l.lastName),
      username: str(l.username), email: str(l.email),
      goal: str(l.goal || ""),
      interest: str(l.interest || "general"),
      courseTitle: str(l.courseTitle || ""),
      skills: strArr(l.skills),
      status: str(l.status), progress: int(l.progress),
      onboardingComplete: bool(l.onboardingComplete),
      assessmentSubmitted: bool(l.assessmentSubmitted),
    };
    if (l.assessmentAnswers) {
      fields.assessmentAnswers = arr(l.assessmentAnswers.map((ans) => mapVal({
        questionId: str(ans.questionId),
        type: str(ans.type),
        interest: str(ans.interest || "general"),
        question: str(ans.question),
        answer: typeof ans.answer === "number" ? int(ans.answer) : str(ans.answer),
      })));
    }
    if (mentorUid) fields.mentorId = str(mentorUid);
    if (mentorItem) {
      fields.mentorName = str(`${mentorItem.firstName} ${mentorItem.lastName}`);
      fields.mentorExpertise = str(mentorItem.expertise);
    }
    if (l.mentorFeedback) fields.mentorFeedback = str(l.mentorFeedback);
    if (l.status === "roadmap") fields.currentItem = str("Career Transition Guide");
    await patchDoc(`learners/${uid}`, fields, adminToken);
    ok();
  }

  console.log("\n── questions collection ─────────────────");
  for (const legacyQ of ["q4", "q5", "q6", "q7", "q8"]) {
    await fetch(`${FS_BASE}/questions/${legacyQ}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
  }
  for (const q of QUESTIONS) {
    log(`questions/${q.id}`);
    const fields = { type: str(q.type), question: str(q.question), interest: str(q.interest || "general"), order: int(q.order) };
    if (q.choices) fields.choices = strArr(q.choices);
    if (q.correctIndex !== undefined) fields.correctIndex = int(q.correctIndex);
    await patchDoc(`questions/${q.id}`, fields, adminToken);
    ok();
  }

  console.log("\n── vault collection ─────────────────────");
  for (const v of VAULT_ITEMS) {
    log(`vault/${v.id}`);
    const vFields = {
      type: str(v.type), contentType: str(v.type), title: str(v.title),
      meta: str(v.meta || ""), url: str(v.url || ""),
      active: bool(v.active), status: str(v.active ? "active" : "inactive"),
      order: int(v.order),
    };
    if (v.articleContent) vFields.articleContent = str(v.articleContent);
    if (v.fileName) vFields.fileName = str(v.fileName);
    await patchDoc(`vault/${v.id}`, vFields, adminToken);
    ok();
  }

const DEFAULT_COURSES = [
  { id: "product-management", title: "Product Management", shortLabel: "Product Mgmt", defaultGoal: "Become a Product Manager", icon: "ti-compass", badgeColor: "#1d4ed8", badgeBg: "#eff6ff", level: "Beginner -> Job Ready", duration: "8–12 weeks", description: "Master discovery, PRDs, prioritization frameworks (RICE), metrics, and cross-functional leadership.", topics: ["Product Strategy", "PRDs & Roadmaps", "North Star Metrics", "Agile Execution"], recommendedSkills: ["Agile", "JIRA", "Stakeholder Mgmt", "Business Analysis", "Communication"], keywords: ["product", "pm", "roadmap", "prd"], order: 1 },
  { id: "data-science", title: "Data Science & Analytics", shortLabel: "Data Science", defaultGoal: "Become a Data Analyst", icon: "ti-chart-dots", badgeColor: "#047857", badgeBg: "#ecfdf5", level: "Foundations -> Applied", duration: "10–14 weeks", description: "Build fluency in SQL querying, Python analysis, experimentation, and executive data storytelling.", topics: ["SQL & Data Modeling", "Python & Pandas", "KPI Dashboards", "A/B Testing"], recommendedSkills: ["SQL", "Python", "Excel", "Tableau", "Data Analysis"], keywords: ["data", "analytics", "analyst", "science", "sql", "ml", "ai"], order: 2 },
  { id: "ux-design", title: "UX & Product Design", shortLabel: "UX Design", defaultGoal: "Become a UX Designer", icon: "ti-palette", badgeColor: "#7c3aed", badgeBg: "#f5f3ff", level: "Studio Track", duration: "8–10 weeks", description: "Learn user research, information architecture, Figma prototyping, accessibility, and usability testing.", topics: ["User Research", "Wireframing & Figma", "Design Systems", "Usability Testing"], recommendedSkills: ["Figma", "HTML / CSS", "Communication", "Data Analysis"], keywords: ["ux", "ui", "design", "designer", "figma", "research"], order: 3 },
  { id: "business-analysis", title: "Business Analysis", shortLabel: "Business Analysis", defaultGoal: "Transition to Business Analysis", icon: "ti-briefcase", badgeColor: "#b45309", badgeBg: "#fef3c7", level: "Core Track", duration: "6–10 weeks", description: "Translate business problems into clear workflows, As-Is/To-Be maps, SQL checks, and acceptance criteria.", topics: ["Process Mapping", "Stakeholder Interviews", "User Stories", "Reporting & SQL"], recommendedSkills: ["Business Analysis", "SQL", "Excel", "JIRA", "Stakeholder Mgmt"], keywords: ["business analysis", "ba ", "business analyst", "requirements"], order: 4 },
  { id: "software-engineering", title: "Software Engineering", shortLabel: "Software Eng", defaultGoal: "Become a Software Engineer", icon: "ti-code", badgeColor: "#0f766e", badgeBg: "#f0fdfa", level: "Builder Track", duration: "12–16 weeks", description: "Strengthen full-stack fundamentals, APIs, testing, code reviews, and production debugging skills.", topics: ["Full-Stack Web", "APIs & Databases", "Testing & Git", "System Design Basics"], recommendedSkills: ["React", "Java", "Python", "SQL", "HTML / CSS"], keywords: ["software", "engineer", "developer", "coding", "frontend", "backend", "full-stack", "react", "java"], order: 5 },
  { id: "marketing", title: "Growth & Digital Marketing", shortLabel: "Marketing", defaultGoal: "Move into Marketing", icon: "ti-speakerphone", badgeColor: "#be185d", badgeBg: "#fdf2f8", level: "Practical Track", duration: "6–8 weeks", description: "Design acquisition funnels, lifecycle campaigns, attribution tracking, and conversion experiments.", topics: ["Positioning & Messaging", "Acquisition Funnels", "Lifecycle & CRM", "Campaign Analytics"], recommendedSkills: ["Communication", "Data Analysis", "Excel", "Project Mgmt"], keywords: ["marketing", "growth", "seo", "brand", "campaign"], order: 6 },
];

  console.log("\n── courses collection ───────────────────");
  for (const c of DEFAULT_COURSES) {
    log(`courses/${c.id}`);
    await patchDoc(`courses/${c.id}`, {
      title: str(c.title),
      shortLabel: str(c.shortLabel),
      defaultGoal: str(c.defaultGoal),
      icon: str(c.icon),
      badgeColor: str(c.badgeColor),
      badgeBg: str(c.badgeBg),
      level: str(c.level),
      duration: str(c.duration),
      description: str(c.description),
      topics: strArr(c.topics),
      recommendedSkills: strArr(c.recommendedSkills),
      keywords: strArr(c.keywords),
      active: bool(true),
      order: int(c.order),
    }, adminToken);
    ok();
  }

  console.log("\n── roadmaps ─────────────────────────────");
  const adityaUid = learnerUidMap["akumar"];
  const priyaUid = learnerUidMap["psharma"];
  const ananyaUid = learnerUidMap["asingh"];
  const schenUid = mentorUidMap["schen"];
  const rpatelUid = mentorUidMap["rpatel"];
  const schenToken = tokenMap["schen@mentorpath.com"];
  const seedNow = new Date();
  const localDateOffset = (days) => {
    const d = new Date(seedNow.getTime() + days * 24 * 60 * 60 * 1000);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  if (adityaUid) {
    log(`roadmaps/${adityaUid}`);
    const roadmapItems = [
      { id: "rm1", title: "Intro to Product Management", type: "video", vaultId: "v1", url: "https://youtube.com", targetDate: localDateOffset(7), status: "done" },
      { id: "rm2", title: "PM Fundamentals — Medium", type: "link", vaultId: "l1", url: "https://medium.com", targetDate: localDateOffset(14), status: "done" },
      { id: "rm3", title: "Career Transition Guide", type: "pdf", vaultId: "p1", url: "", targetDate: localDateOffset(21), status: "inprog" },
      { id: "rm4", title: "From Engineer to PM: A Real Story", type: "article", vaultId: "a1", url: "", targetDate: localDateOffset(28), status: "todo" },
    ];
    await patchDoc(`roadmaps/${adityaUid}`, {
      learnerId: str(adityaUid),
      learnerName: str("Aditya Kumar"),
      mentorId: str(schenUid || ""),
      mentorName: str("Sarah Chen"),
      feedback: str("Aditya has a strong technical foundation. Key focus areas: stakeholder communication and product strategy thinking."),
      notes: str("Start with the PM video first — it covers the core concepts. Read the Medium article next to reinforce them. Complete the PDF workbook as a self-assessment. Aim to finish everything within 6 weeks."),
      targetDate: str(localDateOffset(35)),
      status: str("active"),
      items: arr(roadmapItems.map(item => mapVal({
        id: str(item.id), title: str(item.title), type: str(item.type),
        vaultId: str(item.vaultId), url: str(item.url), targetDate: str(item.targetDate), status: str(item.status),
        addedByMentorId: str(schenUid || ""), addedByMentorName: str("Sarah Chen"),
      }))),
    }, adminToken);
    ok();
  }
  if (priyaUid) {
    log(`roadmaps/${priyaUid}`);
    const priyaItems = [
      { id: "prm1", title: "Data Science for Beginners", type: "video", vaultId: "v3", url: "https://youtube.com", targetDate: localDateOffset(7), status: "done" },
      { id: "prm2", title: "Data Science Roadmap 2026", type: "link", vaultId: "l2", url: "https://towardsdatascience.com", targetDate: localDateOffset(14), status: "done" },
      { id: "prm3", title: "Career Transition Guide", type: "pdf", vaultId: "p1", url: "", targetDate: localDateOffset(21), status: "inprog" },
      { id: "prm4", title: "Agile & Scrum Fundamentals", type: "video", vaultId: "v2", url: "https://youtube.com", targetDate: localDateOffset(28), status: "todo" },
      { id: "prm5", title: "From Engineer to PM: A Real Story", type: "article", vaultId: "a1", url: "", targetDate: localDateOffset(35), status: "todo" },
    ];
    await patchDoc(`roadmaps/${priyaUid}`, {
      learnerId: str(priyaUid),
      learnerName: str("Priya Sharma"),
      mentorId: str(rpatelUid || ""),
      mentorName: str("Raj Patel"),
      feedback: str("Strong analytical mindset. Needs to focus on visualization and communication of insights."),
      notes: str("Focus on data storytelling and hands-on analysis exercises."),
      targetDate: str(localDateOffset(42)),
      status: str("active"),
      items: arr(priyaItems.map(item => mapVal({
        id: str(item.id), title: str(item.title), type: str(item.type),
        vaultId: str(item.vaultId), url: str(item.url), targetDate: str(item.targetDate), status: str(item.status),
        addedByMentorId: str(rpatelUid || ""), addedByMentorName: str("Raj Patel"),
      }))),
    }, adminToken);
    ok();
  }
  if (ananyaUid) {
    log(`roadmaps/${ananyaUid}`);
    const ananyaItems = [
      { id: "arm1", title: "Intro to Product Management", type: "video", vaultId: "v1", url: "https://youtube.com", targetDate: localDateOffset(7), status: "done" },
      { id: "arm2", title: "Career Transition Guide", type: "pdf", vaultId: "p1", url: "", targetDate: localDateOffset(14), status: "done" },
      { id: "arm3", title: "From Engineer to PM: A Real Story", type: "article", vaultId: "a1", url: "", targetDate: localDateOffset(21), status: "done" },
    ];
    await patchDoc(`roadmaps/${ananyaUid}`, {
      learnerId: str(ananyaUid),
      learnerName: str("Ananya Singh"),
      mentorId: str(schenUid || ""),
      mentorName: str("Sarah Chen"),
      feedback: str("Exceptional performance. Ready for the next step."),
      notes: str("Great job finishing all roadmap milestones!"),
      targetDate: str(localDateOffset(28)),
      status: str("active"),
      items: arr(ananyaItems.map(item => mapVal({
        id: str(item.id), title: str(item.title), type: str(item.type),
        vaultId: str(item.vaultId), url: str(item.url), targetDate: str(item.targetDate), status: str(item.status),
        addedByMentorId: str(schenUid || ""), addedByMentorName: str("Sarah Chen"),
      }))),
    }, adminToken);
    ok();
  }
  for (const un of ["tbrown", "cmendez"]) {
    const uid = learnerUidMap[un];
    if (uid) {
      await fetch(`${FS_BASE}/roadmaps/${uid}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
    }
  }

  console.log("\n── pairs + activityLog + config ─────────");
  for (const p of PAIRS) {
    log(`pairs/${p.id}`);
    await patchDoc(`pairs/${p.id}`, {
      learnerName: str(p.learnerName), initials: str(p.initials),
      avatarColor: str(p.avatarColor), goal: str(p.goal),
      mentorName: str(p.mentorName), progress: int(p.progress),
      status: str(p.status), order: int(p.order),
    }, adminToken);
    ok();
  }
  for (const a of ACTIVITY) {
    log(`activityLog/${a.id}`);
    await patchDoc(`activityLog/${a.id}`, {
      text: str(a.text), timeAgo: str(a.timeAgo), dotColor: str(a.dotColor), order: int(a.order),
    }, adminToken);
    ok();
  }
  log("config/dashboardStats");
  await patchDoc("config/dashboardStats", {
    totalMentors: int(4), totalLearners: int(5), activePairs: int(3), pendingReview: int(1),
    mentorsDelta: str("+1 this month"), learnersDelta: str("+2 this month"),
    activePairsNote: str("1 awaiting match"), pendingNote: str("Awaiting mentor"),
  }, adminToken);
  ok();

  if (adityaUid && schenUid && schenToken) {
    console.log("\n── interviews + notifications (akumar) ──");
    const now = new Date();
    const twoDaysFromNow = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
    const twoDaysFormatted = new Intl.DateTimeFormat(undefined, {
      weekday: "short", month: "short", day: "numeric", year: "numeric",
      hour: "numeric", minute: "2-digit", timeZoneName: "short",
    }).format(twoDaysFromNow);
    const threeDaysAgo = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);

    log("interviews/iv_akumar_0");
    await patchDoc("interviews/iv_akumar_0", {
      learnerId: str(adityaUid), learnerName: str("Aditya Kumar"),
      mentorId: str(schenUid), mentorName: str("Sarah Chen"),
      platform: str("meet"), link: str("https://meet.google.com/pre-road-map"),
      scheduledAt: ts(threeDaysAgo), durationMin: int(30),
      notes: str("Initial assessment review interview."), status: str("completed"),
      learnerConfirmed: bool(true), createdAt: ts(threeDaysAgo), updatedAt: ts(threeDaysAgo),
    }, schenToken);
    ok();

    log("interviews/iv_akumar_1");
    await patchDoc("interviews/iv_akumar_1", {
      learnerId: str(adityaUid), learnerName: str("Aditya Kumar"),
      mentorId: str(schenUid), mentorName: str("Sarah Chen"),
      platform: str("meet"), link: str("https://meet.google.com/abc-defg-hij"),
      scheduledAt: ts(twoDaysFromNow), durationMin: int(30),
      notes: str("We will discuss your Product Manager roadmap and first milestone."), status: str("scheduled"),
      learnerConfirmed: bool(false), createdAt: ts(now), updatedAt: ts(now),
    }, schenToken);
    ok();

    const seedNotifs = [
      { id: "notif_akumar_1", type: "mentor_connected", title: "Mentor connected", message: "Mentor Sarah Chen connected with you", refType: "mentor", refId: schenUid, read: true, createdAt: new Date(now.getTime() - 3 * 60 * 60 * 1000) },
      { id: "notif_akumar_2", type: "review_done", title: "Roadmap ready", message: "Your assessment was reviewed and your roadmap is ready", refType: "roadmap", refId: adityaUid, read: true, createdAt: new Date(now.getTime() - 2 * 60 * 60 * 1000) },
      { id: "notif_akumar_3", type: "interview_scheduled", title: "Interview scheduled", message: `Interview scheduled: ${twoDaysFormatted} on Google Meet`, refType: "interview", refId: "iv_akumar_1", read: false, createdAt: new Date(now.getTime() - 10 * 60 * 1000) },
    ];
    for (const n of seedNotifs) {
      log(`notifications/${n.id}`);
      try {
        await patchDoc(`notifications/${n.id}`, {
          userId: str(adityaUid), fromId: str(schenUid),
          type: str(n.type), title: str(n.title), message: str(n.message),
          refType: str(n.refType), refId: str(n.refId), read: bool(n.read), createdAt: ts(n.createdAt),
        }, schenToken);
        ok();
      } catch (err) {
        if (err && err.status === 403) {
          ok("(already exists)");
        } else {
          throw err;
        }
      }
    }
  }

  console.log("\nLive seed complete!");
}

seed().catch((e) => {
  console.error("\nSeed failed:", e.message);
  process.exit(1);
});
