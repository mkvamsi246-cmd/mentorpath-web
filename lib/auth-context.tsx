"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { onAuthStateChanged, signOut as firebaseSignOut, User } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { auth, db } from "./firebase";

export type UserRole = "admin" | "mentor" | "learner";

export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  role: UserRole | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  firebaseUser: User | null;
  loading: boolean;
  authError: string;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  firebaseUser: null,
  loading: true,
  authError: "",
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState("");

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (fbUser) {
        try {
          const snap = await getDoc(doc(db, "users", fbUser.uid));
          const data = snap.exists() ? snap.data() : {};
          const role = (data.role as UserRole | undefined) ?? null;

          if (!role) {
            setAuthError("Your account has no role assigned. Please contact your admin.");
            setUser(null);
            await firebaseSignOut(auth);
            setLoading(false);
            return;
          }

          // Block deactivated mentor/learner accounts
          if (role === "mentor" || role === "learner") {
            const profile = await getDoc(doc(db, role === "mentor" ? "mentors" : "learners", fbUser.uid));
            if (profile.exists() && profile.data().status === "inactive") {
              setAuthError("This account has been deactivated. Please contact your admin.");
              setUser(null);
              await firebaseSignOut(auth);
              setLoading(false);
              return;
            }
          }

          setAuthError("");
          setUser({
            uid: fbUser.uid,
            email: fbUser.email,
            displayName: data.displayName ?? fbUser.displayName,
            role,
          });
        } catch {
          setAuthError("Could not load your profile. Please try again.");
          setUser(null);
          await firebaseSignOut(auth);
        }
      } else {
        setUser(null);
      }
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  const signOut = async () => {
    await firebaseSignOut(auth);
  };

  return (
    <AuthContext.Provider value={{ user, firebaseUser, loading, authError, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);

export function dashboardPath(role: UserRole | null): string {
  if (role === "admin") return "/admin/dashboard/";
  if (role === "mentor") return "/mentor/dashboard/";
  return "/learner/dashboard/";
}
