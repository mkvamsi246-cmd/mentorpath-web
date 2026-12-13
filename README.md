<div align="center">

# 🧭 MentorPath

**End-to-End Career Mentorship, Adaptive Assessment & Personalized Learning Roadmap Platform**

[![Live Demo](https://img.shields.io/badge/Live%20App-mentorpath--app.web.app-0A2540?style=for-the-badge&logo=firebase&logoColor=F4B942)](https://mentorpath-app.web.app)
[![Next.js](https://img.shields.io/badge/Next.js-16.2.6-black?style=for-the-badge&logo=next.js)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19.2.4-149ECA?style=for-the-badge&logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Firebase](https://img.shields.io/badge/Firebase-Auth%20%26%20Firestore-FFCA28?style=for-the-badge&logo=firebase&logoColor=black)](https://firebase.google.com/)

### 🌐 Live Deployment: **[https://mentorpath-app.web.app](https://mentorpath-app.web.app)**

</div>

---

## ✨ Overview

**MentorPath** connects career-transitioning learners with experienced mentors through a structured, real-time workflow—from exploring available courses and completing an **interest-tailored skill assessment**, to **live online interviews (Google Meet / Zoom)**, **personalized learning roadmaps**, and **live progress tracking**—deployed as a static Next.js 16 web application powered by Firebase Authentication, Cloud Firestore, and role-based Firestore Security Rules.

---

## 🔑 Demo Accounts (Try Live)

Visit **[https://mentorpath-app.web.app/login/](https://mentorpath-app.web.app/login/)** and sign in with any of these seeded accounts:

| Role | Name | Username | Password | What to Explore |
| :--- | :--- | :--- | :--- | :--- |
| 🛡️ **Admin** | Admin User | `admin` | `Admin@123` | Manage mentors/learners (with password provisioning), Courses, Assessments, and Content Vault |
| 🎓 **Mentor** | Sarah Chen | `schen` | `Mentor@123` | Connect learners, review tailored assessments, schedule/manage interviews, assign & update roadmaps |
| 🎓 **Mentor** | Raj Patel | `rpatel` | `Mentor@123` | View learner progress across all learners, add/delete resources, schedule interviews |
| 🚀 **Learner** | Aditya Kumar | `akumar` | `Learner@123` | Track roadmap milestones, preview PDFs/articles in-app, confirm interviews & join live |
| 🆕 **New Learner** | Carlos Mendez | `cmendez` | `Learner@123` | Experience first-login **All Available Courses** catalog & **interest-specific assessments** |
| ⛔ **Deactivated** | James Wilson | `jwilson` | `Mentor@123` | Demonstrates role-based deactivation blocking sign-in cleanly |

---

## 🔄 End-to-End Mentorship Workflow

```mermaid
flowchart LR
    A["1. New Learner Login\nView All Courses & Tracks"] --> B["2. Pick Interest & Skills\nAdaptive Assessment"]
    B --> C["3. Awaiting Mentor\nVisible to All Mentors"]
    C --> D["4. Mentor Connects & Reviews\nAssessment Feedback Saved"]
    D --> E["5. Online Interview\nGoogle Meet / Zoom + Attendance"]
    E --> F["6. Personalized Roadmap\nAssigned Once + Live Resource Additions"]
    F --> G["7. Live Progress Tracking\nReal-Time Completion Notifications"]
```

---

## 🚀 Key Features by Role

### 🛡️ Admin Portal (`/admin/dashboard/`)
- **Platform Overview**: Live KPI counters (`Mentors`, `Learners`, `Active Pairs`, `Pending Review`), pairing status table, and activity log.
- **Account Management with Credential Provisioning**:
  - Create **Mentors** and **Learners** with custom email, username, and **initial password** (using a secondary Firebase Auth app instance so Admin stays signed in).
  - Supports login via **username or full email** (`@gmail.com` or `@mentorpath.com`).
  - Bulk CSV learner import with live row validation, temporary password generator, deactivate/reactivate, and permanent Cloud Firestore delete.
- **Courses Management**: Add, edit, hide/activate, and delete learning tracks (`Courses` tab) stored in Cloud Firestore (`courses` collection).
- **Interest-Based Assessments Builder**: Organize MCQ and Written questions into **Course-specific Assessment Sets** (`Product Management`, `Data Science & Analytics`, `UX Design`, `Business Analysis`, `Software Engineering`, `Marketing`, plus `General` baseline questions).
- **Content Vault + File Uploads**: Manage YouTube videos, external URLs, **uploaded PDFs** (up to 700 KB stored in Firestore `vaultFiles`), and **Text / Markdown articles** (up to 500 KB), with live in-app previewing and cloud deletion.

### 🎓 Mentor Portal (`/mentor/dashboard/`)
- **New Learner Alerts & Connect Flow**: Atomic `runTransaction` connection so two mentors never claim the same awaiting learner simultaneously, sending a real-time notification to the learner.
- **5-Step Review & Roadmap Wizard**:
  1. **Profile** (goal, selected course interest, skills)
  2. **Assessment Responses** (color-coded learner choices, answer key visibility, and written answers)
  3. **Mentor Feedback**
  4. **Online Interview Scheduling** (Google Meet / Zoom URL validation, duration, notes, completion tracking)
  5. **Assign Roadmap** (multi-item builder with target due dates)
- **Live Online Interviews Tab**: Reschedule, mark completed, cancel (with inline confirmation), track learner attendance confirmations, and join live.
- **Shared Progress Review**: All mentors can monitor learner progress percentages, add vault resources to active roadmaps, delete items cleanly, and receive live notifications when learners complete resources.

### 🚀 Learner Portal (`/learner/dashboard/`)
- **Courses-First Onboarding**: New users immediately browse all active **Courses & Career Tracks** and Content Vault modules on first login, select an interest track, pick recommended skills, and take an assessment tailored specifically to their track.
- **Live Roadmap Execution**: Update item status (`To Do` -> `In Progress` -> `Done ✓`) with instant progress calculation and automated mentor notifications.
- **In-App Resource Viewer**: Open uploaded PDFs (inline viewer + new tab + download) and Text Articles (reader + copy + `.txt` download) directly via `ResourceViewerModal`.
- **Interview Card & Countdown**: Displays scheduled session time in local timezone, urgency reminder banners (< 24h / < 30m), **Confirm attendance**, and time-gated **Join** window (10 min before start to 30 min after end).
- **Real-Time Notifications**: Live Firestore `onSnapshot` notification feed with unread badges and mark-read controls.

### 📱 Responsive Design
- Mobile-friendly drawer navigation with a fixed top app bar and always-visible **Sign out**, touch-friendly inputs (`>= 16px`), horizontal table wrappers, and safe-area inset support.

---

## 🛠️ Tech Stack

| Layer | Technology | Version |
| :--- | :--- | :--- |
| **Framework** | [Next.js](https://nextjs.org/) (App Router, `output: "export"`) | `16.2.6` |
| **UI Runtime** | [React](https://react.dev/) & React DOM | `19.2.4` |
| **Language** | [TypeScript](https://www.typescriptlang.org/) (strict mode) | `^5` |
| **Authentication** | Firebase Authentication (`firebase/auth`) | `12.13.0` |
| **Database** | Cloud Firestore (`firebase/firestore`) with `firestore.rules` | `12.13.0` |
| **Hosting** | Firebase Hosting (`firebase.json`) | Spark Free Tier |
| **Styling & Icons** | CSS Variables + Inline Styles, [Tailwind CSS v4](https://tailwindcss.com/), [Tabler Icons](https://tabler.io/icons), DM Sans & Playfair Display (`@fontsource`) | `3.44.0` / `^4` |
| **Testing** | [Playwright](https://playwright.dev/) E2E Suite | `^1.60.0` |

---

## 📁 Project Structure

```text
mentorpath-main/
├── app/
│   ├── (auth)/login/page.tsx      # Unified Sign In (username or email lookup)
│   ├── admin/
│   │   ├── layout.tsx             # Admin sidebar + mobile topbar drawer
│   │   └── dashboard/page.tsx     # Overview, Mentors, Learners, Courses, Assessments, Vault
│   ├── mentor/
│   │   ├── layout.tsx             # Mentor navigation layout
│   │   └── dashboard/page.tsx     # Alerts, 5-step Wizard, Interviews, Shared Progress & Vault
│   ├── learner/
│   │   └── dashboard/page.tsx     # Onboarding Courses/Assessment, Roadmap, Interviews, Notifs
│   ├── globals.css                # Design tokens (--navy, --gold), responsive drawer/grid CSS
│   └── layout.tsx                 # Fonts, Tabler icons CSS, viewport metadata
├── components/
│   ├── DashboardShell.tsx         # Shared dashboard layout helper
│   └── ResourceViewerModal.tsx    # In-app PDF & Text Article preview/download modal
├── lib/
│   ├── auth-context.tsx           # AuthProvider, role resolution, deactivated user gate
│   ├── courses.ts                 # Course catalog normalization, track resolution, question filtering
│   ├── firebase.ts                # Firebase client init, emulator wiring, secondary Auth creator
│   ├── interview.ts               # Meet/Zoom validator, join windows, notification builders
│   ├── use-today.ts               # Hydration-safe device date hook
│   └── vault-files.ts             # PDF/Text encoding & Firestore vaultFiles preview loader
├── scripts/
│   ├── build-prod.ps1             # Safe static production export using .env.production
│   ├── seed-full.mjs              # Full Firebase Emulator seed script
│   ├── seed-prod.mjs              # Live Cloud Firestore & Auth seed script
│   ├── seed-dashboard.mjs         # Admin overview metrics seed helper
│   └── seed-emulator.mjs          # Basic emulator seed helper
├── tests/e2e/                     # Playwright E2E test suites (01–06)
├── firestore.rules                # Role-based Firestore security rules
├── firebase.json                  # Firebase Hosting & Emulator configuration
└── next.config.js                 # Static export configuration (`output: "export"`)
```

---

## 💻 Local Development (Firebase Emulators)

> **Prerequisites:** Node.js 20+, Java 21 (for Firebase Emulators), and Firebase CLI (`npm install -g firebase-tools`).

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure emulator environment**
   Copy `.env.local.example` to `.env.local` (ensure `NEXT_PUBLIC_USE_EMULATOR=true` is set).

3. **Start Auth & Firestore Emulators**
   ```bash
   firebase emulators:start --only auth,firestore --project mentorpath-dev
   ```

4. **Seed test data** (in a second terminal once Auth `9099` and Firestore `8080` are ready)
   ```bash
   node scripts/seed-full.mjs
   ```

5. **Run the Next.js development server**
   ```bash
   npm run dev
   ```
   Open **[http://localhost:3000/login/](http://localhost:3000/login/)**.

---

## 🧪 Verification & Tests

- **TypeScript check**:
  ```bash
  npx tsc --noEmit
  ```
- **Playwright End-to-End tests** (against running emulators + dev server):
  ```bash
  npx playwright test
  ```

---

## ☁️ Production Build & Firebase Deployment

Because `.env.local` sets `NEXT_PUBLIC_USE_EMULATOR=true` for local testing, always build the live Hosting bundle with `scripts/build-prod.ps1` (which temporarily sets `.env.production` for the build so production points to live Firebase rather than localhost emulators):

```powershell
powershell -ExecutionPolicy Bypass -File scripts/build-prod.ps1
firebase deploy --only "firestore:rules,hosting" --project mentorpath-app
```

To populate or refresh demo users, courses, interest-based questions, and vault items on the live project:

```bash
node scripts/seed-prod.mjs
```

---

## 🔒 Security Highlights

All authorization is enforced server-side by **`firestore.rules`** (`firestore.rules`):
- Strict role isolation via `users/{uid}` (`admin`, `mentor`, `learner`).
- Learners can update their own onboarding answers, roadmap item progress (`items`), interview confirmation (`learnerConfirmed`), and notification read state (`read`), without modifying mentor assignments.
- Mentors can claim unassigned awaiting learners atomically via transactions, manage their own interviews, and collaborate on assigned roadmaps.
- Only Admins can create/edit/delete **Courses**, **Questions**, **Vault** resources, uploaded **`vaultFiles`**, and user profiles/status.
