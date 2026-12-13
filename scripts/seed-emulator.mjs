/**
 * Seed Firebase emulators with test users and Firestore profiles.
 * Run after emulators are up: node scripts/seed-emulator.mjs
 */

const AUTH_BASE = "http://localhost:9099";
const FIRESTORE_BASE = "http://localhost:8080";
const PROJECT_ID = "mentorpath-dev";
const API_KEY = "fake-api-key";

const USERS = [
  {
    email: "admin@mentorpath.com",
    password: "Admin@123",
    displayName: "Alex Admin",
    role: "admin",
  },
  {
    email: "sarah@mentorpath.com",
    password: "Mentor@123",
    displayName: "Sarah Johnson",
    role: "mentor",
  },
  {
    email: "aditya@mentorpath.com",
    password: "Learner@123",
    displayName: "Aditya Kumar",
    role: "learner",
  },
];

async function signUpOrSignIn(email, password) {
  // Try sign-up first
  const signUpRes = await fetch(
    `${AUTH_BASE}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    }
  );
  const signUpData = await signUpRes.json();
  if (!signUpData.error) return signUpData.localId;

  // Already exists — sign in to get UID
  const signInRes = await fetch(
    `${AUTH_BASE}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    }
  );
  const signInData = await signInRes.json();
  if (signInData.error) throw new Error(signInData.error.message);
  return signInData.localId;
}

async function writeFirestoreDoc(collection, docId, data) {
  const fields = {};
  for (const [k, v] of Object.entries(data)) {
    if (typeof v === "string") fields[k] = { stringValue: v };
    else if (typeof v === "boolean") fields[k] = { booleanValue: v };
    else if (typeof v === "number") fields[k] = { integerValue: String(v) };
  }

  const url = `${FIRESTORE_BASE}/v1/projects/${PROJECT_ID}/databases/(default)/documents/${collection}/${docId}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: "Bearer owner" },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Firestore write failed: ${err}`);
  }
}

async function seed() {
  console.log("Seeding Firebase emulators...\n");

  for (const user of USERS) {
    process.stdout.write(`  Creating ${user.email} (${user.role})... `);
    try {
      const uid = await signUpOrSignIn(user.email, user.password);
      await writeFirestoreDoc("users", uid, {
        email: user.email,
        displayName: user.displayName,
        role: user.role,
        createdAt: new Date().toISOString(),
      });
      console.log(`✓  uid=${uid}`);
    } catch (err) {
      console.log(`✗  ${err.message}`);
    }
  }

  console.log("\nDone! Emulators seeded with test users.");
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
