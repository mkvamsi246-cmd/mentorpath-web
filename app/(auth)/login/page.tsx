"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { signInWithEmailAndPassword } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { auth, db } from "../../../lib/firebase";
import { useAuth, dashboardPath } from "../../../lib/auth-context";

export default function LoginPage() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const { authError } = useAuth();

  useEffect(() => {
    if (!loading && user?.role) {
      router.replace(dashboardPath(user.role));
    }
  }, [loading, user, router]);

  async function handleSignIn(e: React.SyntheticEvent) {
    e.preventDefault();
    if (submitting) return;
    setError("");
    if (!username.trim() || !password.trim()) {
      setError("Please enter your username and password.");
      return;
    }
    setSubmitting(true);
    const raw = username.trim();
    let email = raw.includes("@") ? raw : `${raw.toLowerCase()}@mentorpath.com`;
    if (!raw.includes("@")) {
      try {
        const lookupSnap = await getDoc(doc(db, "usernames", raw.toLowerCase()));
        if (lookupSnap.exists() && typeof lookupSnap.data().email === "string") {
          email = lookupSnap.data().email;
        }
      } catch {
        // Fallback to default domain
      }
    }
    try {
      await signInWithEmailAndPassword(auth, email, password);
      // AuthProvider will pick up the user and redirect via useEffect above
    } catch {
      setError("Incorrect username or password. Contact your admin to reset.");
      setSubmitting(false);
      return;
    }
    setSubmitting(false);
  }

  if (loading) {
    return (
      <div style={{ minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--g100)" }}>
        <p style={{ fontSize: 15, color: "var(--g400)" }}>Loading…</p>
      </div>
    );
  }

  const features = [
    { icon: "ti-target", text: "Set your career goal & get matched" },
    { icon: "ti-clipboard-check", text: "Complete a quick skill assessment" },
    { icon: "ti-map", text: "Receive a personalised roadmap" },
    { icon: "ti-trending-up", text: "Track progress with live % updates" },
  ];

  return (
    <div className="login-page-wrap">
      <div className="login-card">

        {/* ── Left panel ── */}
        <div className="login-left">
          {/* Radial glow decorations */}
          <div style={{ position: "absolute", top: -80, right: -60, width: 220, height: 220, background: "radial-gradient(circle,rgba(244,185,66,.15),transparent 65%)", pointerEvents: "none" }} />
          <div style={{ position: "absolute", bottom: -50, left: -30, width: 180, height: 180, background: "radial-gradient(circle,rgba(244,185,66,.07),transparent 65%)", pointerEvents: "none" }} />

          {/* Brand */}
          <div style={{ display: "flex", alignItems: "center", gap: 11, marginBottom: 40, position: "relative", zIndex: 1 }}>
            <div style={{ width: 38, height: 38, background: "var(--gold)", borderRadius: 9, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Playfair Display',serif", fontSize: 19, fontWeight: 700, color: "var(--navy)", flexShrink: 0 }}>M</div>
            <div>
              <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 20, fontWeight: 700, color: "#fff" }}>MentorPath</div>
              <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: "1.4px", textTransform: "uppercase", color: "var(--gold)" }}>Learning Portal</div>
            </div>
          </div>

          {/* Headline */}
          <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 23, fontWeight: 700, color: "#fff", lineHeight: 1.38, marginBottom: 12, position: "relative", zIndex: 1 }}>
            Your career transformation starts here
          </div>
          <div style={{ fontSize: 14, color: "rgba(255,255,255,.5)", lineHeight: 1.75, marginBottom: 32, position: "relative", zIndex: 1 }}>
            Connect with expert mentors, get a personalised roadmap, and track your learning journey every step of the way.
          </div>

          {/* Feature list */}
          <div className="login-features">
            {features.map(f => (
              <div key={f.icon} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14, color: "rgba(255,255,255,.6)" }}>
                <div style={{ width: 27, height: 27, background: "rgba(255,255,255,.08)", borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, color: "var(--gold)", flexShrink: 0 }}>
                  <i className={`ti ${f.icon}`} />
                </div>
                {f.text}
              </div>
            ))}
          </div>
        </div>

        {/* ── Right panel ── */}
        <div className="login-right">
          <div className="login-form-card">
            <div style={{ fontSize: 21, fontWeight: 700, color: "var(--navy)", marginBottom: 3 }}>Sign In</div>
            <div style={{ fontSize: 14, color: "var(--g400)", marginBottom: 24 }}>Enter your credentials provided by Admin</div>

            {(error || authError) && (
              <div style={{ background: "var(--rp)", border: "1px solid #fecaca", borderRadius: 6, padding: "8px 11px", fontSize: 14, color: "var(--red)", display: "flex", alignItems: "center", gap: 6, marginBottom: 12 }}>
                <i className="ti ti-alert-circle" />
                <span>{error || authError}</span>
              </div>
            )}

            <form onSubmit={handleSignIn}>
              {/* Username */}
              <div style={{ marginBottom: 14 }}>
                <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "var(--g700)", marginBottom: 5 }}>Username</label>
                <div style={{ position: "relative" }}>
                  <i className="ti ti-user" style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", color: "var(--g300)", fontSize: 15, pointerEvents: "none" }} />
                  <input
                    type="text"
                    value={username}
                    onChange={e => setUsername(e.target.value)}
                    placeholder="e.g. akumar"
                    autoComplete="username"
                    style={{ width: "100%", padding: "9px 12px 9px 36px", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 16, color: "var(--g900)", background: "var(--w)", outline: "none" }}
                    onFocus={e => (e.target.style.borderColor = "var(--navy)")}
                    onBlur={e => (e.target.style.borderColor = "var(--g200)")}
                  />
                </div>
              </div>

              {/* Password */}
              <div style={{ marginBottom: 14 }}>
                <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "var(--g700)", marginBottom: 5 }}>Password</label>
                <div style={{ position: "relative" }}>
                  <i className="ti ti-lock" style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", color: "var(--g300)", fontSize: 15, pointerEvents: "none" }} />
                  <input
                    type={showPw ? "text" : "password"}
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="••••••••••"
                    autoComplete="current-password"
                    style={{ width: "100%", padding: "9px 36px 9px 36px", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 16, color: "var(--g900)", background: "var(--w)", outline: "none" }}
                    onFocus={e => (e.target.style.borderColor = "var(--navy)")}
                    onBlur={e => (e.target.style.borderColor = "var(--g200)")}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw(p => !p)}
                    style={{ position: "absolute", right: 11, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: "var(--g300)", cursor: "pointer", fontSize: 16, padding: 0 }}
                  >
                    <i className={`ti ${showPw ? "ti-eye-off" : "ti-eye"}`} />
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                style={{ width: "100%", padding: 11, background: submitting ? "var(--g400)" : "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 16, fontWeight: 700, cursor: submitting ? "not-allowed" : "pointer", marginTop: 4, display: "flex", alignItems: "center", justifyContent: "center", gap: 7 }}
              >
                <i className="ti ti-login" />
                {submitting ? "Signing in…" : "Sign In"}
              </button>
            </form>

            <div style={{ background: "var(--gold-p)", border: "1px solid #f0d070", borderRadius: 7, padding: "10px 12px", fontSize: 13, color: "var(--am)", display: "flex", alignItems: "flex-start", gap: 7, marginTop: 14, lineHeight: 1.65 }}>
              <i className="ti ti-info-circle" style={{ flexShrink: 0, marginTop: 1 }} />
              Forgot your password? Contact your MentorPath Admin to reset your credentials.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
