# MentorPath – fixes applied (code-only)

Files changed: firestore.rules, firebase.json, .gitignore, package-lock.json, lib/auth-context.tsx,
app/(auth)/login/page.tsx, app/layout.tsx, app/admin/dashboard/page.tsx, app/mentor/dashboard/page.tsx,
app/mentor/layout.tsx, app/learner/dashboard/page.tsx

## Done
- Firestore rules: role-based instead of `allow read, write: if true`; firebase.json now deploys them
- Login: Enter no longer submits twice; email trimmed; "no role" and "deactivated" accounts get a message and are signed out
- Deactivated mentors/learners can no longer sign in
- Mentor: "My learners" uses mentorId only (no name matching); queries scoped (no more downloading all learners);
  badge count and New Submissions list use the same rule; "first mentor wins" enforced with a transaction
- Mentor roadmap wizard no longer remounts on every keystroke
- Admin: lists no longer drop docs that lack a `name` field; workflow statuses (roadmap, completed...) no longer show as "inactive";
  reactivating a learner restores their previous status; passwords use crypto.getRandomValues; create calls have error handling;
  CSV parser handles quoted commas and validates email format; new learners get firstName/lastName
- Learner: failed progress save is rolled back and reported
- Tabler icon CSS pinned to 3.44.0; package-lock.json regenerated; .claude/ and tsbuildinfo ignored

## Still needs Firebase console / Cloud Functions (not done here)
1. Deploy rules:  firebase deploy --only firestore:rules
2. Rotate the Admin@123 / Mentor@123 / Learner@123 passwords in Firebase Authentication
3. Real create-user / reset-password / disable-user (needs Cloud Functions + Admin SDK, Blaze plan)
4. Learners can read `correctIndex` of questions from Firestore; move answers to an admin/mentor-only collection
