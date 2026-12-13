import { initializeApp, getApps } from "firebase/app";
import {
  getAuth,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut as firebaseSignOut,
} from "firebase/auth";
import { getFirestore, connectFirestoreEmulator } from "firebase/firestore";
import { getStorage, connectStorageEmulator } from "firebase/storage";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];

export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);

if (typeof window !== "undefined" && process.env.NEXT_PUBLIC_USE_EMULATOR === "true") {
  const host = window.location.hostname;
  try {
    connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
    connectFirestoreEmulator(db, host, 8080);
    connectStorageEmulator(storage, host, 9199);
  } catch {
    // Already connected
  }
}

export async function createAuthUserAsAdmin(
  email: string,
  password: string,
  displayName: string
): Promise<string> {
  const appName = "AdminUserProvisioner";
  const existing = getApps().find((a) => a.name === appName);
  const secondaryApp = existing ?? initializeApp(firebaseConfig, appName);
  const secondaryAuth = getAuth(secondaryApp);
  if (typeof window !== "undefined" && process.env.NEXT_PUBLIC_USE_EMULATOR === "true") {
    const host = window.location.hostname;
    try {
      connectAuthEmulator(secondaryAuth, `http://${host}:9099`, { disableWarnings: true });
    } catch {
      // Already connected
    }
  }
  const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
  if (displayName.trim()) {
    await updateProfile(cred.user, { displayName: displayName.trim() });
  }
  await firebaseSignOut(secondaryAuth);
  return cred.user.uid;
}

export default app;
